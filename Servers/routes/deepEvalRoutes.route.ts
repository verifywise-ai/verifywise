import { createProxyMiddleware, fixRequestBody } from "http-proxy-middleware";
import authenticateJWT from "../middleware/auth.middleware";
import express, { NextFunction, Request, Response, Router } from "express";
import {
  LLMProvider,
  VALID_PROVIDERS,
} from "../domain.layer/models/evaluationLlmApiKey/evaluationLlmApiKey.model";
import { getDecryptedAiGatewayKeyForProviderQuery } from "../utils/aiGatewayEvalKey.utils";
import { getGatewayInternalKey, getGatewayUrl } from "../utils/aiGatewayConfig";
import { createPermissionFlagMiddleware } from "../utils/proxyPermissionFlag.utils";
import { requestHasPermission } from "../utils/rolePermissions.utils";
import { STATUS_CODE } from "../utils/statusCode.utils";

// JSON body parser for routes that need to inspect/modify the body before proxying
const jsonParser = express.json({ limit: "50mb" });

/**
 * Body shapes inspected/mutated by {@link injectApiKeys} before proxying to the
 * EvalServer. All fields optional: absent fields must keep the current
 * defensive "skip" behavior. Mirrors the EvalServer request schemas
 * (EvalServer/src/request_schemas.py, EvalServer/src/routers/evaluation_logs.py).
 */
interface ExperimentProxyBody {
  config?: {
    evaluationMode?: string;
    useCustomScorer?: boolean;
    scorerProviders?: string[];
    scorerApiKeys?: Record<string, string>;
    judgeLlm?: { provider?: string; apiKey?: string };
    model?: { provider?: string; accessMethod?: string; apiKey?: string };
  };
}

interface ArenaCompareBody {
  contestants?: Array<{ hyperparameters?: { provider?: string } }>;
  judgeModel?: string;
  judgeProvider?: string;
  apiKeys?: Record<string, string>;
}

interface ReportGenerateBody {
  judgeProvider?: string;
  apiKey?: string;
}

// Headers are now set directly in the proxyReq handler to ensure they're forwarded

/**
 * Header that tells the EvalServer the caller may change LLM Evals
 * organization settings (PUT /deepeval/settings/arena). The proxy always
 * strips a client-supplied value and sets it only from the caller's
 * "organization.admin" permission, so the EvalServer can trust it the same way
 * it trusts x-organization-id.
 */
export const MANAGE_SETTINGS_HEADER = "x-can-manage-org-settings";

type SettingsPermissionRequest = Request & { canManageEvalsSettings?: boolean };

/**
 * Resolve, for writes to the LLM Evals settings routes, whether the caller
 * holds "organization.admin", the permission that gates those settings. The
 * header can only grant access, so other paths skip the lookup. Fails closed:
 * on a lookup error the flag stays unset and the EvalServer refuses the write.
 */
export const resolveEvalsSettingsPermission = createPermissionFlagMiddleware({
  pathPrefix: "/settings",
  permission: "organization.admin",
  flag: "canManageEvalsSettings",
  logLabel: "DeepEval Proxy",
});

/**
 * EvalServer writes that need "evals.edit", as [method, path] with `*` for one
 * path segment (paths relative to /api/deepeval). These are the writes the
 * app offers only to roles holding evals.edit: deleting projects and
 * experiments, setting an experiment's status, and creating, changing or
 * deleting scorers, datasets and saved models.
 *
 * Not listed, because the app offers them to every role today: creating a
 * project (sidebar "New project"), changing a project (its use case setting),
 * creating an experiment (rerun on the experiment page), renaming or
 * describing an experiment, and uploading a dataset (copying a template).
 * Runs, tests, arena, bias audits, reports, logs and settings are not edits.
 */
export const EVALS_EDIT_WRITES: ReadonlyArray<readonly [string, string]> = [
  ["DELETE", "projects/*"],
  ["DELETE", "experiments/*"],
  ["PUT", "experiments/*/status"],
  ["POST", "scorers"],
  ["PUT", "scorers/*"],
  ["DELETE", "scorers/*"],
  ["DELETE", "datasets/user"],
  ["PUT", "datasets/user"],
  ["POST", "models"],
  ["PUT", "models/*"],
  ["DELETE", "models/*"],
];

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether a write to `path` needs evals.edit. The path is compared the way the
 * EvalServer routes it: decoded, lower-cased, empty segments ignored. A `.` or
 * `..` segment, or an undecodable path, needs the permission (fail closed).
 */
export function isEvalsEditWrite(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (READ_ONLY_METHODS.has(verb)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return true;
  }
  const segments = decoded.toLowerCase().split("/").filter(Boolean);
  if (segments.some((s) => s === "." || s === "..")) return true;
  return EVALS_EDIT_WRITES.some(([m, pattern]) => {
    if (m !== verb) return false;
    const wanted = pattern.split("/");
    return (
      wanted.length === segments.length && wanted.every((w, i) => w === "*" || w === segments[i])
    );
  });
}

/** 403 for an EvalServer edit (see EVALS_EDIT_WRITES) without evals.edit. */
export async function requireEvalsEditForChanges(req: Request, res: Response, next: NextFunction) {
  if (!isEvalsEditWrite(req.method, req.path)) return next();
  try {
    if (!(await requestHasPermission(req, "evals.edit"))) {
      return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Build the LiteLLM model string from a (provider, model) pair.
 *
 * Mirrors the Python ``to_litellm_model`` helper in
 * ``EvalServer/src/utils/gateway_litellm_client.py``. Exported so unit tests
 * can guarantee parity between the Node proxy and the Python eval server.
 */
export const toLiteLLMModel = (prov: string, mdl: string): string => {
  const p = (prov || "").toLowerCase();
  if (p === "openrouter") return mdl.startsWith("openrouter/") ? mdl : `openrouter/${mdl}`;
  if (p === "google" || p === "gemini") return mdl.startsWith("gemini/") ? mdl : `gemini/${mdl}`;
  if (p === "anthropic" && !mdl.startsWith("anthropic/")) return `anthropic/${mdl}`;
  if (p === "mistral" && !mdl.startsWith("mistral/")) return `mistral/${mdl}`;
  if (p === "xai" && !mdl.startsWith("xai/")) return `xai/${mdl}`;
  return mdl;
};

/**
 * The text of a gateway `detail`, which FastAPI sends as a string, as
 * `{ message, code }` for internal-key refusals, or as a list of validation
 * errors (422). List entries are joined as "field: msg"; the offending input
 * is never echoed. Always a string or null, so the client can render it.
 */
export function gatewayDetailMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail || null;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((entry) => {
        const e = entry as { loc?: unknown; msg?: unknown } | null;
        if (typeof e?.msg !== "string" || !e.msg) return null;
        const field = Array.isArray(e.loc)
          ? e.loc.filter((l) => l !== "body" && l !== "query").join(".")
          : "";
        return field ? `${field}: ${e.msg}` : e.msg;
      })
      .filter((m): m is string => m !== null);
    return parts.length ? parts.join("; ") : null;
  }
  const message = (detail as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : null;
}

/**
 * The message shown for a failed gateway call. Uses the structured fields when
 * the body is JSON; raw body text is only used when it is not JSON, so parsed
 * error bodies (which can echo user input) never reach the client verbatim.
 */
export function gatewayErrorMessage(status: number, rawText: string, data: any): string {
  return (
    gatewayDetailMessage(data?.detail) ||
    data?.error?.message ||
    data?.message ||
    (data === null ? rawText.slice(0, 300) : "") ||
    `Gateway error ${status}`
  );
}

/**
 * Middleware to inject API keys for experiment creation and arena comparisons
 * Handles both custom scorers and standard judge LLM
 * This modifies req.body before the proxy forwards it
 */
export async function injectApiKeys(req: Request, _res: Response, next: NextFunction) {
  // Only process POST requests to experiments, arena, or report endpoints
  const isExperiment = req.method === "POST" && req.url.includes("/experiments");
  const isArena = req.method === "POST" && req.url.includes("/arena/compare");
  const isReport = req.method === "POST" && req.url.includes("/reports/generate");

  if (!isExperiment && !isArena && !isReport) {
    return next();
  }

  try {
    const orgId = req.organizationId;
    if (orgId == null) {
      return next();
    }

    // Handle Arena comparisons - inject API keys for contestants and judge
    if (isArena) {
      const body = (req.body || {}) as ArenaCompareBody;
      // Ensure body has required fields
      if (!body.contestants) {
        return next();
      }

      const apiKeys: Record<string, string> = {};

      // Get providers from contestants
      const contestants = body.contestants || [];
      for (const contestant of contestants) {
        const provider = contestant.hyperparameters?.provider?.toLowerCase();
        if (provider && VALID_PROVIDERS.includes(provider as LLMProvider) && !apiKeys[provider]) {
          try {
            const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
              orgId,
              provider as LLMProvider,
            );
            if (apiKey) {
              apiKeys[provider] = apiKey;
            }
          } catch {
            // Skip providers without keys
          }
        }
      }

      // Use explicit judgeProvider when available; fall back to model-name inference
      const judgeModel = body.judgeModel || "gpt-4o";
      let judgeProvider: string;
      if (
        body.judgeProvider &&
        VALID_PROVIDERS.includes(body.judgeProvider.toLowerCase() as LLMProvider)
      ) {
        judgeProvider = body.judgeProvider.toLowerCase();
      } else {
        judgeProvider = "openai";
        if (judgeModel.includes("claude")) judgeProvider = "anthropic";
        else if (judgeModel.includes("gemini")) judgeProvider = "google";
        else if (judgeModel.includes("mistral") || judgeModel.includes("magistral"))
          judgeProvider = "mistral";
        else if (judgeModel.includes("grok")) judgeProvider = "xai";
        else if (judgeModel.includes("/")) judgeProvider = "openrouter";
      }

      if (!apiKeys[judgeProvider]) {
        try {
          const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
            orgId,
            judgeProvider as LLMProvider,
          );
          if (apiKey) {
            apiKeys[judgeProvider] = apiKey;
          }
        } catch {
          // Skip if key not found
        }
      }

      if (Object.keys(apiKeys).length > 0) {
        body.apiKeys = apiKeys;
      }

      return next();
    }

    // Handle report generation — inject the judge LLM's API key for AI summaries
    if (isReport) {
      const body = (req.body || {}) as ReportGenerateBody;
      const judgeProvider = (body.judgeProvider || "").toLowerCase();
      if (judgeProvider && VALID_PROVIDERS.includes(judgeProvider as LLMProvider)) {
        try {
          const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
            orgId,
            judgeProvider as LLMProvider,
          );
          if (apiKey) {
            body.apiKey = apiKey;
          }
        } catch {
          // No key found — report will be generated without AI summaries
        }
      }
      return next();
    }

    // Experiment creation: inject scorer, judge and model API keys into the config
    const body = (req.body || {}) as ExperimentProxyBody;
    const evaluationMode = body.config?.evaluationMode || "standard";

    // 1. Inject API keys for custom scorers (scorer or both mode)
    // Frontend sends scorerProviders: ["mistral", "openai"] - only the providers actually needed
    if (body?.config?.useCustomScorer && body?.config?.scorerProviders) {
      const requestedProviders: string[] = body.config.scorerProviders;
      const scorerApiKeys: Record<string, string> = {};

      for (const provider of requestedProviders) {
        const normalizedProvider = provider.toLowerCase();
        if (VALID_PROVIDERS.includes(normalizedProvider as LLMProvider)) {
          try {
            const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
              orgId,
              normalizedProvider as LLMProvider,
            );
            if (apiKey) {
              scorerApiKeys[normalizedProvider] = apiKey;
            }
          } catch {
            // Skip providers without keys
          }
        }
      }

      if (Object.keys(scorerApiKeys).length > 0) {
        body.config.scorerApiKeys = scorerApiKeys;
        console.log(
          `[DeepEval Proxy] Injecting API keys for scorer providers: ${Object.keys(scorerApiKeys).join(", ")}`,
        );
      }
    }

    // 2. Inject API key for standard judge LLM (standard or both mode)
    if ((evaluationMode === "standard" || evaluationMode === "both") && body?.config?.judgeLlm) {
      const judgeProvider = body.config.judgeLlm.provider?.toLowerCase();
      const hasJudgeApiKey =
        body.config.judgeLlm.apiKey &&
        body.config.judgeLlm.apiKey !== "***" &&
        body.config.judgeLlm.apiKey !== "";

      if (
        judgeProvider &&
        !hasJudgeApiKey &&
        VALID_PROVIDERS.includes(judgeProvider as LLMProvider)
      ) {
        try {
          const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
            orgId,
            judgeProvider as LLMProvider,
          );
          if (apiKey) {
            body.config.judgeLlm.apiKey = apiKey;
          }
        } catch {
          // Key not available — EvalServer will surface the missing-key error
        }
      }
    }

    // 3. Inject API key for the model being tested (if it's a cloud provider)
    if (body?.config?.model) {
      // accessMethod tells us the provider (openai, anthropic, google, etc.)
      const modelProvider = (
        body.config.model.provider ||
        body.config.model.accessMethod ||
        ""
      ).toLowerCase();
      const hasModelApiKey =
        body.config.model.apiKey &&
        body.config.model.apiKey !== "***" &&
        body.config.model.apiKey !== "";

      if (
        modelProvider &&
        !hasModelApiKey &&
        VALID_PROVIDERS.includes(modelProvider as LLMProvider)
      ) {
        try {
          const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
            orgId,
            modelProvider as LLMProvider,
          );
          if (apiKey) {
            body.config.model.apiKey = apiKey;
            // Also set provider explicitly if only accessMethod was set
            if (!body.config.model.provider) {
              body.config.model.provider = modelProvider;
            }
          }
        } catch {
          // Key not available — EvalServer will surface the missing-key error
        }
      }
    }

    // 4. Inject judge provider's key into scorerApiKeys for DeepEval metrics (G-Eval, etc.)
    // Only inject the specific key needed - the judge LLM provider
    if (
      (evaluationMode === "standard" || evaluationMode === "both") &&
      body?.config?.judgeLlm?.provider
    ) {
      const judgeProvider = body.config.judgeLlm.provider.toLowerCase();

      if (VALID_PROVIDERS.includes(judgeProvider as LLMProvider)) {
        // Initialize scorerApiKeys if not already set
        if (!body.config.scorerApiKeys) {
          body.config.scorerApiKeys = {};
        }

        // Only fetch if we don't already have this provider's key
        if (!body.config.scorerApiKeys[judgeProvider]) {
          // Reuse the key already resolved for the judge LLM (user-provided or injected
          // in step 2) before making a DB round-trip.
          const resolvedJudgeKey = body.config.judgeLlm?.apiKey;
          if (resolvedJudgeKey && resolvedJudgeKey !== "***" && resolvedJudgeKey !== "") {
            body.config.scorerApiKeys[judgeProvider] = resolvedJudgeKey;
          } else {
            try {
              const apiKey = await getDecryptedAiGatewayKeyForProviderQuery(
                orgId,
                judgeProvider as LLMProvider,
              );
              if (apiKey) {
                body.config.scorerApiKeys[judgeProvider] = apiKey;
              }
            } catch {
              // Skip if key not found
            }
          }
        }
      }
    }
  } catch (error) {
    console.error("[DeepEval Proxy] Error in API key injection:", error);
  }

  next();
}

function deepEvalRoutes() {
  const router = Router();

  const targetUrl = process.env.LLM_EVALS_URL || "http://127.0.0.1:8000";
  const EVAL_SERVER_KEY = process.env.EVAL_SERVER_INTERNAL_KEY || "";

  // ── Playground chat endpoint ──────────────────────────────────────────────
  // POST /api/deepeval/playground/chat
  // Body: { model: string, provider: string, messages: {role,content}[] }
  // Fetches the decrypted provider key from AI Gateway and proxies to
  // /internal/v1/chat/completions (non-streaming, so SSE issues are avoided).
  router.post(
    "/playground/chat",
    authenticateJWT,
    jsonParser,
    async (req: Request, res: Response) => {
      const { model, provider, messages } = req.body as {
        model: string;
        provider: string;
        messages: { role: string; content: string | Array<{ type: string; [k: string]: any }> }[];
      };

      if (!model || !messages?.length) {
        res.status(400).json({ error: "model and messages are required" });
        return;
      }

      const orgId = (req as any).organizationId;
      const normalizedProvider = (provider || "openrouter").toLowerCase() as LLMProvider;

      let apiKey = "";
      if (VALID_PROVIDERS.includes(normalizedProvider)) {
        try {
          apiKey =
            (await getDecryptedAiGatewayKeyForProviderQuery(orgId, normalizedProvider)) || "";
        } catch {
          // Proceed without key — will fail at gateway with a clear error
        }
      }

      if (!apiKey) {
        res.status(400).json({
          error: `No API key found for provider "${normalizedProvider}". Add one in Settings → API Keys.`,
        });
        return;
      }

      const litellmModel = toLiteLLMModel(normalizedProvider, model);

      try {
        const gatewayRes = await fetch(`${getGatewayUrl()}/internal/v1/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-internal-key": getGatewayInternalKey(),
            "x-organization-id": String(orgId || ""),
            "x-provider-key": apiKey,
            ...(req.requestId ? { "x-request-id": req.requestId } : {}),
          },
          body: JSON.stringify({ model: litellmModel, messages, stream: false }),
          signal: AbortSignal.timeout(120_000),
        });

        // Gateway may return non-JSON on errors (FastAPI HTML, plain text, etc.)
        const rawText = await gatewayRes.text();
        let data: any = null;
        try {
          data = JSON.parse(rawText);
        } catch {
          /* not JSON */
        }

        if (!gatewayRes.ok) {
          const errMsg = gatewayErrorMessage(gatewayRes.status, rawText, data);
          res.status(gatewayRes.status).json({ error: errMsg });
          return;
        }

        const content = data?.choices?.[0]?.message?.content ?? "";
        res.json({ content });
      } catch (err: any) {
        res.status(502).json({ error: err?.message || "Failed to reach AI Gateway" });
      }
    },
  );
  // ── End playground chat ───────────────────────────────────────────────────

  const proxy = createProxyMiddleware({
    target: targetUrl,
    changeOrigin: true,
    pathRewrite: { "^/": "/deepeval/" },
    on: {
      proxyReq: (proxyReq, req) => {
        // Forward custom headers to the proxy target
        const expressReq = req as Request;
        if (expressReq.requestId) {
          proxyReq.setHeader("x-request-id", expressReq.requestId);
        }

        // Service-to-service shared secret (overwrites any client-supplied value)
        proxyReq.setHeader("x-internal-key", EVAL_SERVER_KEY);

        // Strip client-supplied tenant headers: the eval server trusts these,
        // so they must only ever come from the authenticated JWT context.
        proxyReq.removeHeader("x-organization-id");
        proxyReq.removeHeader("x-user-id");
        proxyReq.removeHeader("x-role");
        proxyReq.removeHeader(MANAGE_SETTINGS_HEADER);

        if (expressReq.organizationId) {
          proxyReq.setHeader("x-organization-id", expressReq.organizationId.toString());
        }
        if (expressReq.userId) {
          proxyReq.setHeader("x-user-id", expressReq.userId.toString());
        }
        if (expressReq.role) {
          proxyReq.setHeader("x-role", expressReq.role);
        }
        if ((expressReq as SettingsPermissionRequest).canManageEvalsSettings) {
          proxyReq.setHeader(MANAGE_SETTINGS_HEADER, "true");
        }

        // Fix request body - this re-streams the parsed body to the proxy target
        // Required because body-parser consumed the original stream
        fixRequestBody(proxyReq, req as Request);
      },
      error: (err, req, res) => {
        const errAny = err as any;
        console.error(
          `[DeepEval Proxy] Error for ${req.url}:`,
          errAny.message || errAny.code || errAny,
        );
        if (res && "writeHead" in res) {
          (res as any).writeHead(502, { "Content-Type": "application/json" });
          (res as any).end(
            JSON.stringify({
              error: "Proxy error",
              message: errAny.message || errAny.code || "Unknown error",
            }),
          );
        }
      },
    },
  });

  // All routes go through the proxy to Python eval server (including /models)
  router.use(
    "/",
    authenticateJWT,
    requireEvalsEditForChanges,
    jsonParser,
    injectApiKeys,
    resolveEvalsSettingsPermission,
    proxy,
  );

  return router;
}

export default deepEvalRoutes;
