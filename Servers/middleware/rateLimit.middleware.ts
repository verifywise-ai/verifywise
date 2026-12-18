/**
 * @fileoverview Rate Limiting Middleware
 *
 * Provides production-ready rate limiting for API endpoints to prevent abuse and DoS attacks.
 * Uses express-rate-limit with IPv6-safe IP normalization.
 *
 * Every limiter in the application is defined here and built through
 * `createRateLimiter`, so they all share one contract: draft-6 `RateLimit-*`
 * headers, no legacy `X-RateLimit-*`, and the canonical STATUS_CODE[429] body
 * `{ message: "Too Many Requests", data: <limiter message> }`. The one exception
 * is the /v1 virtual key proxy, which answers `{ detail: <limiter message> }`
 * (gatewayErrorBody) because its clients get the AI Gateway's error shape
 * everywhere else. Defining a limiter
 * inline in a route file re-introduces express-rate-limit's defaults (legacy
 * headers, a non-standard body) and silently breaks that contract — see
 * tests/integration/rate-limiting/.
 *
 * Counts live in Redis (rate-limit-redis on the bounded connection from
 * database/redis.ts), so every backend replica shares one count per client and a
 * restart or deploy does not reset it. Each limiter stores its keys under its own
 * prefix, `rl:<config name>:`; with one shared prefix, traffic counted by one
 * limiter would use up another's allowance. The in-memory store is used only
 * in dev/test (RATE_LIMIT_STORE, see resolveRateLimitStoreKind).
 *
 * When Redis cannot answer, a limiter either lets the request through
 * (`onStoreError: "allow"`: the global ceiling, health, webhooks, /v1, MRM
 * ingestion, files, so a Redis outage does not take the whole API down) or
 * answers 503 (the default: brute-force, email and paid-AI limiters, where
 * an outage must not lift the limit).
 *
 * Production limits:
 * - generalApiLimiter: 600/min — loose global ceiling mounted ahead of all route
 *   mounts in app.ts; stricter per-route limiters still apply on top
 * - authLimiter: 5/15min — register, password reset, change password
 * - loginLimiter: 5/min — login and login-microsoft
 * - tokenRefreshLimiter: 60/15min — automatic access-token refresh
 * - fileOperationsLimiter: 100/15min — file uploads, downloads, deletions
 * - aiDetectionScanLimiter: 10/hour — expensive scans
 * - riskSuggestionsAiLimiter: 10/hour, keyed by user — LLM-backed risk suggestions
 * - mrmIngestionLimiter: 5000/15min, keyed by token — machine-to-machine push
 * - webhookLimiter: 100/min — inbound signature-verified webhooks
 * - virtualKeyProxyLimiter: 3000/min — the /v1 virtual key proxy, mounted ahead
 *   of generalApiLimiter; the gateway enforces per-key RPM and budget
 * - passwordResetEmailLimiter / inviteEmailLimiter / invitationResendLimiter:
 *   5/min each — outbound email
 * - ssoDomainVerifyLimiter: 10/min, keyed by organization — SSO domain DNS checks
 * - ssoDiscoveryLimiter: 10/min, keyed by IP — public SSO lookup by email domain
 * - ssoSendOptionsLimiter: 5/min, keyed by IP — public "email me my sign-in options"
 * - slackWorkspaceCreateLimiter: 10/hour — connecting a Slack workspace
 * - healthCheckLimiter: 1000/min — probe endpoint
 * - intakeLiveChecksVisitorLimiter: 10/min, intakePrefillVisitorLimiter: 3/10min —
 *   public intake AI calls, keyed by IP plus resolved form id
 * - intakeTierSuggestionVisitorLimiter: 20/min — suggested risk level (#5190)
 *
 * The strict auth/refresh limits apply by default. They are relaxed ONLY when
 * NODE_ENV is an explicit dev/test value, so a single developer hammering
 * localhost from one IP is not locked out. A missing or unknown NODE_ENV keeps
 * the strict production limits (fail closed).
 *
 * @module middleware/rateLimit
 */

import rateLimit, {
  Options,
  RateLimitRequestHandler,
  Store,
  ipKeyGenerator,
} from "express-rate-limit";
import { RedisStore, RedisReply } from "rate-limit-redis";
import { NextFunction, Request, Response } from "express";
import logger from "../utils/logger/fileLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { sendRateLimitCommand } from "../database/redis";

// Fail closed: the strict (production) limits apply unless NODE_ENV is
// EXPLICITLY a known non-production value. A missing or misspelled NODE_ENV in
// production must NOT silently relax brute-force protection, so anything we
// don't recognise as dev/test is treated as production.
const nodeEnv = (process.env.NODE_ENV ?? "").trim().toLowerCase();
export const isNonProduction =
  nodeEnv === "development" || nodeEnv === "test" || nodeEnv === "local";

/** Where the limiters keep their counts. */
export type RateLimitStoreKind = "redis" | "memory";

/**
 * Picks the store from RATE_LIMIT_STORE ("redis" or "memory").
 *
 * Unset, it is "memory" in explicit dev/test and "redis" everywhere else. The
 * in-memory store counts per process and forgets on restart, so outside dev/test
 * a request for it is refused (logged) and Redis is used: like the strict limits,
 * a misconfigured environment keeps the safe choice.
 */
export const resolveRateLimitStoreKind = (
  requested: string | undefined,
  nonProduction: boolean,
): RateLimitStoreKind => {
  const value = (requested ?? "").trim().toLowerCase();
  if (value === "redis") return "redis";
  if (value === "memory") {
    if (nonProduction) return "memory";
    logger.error(
      "RATE_LIMIT_STORE=memory is only allowed when NODE_ENV is development, test or local; using Redis",
    );
    return "redis";
  }
  if (value !== "") {
    logger.warn(`Unknown RATE_LIMIT_STORE "${requested}"; expected "redis" or "memory"`);
  }
  return nonProduction ? "memory" : "redis";
};

/** The store the running process uses, resolved once from RATE_LIMIT_STORE and NODE_ENV. */
export const RATE_LIMIT_STORE_KIND = resolveRateLimitStoreKind(
  process.env.RATE_LIMIT_STORE,
  isNonProduction,
);

/**
 * Rate limit configuration with time window and request limits
 */
export interface RateLimitConfig {
  windowMinutes: number;
  maxRequests: number;
  message: string;
  // Optional custom key. Defaults to per-IP. Machine-auth endpoints (e.g. MRM
  // ingestion) key by token so tenants behind a shared NAT don't share a budget.
  keyGenerator?: Options["keyGenerator"];
  // The limiter's Redis key prefix is `rl:<name>:`. buildRateLimitConfigs sets
  // it from the config's key; a limiter on the Redis store must have one.
  name?: string;
  // What a request gets when the store cannot answer (Redis down or slow):
  // "reject" (default) answers 503, "allow" lets it through uncounted.
  onStoreError?: "allow" | "reject";
}

/** IP plus the resolved public intake form id (see intakePublicForm.middleware). */
const intakeVisitorKey: Options["keyGenerator"] = (req, res) => {
  const formId = (res.locals?.intakeForm as { form?: { id?: number } } | undefined)?.form?.id;
  return `${ipKeyGenerator(req.ip ?? "")}:${formId ?? "unknown"}`;
};

/** The portal session's assessment (see vendorPortal.middleware); the IP is a defensive fallback. */
const vendorPortalSessionKey: Options["keyGenerator"] = (req, res) => {
  const session = res.locals?.vendorPortal as
    { organizationId?: number; assessmentId?: number } | undefined;
  return session?.assessmentId
    ? `vendor-portal:${session.organizationId}:${session.assessmentId}`
    : ipKeyGenerator(req.ip ?? "");
};

/**
 * Builds the rate limit configurations for every endpoint type.
 *
 * Parameterised on `relaxed` rather than reading `isNonProduction` directly so the
 * PRODUCTION limits can be built inside a test process (which necessarily runs with
 * NODE_ENV=test). Without this, a brute-force test would silently exercise the
 * relaxed dev limits — 1000 auth attempts instead of 5 — and pass without ever
 * reaching the limit it claims to verify.
 *
 * @param relaxed - true to apply the loosened dev/test limits, false for production
 */
const unnamedRateLimitConfigs = (relaxed: boolean): Record<string, RateLimitConfig> => ({
  // Lets requests through when Redis is down, like the other high-volume
  // limiters below: rejecting them would stop routine work across the app.
  fileOperations: {
    windowMinutes: 15,
    maxRequests: 100,
    message: "Too many file operation requests from this IP, please try again after 15 minutes",
    onStoreError: "allow",
  },
  // Loose global ceiling for all API traffic, mounted ahead of the route
  // mounts in app.ts (audit 4.5). Deliberately generous — it only stops
  // runaway/DoS-level volume; the stricter per-route limiters below remain
  // the real abuse controls. Effectively unlimited in explicit dev/test so
  // a developer hammering localhost from one IP is not locked out.
  generalApi: {
    windowMinutes: 1,
    maxRequests: relaxed ? 100000 : 600,
    message: "Too many requests from this IP, please slow down and retry",
    // Mounted ahead of every route: rejecting on a Redis error would turn a
    // Redis outage into a full API outage.
    onStoreError: "allow",
  },
  auth: {
    windowMinutes: 15,
    // Strict by default to prevent brute force; relaxed only in explicit
    // dev/test so a single developer on one localhost IP is not locked out.
    maxRequests: relaxed ? 1000 : 5,
    message: "Too many authentication attempts from this IP, please try again after 15 minutes",
  },
  // Token refresh happens automatically and legitimately many times in a normal
  // session, so it gets its own generous limit rather than sharing the strict
  // brute-force limiter. It still requires a valid refresh-token cookie.
  tokenRefresh: {
    windowMinutes: 15,
    maxRequests: relaxed ? 1000 : 60,
    message: "Too many token refresh attempts from this IP, please try again after 15 minutes",
  },
  aiDetectionScan: {
    windowMinutes: 60,
    maxRequests: 10,
    message: "Too many AI detection scan requests from this IP, please try again after 60 minutes",
  },
  // AI risk suggestions cost one paid LLM call per request. Same 10/hour
  // value as aiDetectionScan, but keyed per-USER rather than per-IP: the cost
  // is billed to the org's own LLM key, so the budget belongs to the account
  // spending it — and a shared office NAT must not let one user exhaust
  // everyone's allowance. authenticateJWT runs before this limiter, so
  // req.userId is present for every real request; the IP branch is a
  // defensive fallback (ipKeyGenerator for IPv6-safe normalization).
  riskSuggestionsAi: {
    windowMinutes: 60,
    maxRequests: 10,
    message: "Too many AI risk suggestion requests, please try again after 60 minutes",
    keyGenerator: (req) => {
      const userId = (req as { userId?: number }).userId;
      return userId !== undefined ? `user:${userId}` : ipKeyGenerator(req.ip ?? "");
    },
  },
  // MRM metric ingestion is a machine-to-machine push from a customer's
  // monitoring pipeline. It is legitimately high-volume (a nightly job may push
  // many models x metrics, and a single request can batch many points), so the
  // limit is deliberately generous — far above the auth/general limiters — while
  // still capping a runaway or abusive pusher. Keyed by ingestion TOKEN (not IP):
  // enterprise pipelines behind a shared NAT must not share one budget, and one
  // runaway token must not 429 every other tenant on the same egress IP.
  mrmIngestion: {
    windowMinutes: 15,
    maxRequests: relaxed ? 100000 : 5000,
    message: "Too many metric ingestion requests for this token, please slow down and retry",
    onStoreError: "allow",
    keyGenerator: (req) => {
      const tokenId = (req as { mrmIngestionToken?: { tokenId?: number } }).mrmIngestionToken
        ?.tokenId;
      // Auth runs before this limiter, so a token is present for every real request.
      // The IP branch is a defensive fallback — use the library's ipKeyGenerator so
      // IPv6 addresses are normalized (raw req.ip is rejected by express-rate-limit v8).
      return tokenId !== undefined ? `mrm-token:${tokenId}` : ipKeyGenerator(req.ip ?? "");
    },
  },
  // Public intake AI calls (live checks and vendor-document prefill) spend the
  // form's LLM key, so they are not relaxed in dev/test. Keyed on IP plus the
  // form id resolvePublicIntakeForm put on res.locals, so the by-id URL and the
  // slug URL of one form share one budget. The per-form hourly caps across all
  // visitors live in Redis (services/intakeLiveChecks/formBudget.ts).
  intakeLiveChecksVisitor: {
    windowMinutes: 1,
    maxRequests: 10,
    message: "Too many live check requests. Please try again in a minute.",
    keyGenerator: intakeVisitorKey,
  },
  intakePrefillVisitor: {
    windowMinutes: 10,
    maxRequests: 3,
    message: "Too many document uploads. Please try again in a few minutes.",
    keyGenerator: intakeVisitorKey,
  },
  // Suggested risk level and its explanation (#5190): its own count, so moving
  // between the risk step and the form never uses up the live checks.
  intakeTierSuggestionVisitor: {
    windowMinutes: 1,
    maxRequests: 20,
    message: "Too many risk level requests. Please try again in a minute.",
    keyGenerator: intakeVisitorKey,
  },
  // The OpenAI-compatible /v1 proxy for virtual keys. Mounted ahead of the
  // global ceiling because one customer app server sends all of its LLM
  // traffic from one IP. The per-key RPM and budget the gateway enforces are
  // the real controls; this per-IP cap only stops floods of requests with
  // made-up keys before they reach the gateway.
  virtualKeyProxy: {
    windowMinutes: 1,
    maxRequests: relaxed ? 100000 : 3000,
    message: "Too many requests from this IP, please slow down and retry",
    // The gateway's own per-key limits still apply when this one cannot count.
    onStoreError: "allow",
  },
  webhook: {
    windowMinutes: 1,
    maxRequests: relaxed ? 100000 : 100,
    message: "Too many webhook requests from this IP, please slow down and retry",
    // Signature-verified, and a rejected delivery may not be retried by the sender.
    onStoreError: "allow",
  },
  // Brute-force control on the actual login endpoints. Separate from `auth`
  // (which guards register/reset/change-password) because the window is shorter:
  // a credential-stuffing run is fast, and a one-minute lockout costs a real user
  // far less than fifteen. Relaxed in explicit dev/test so the E2E suite's
  // repeated UI logins from one localhost IP are not blocked.
  login: {
    windowMinutes: 1,
    maxRequests: relaxed ? 1000 : 5,
    message: "Too many login attempts from this IP, please try again after a minute",
  },
  // Outbound-email endpoints. These are not relaxed in dev/test: the cost being
  // controlled is sending mail to a third party, which is just as real locally.
  passwordResetEmail: {
    windowMinutes: 1,
    maxRequests: 5,
    message: "Too many password reset requests from this IP, please try again later",
  },
  inviteEmail: {
    windowMinutes: 1,
    maxRequests: 5,
    message: "Too many invite requests from this IP, please try again later",
  },
  invitationResend: {
    windowMinutes: 1,
    maxRequests: 5,
    message: "Too many resend requests from this IP, please try again later",
  },
  slackWorkspaceCreate: {
    windowMinutes: 60,
    maxRequests: 10,
    message:
      "Too many Slack workspace creation requests from this IP, please try again after an hour",
  },
  // Each verify triggers a DNS lookup, so the budget follows the organization,
  // not the network. authenticateJWT runs first, so req.organizationId is set;
  // the IP branch is a defensive fallback.
  ssoDomainVerify: {
    windowMinutes: 1,
    maxRequests: 10,
    message: "Too many domain verification requests, please try again in a minute",
    keyGenerator: (req) => {
      const organizationId = (req as { organizationId?: number }).organizationId;
      return organizationId !== undefined ? `org:${organizationId}` : ipKeyGenerator(req.ip ?? "");
    },
  },
  // Public and unauthenticated, so keyed per IP (the default): enough for a
  // person retyping an email, not for walking a list of domains.
  ssoDiscovery: {
    windowMinutes: 1,
    maxRequests: 10,
    message: "Too many sign-in lookups from this IP, please try again in a minute",
  },
  // Each request can send an email, so tighter than the lookup.
  ssoSendOptions: {
    windowMinutes: 1,
    maxRequests: 5,
    message: "Too many sign-in option requests from this IP, please try again in a minute",
  },
  // Vendor portal (routes/v1/vendorPortal.route.ts). The three sign-in endpoints take the
  // invitation token in the body and are keyed per IP; the limits that follow one invitation
  // (5 wrong codes, 5 codes an hour) are counted on the invitation itself. All of them refuse
  // requests when the store cannot answer.
  vendorPortalInvitation: {
    windowMinutes: 15,
    maxRequests: relaxed ? 100000 : 60,
    message: "Too many requests from this IP, please try again later",
  },
  // Each request can send an email.
  vendorPortalCode: {
    windowMinutes: 60,
    maxRequests: relaxed ? 100000 : 10,
    message: "Too many code requests from this IP, please try again later",
  },
  vendorPortalVerify: {
    windowMinutes: 15,
    maxRequests: relaxed ? 100000 : 20,
    message: "Too many attempts from this IP, please try again later",
  },
  // After authenticateVendorPortal, so the budget follows the assessment: contacts of one
  // vendor often share an office address.
  vendorPortalSave: {
    windowMinutes: 1,
    maxRequests: relaxed ? 100000 : 60,
    message: "Too many saves, please try again in a minute",
    keyGenerator: vendorPortalSessionKey,
  },
  vendorPortalFiles: {
    windowMinutes: 15,
    maxRequests: relaxed ? 100000 : 60,
    message: "Too many file requests, please try again later",
    keyGenerator: vendorPortalSessionKey,
  },
  // Load-balancer and uptime probes are legitimately frequent, so this ceiling is
  // generous — it exists to stop /health being used as a free amplification
  // endpoint, not to throttle monitoring.
  healthCheck: {
    windowMinutes: 1,
    maxRequests: relaxed ? 100000 : 1000,
    message: "Too many health-check requests from this IP, please slow down",
    // A probe must report Redis as down (/health/ready), not be blocked by it.
    onStoreError: "allow",
  },
});

/**
 * The rate limit configurations (see unnamedRateLimitConfigs), each with its
 * `name` set to its key, which gives every limiter its own Redis key prefix.
 *
 * @param relaxed - true to apply the loosened dev/test limits, false for production
 */
export const buildRateLimitConfigs = (relaxed: boolean): Record<string, RateLimitConfig> =>
  Object.fromEntries(
    Object.entries(unnamedRateLimitConfigs(relaxed)).map(([name, config]) => [
      name,
      { ...config, name },
    ]),
  );

/**
 * The configurations the running process actually uses, resolved once from NODE_ENV.
 */
export const RATE_LIMIT_CONFIGS = buildRateLimitConfigs(isNonProduction);

type RateLimitBody = (message: string) => unknown;

/**
 * The AI Gateway's error shape, used by the /v1 virtual key proxy's 429
 */
export const gatewayErrorBody: RateLimitBody = (message) => ({ detail: message });

/**
 * Creates a standardized rate limit error handler
 * Responds with the canonical STATUS_CODE[429] envelope by default:
 * { message: "Too Many Requests", data: <limiter-specific message> }
 */
const createRateLimitHandler = (message: string, toBody: RateLimitBody = STATUS_CODE[429]) => {
  return (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
    logger.warn(`Rate limit exceeded for IP ${clientIp} on ${req.baseUrl}${req.path}: ${message}`);
    res.status(429).json(toBody(message));
  };
};

/** The 503 message a rejecting limiter sends while its store cannot answer. */
export const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  "Rate limiting is temporarily unavailable, please retry shortly";

/** Retry-After, in seconds, on that 503. */
export const RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS = 10;

/** Redis key prefix of a named limiter. */
export const rateLimitKeyPrefix = (name: string): string => `rl:${name}:`;

/**
 * A Redis store for one limiter. Every limiter gets its own instance (the
 * library refuses a store shared between limiters) on the shared connection.
 */
const createRedisStore = (config: RateLimitConfig): Store => {
  if (!config.name) {
    // Without a name the limiter would fall back to the library's `rl:` prefix
    // and share its counts with every other unnamed limiter.
    throw new Error("A rate limiter on the Redis store needs a name for its key prefix");
  }
  return new RedisStore({
    prefix: rateLimitKeyPrefix(config.name),
    sendCommand: (command: string, ...args: string[]) =>
      sendRateLimitCommand(command, args) as Promise<RedisReply>,
  });
};

/** Shortest gap between two store error logs of one limiter. */
export const STORE_ERROR_LOG_INTERVAL_MS = 60_000;

type StoreErrorLog = (message: string) => void;

/**
 * An error log for one limiter's store errors, written at most once per
 * STORE_ERROR_LOG_INTERVAL_MS with a count of the ones held back. During an
 * outage every request that passes the limiter fails the same way; the
 * connection itself logs the outage once (database/redis.ts).
 */
const createStoreErrorLog = (name: string): StoreErrorLog => {
  let lastLoggedAt = Number.NEGATIVE_INFINITY;
  let suppressed = 0;
  return (message) => {
    const now = Date.now();
    if (now - lastLoggedAt < STORE_ERROR_LOG_INTERVAL_MS) {
      suppressed++;
      return;
    }
    const held = suppressed > 0 ? ` (${suppressed} more since the last report)` : "";
    lastLoggedAt = now;
    suppressed = 0;
    logger.error(`Rate limit store error, ${name} limiter: ${message}${held}`);
  };
};

/**
 * express-rate-limit's own logs for one limiter. Store errors (init, increment)
 * come with a message and go through the throttled store error log; its
 * configuration checks pass the error alone, once each, and are logged as they are.
 */
const createLibraryLogger = (name: string, logStoreError: StoreErrorLog): Options["logger"] => ({
  error: (error, message) => {
    if (message === undefined) {
      logger.error(`Rate limit configuration error, ${name} limiter: ${String(error)}`);
      return;
    }
    logStoreError(`${message}: ${String(error)}`);
  },
  warn: (error, message) =>
    logger.warn(`Rate limit warning, ${name} limiter: ${message ?? ""} ${String(error)}`.trim()),
});

/**
 * Wraps a limiter whose store errors are not passed over: express-rate-limit
 * hands such an error to next(), which would end in the generic error handler.
 * This answers 503 instead, in the limiter's own body shape, so a client can
 * tell "limit unavailable" from both a 429 and a server bug.
 */
const rejectOnStoreError = (
  limiter: RateLimitRequestHandler,
  toBody: RateLimitBody,
  logStoreError: StoreErrorLog,
): RateLimitRequestHandler => {
  const unavailableBody: RateLimitBody = toBody === gatewayErrorBody ? toBody : STATUS_CODE[503];
  const wrapped = (req: Request, res: Response, next: NextFunction) =>
    limiter(req, res, (error?: unknown) => {
      if (error === undefined) {
        next();
        return;
      }
      logStoreError(`rejecting ${req.baseUrl}${req.path} with 503: ${String(error)}`);
      if (res.headersSent) {
        next(error);
        return;
      }
      res.setHeader("Retry-After", String(RATE_LIMIT_UNAVAILABLE_RETRY_AFTER_SECONDS));
      res.status(503).json(unavailableBody(RATE_LIMIT_UNAVAILABLE_MESSAGE));
    });
  return Object.assign(wrapped, { resetKey: limiter.resetKey, getKey: limiter.getKey });
};

/**
 * Creates a rate limiter with the specified configuration
 * Uses express-rate-limit's built-in IP extraction and IPv6 normalization
 *
 * @param storeKind - where counts are kept; defaults to the process's
 *   RATE_LIMIT_STORE_KIND. Tests pass "redis" to run against a real Redis.
 */
export const createRateLimiter = (
  config: RateLimitConfig,
  toBody: RateLimitBody = STATUS_CODE[429],
  storeKind: RateLimitStoreKind = RATE_LIMIT_STORE_KIND,
): RateLimitRequestHandler => {
  const handler: Options["handler"] = createRateLimitHandler(config.message, toBody);
  const allowOnStoreError = config.onStoreError === "allow";
  const limiterName = config.name ?? "unnamed";
  const logStoreError = createStoreErrorLog(limiterName);
  const options: Partial<Options> = {
    windowMs: config.windowMinutes * 60 * 1000,
    max: config.maxRequests,
    standardHeaders: true, // Send rate limit info in RateLimit-* headers
    legacyHeaders: false, // Disable X-RateLimit-* headers
    handler,
    // Let express-rate-limit handle IP extraction with IPv6 support
    // This automatically uses req.ip with proper IPv6 normalization
    ...(config.keyGenerator ? { keyGenerator: config.keyGenerator } : {}),
    // Omitted for "memory", which keeps express-rate-limit's default MemoryStore.
    ...(storeKind === "redis" ? { store: createRedisStore(config) } : {}),
    passOnStoreError: allowOnStoreError,
    logger: createLibraryLogger(limiterName, logStoreError),
  };

  const limiter = rateLimit(options);
  return allowOnStoreError ? limiter : rejectOnStoreError(limiter, toBody, logStoreError);
};

/**
 * Rate limiter for file operations (upload, download, delete)
 * Restrictive limits due to expensive I/O operations
 */
export const fileOperationsLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.fileOperations);

/**
 * General API rate limiter: a loose per-IP ceiling for all API traffic,
 * mounted globally in app.ts ahead of the route mounts. Stricter per-route
 * limiters still apply on top of it.
 */
export const generalApiLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.generalApi);

/**
 * Strict rate limiter for authentication endpoints (login, register, reset)
 * Very restrictive to prevent brute force attacks
 */
export const authLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.auth);

/**
 * Rate limiter for the automatic access-token refresh endpoint
 * More generous than authLimiter because refresh is a routine, non-credential
 * operation that happens repeatedly during a normal session
 */
export const tokenRefreshLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.tokenRefresh);

/**
 * Rate limiter for AI Detection scan operations
 * Moderate limits as scans are resource-intensive
 */
export const aiDetectionScanLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.aiDetectionScan);

/**
 * Rate limiter for POST /ssoConfig/domains/:id/verify (a DNS lookup per call).
 * Keyed per organization.
 */
export const ssoDomainVerifyLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.ssoDomainVerify);

/**
 * Rate limiter for the public SSO lookup by email domain (POST /ssoConfig/discover).
 * Keyed per IP.
 */
export const ssoDiscoveryLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.ssoDiscovery);

/**
 * Rate limiter for the public sign-in options email (POST /ssoConfig/send-options).
 * Keyed per IP.
 */
export const ssoSendOptionsLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.ssoSendOptions);

/**
 * Rate limiter for AI-generated risk suggestions (POST /projectRisks/suggest-ai).
 * Keyed per-user: each request spends the org's own LLM budget, so the
 * allowance follows the account, not the network.
 */
export const riskSuggestionsAiLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.riskSuggestionsAi);

/**
 * Dedicated rate limiter for the MRM metric-ingestion push endpoint.
 * Generous vs. the auth/general limiters because ingestion is a legitimate
 * high-volume machine-to-machine flow (batched pushes from a monitoring cron),
 * but still bounded so a runaway pusher cannot flood the system.
 */
export const mrmIngestionLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.mrmIngestion);

/**
 * Rate limiter for public webhook endpoints.
 * Generous because webhooks are legitimate machine-to-machine pushes, but still
 * bounded so a misconfigured or malicious sender cannot flood the system.
 */
export const webhookLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.webhook);

/**
 * Per-IP ceiling for the /v1 virtual key proxy (see the virtualKeyProxy config).
 * Its 429 uses the AI Gateway's { detail } shape so /v1 clients see one format.
 */
export const virtualKeyProxyLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.virtualKeyProxy,
  gatewayErrorBody,
);

/**
 * Brute-force limiter for POST /users/login and /users/login-microsoft.
 * Tighter window than authLimiter because credential stuffing is fast and a
 * one-minute lockout is cheap for a legitimate user who mistyped a password.
 */
export const loginLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.login);

/** Limiter for the password-reset email endpoint (POST /mail/reset-password). */
export const passwordResetEmailLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.passwordResetEmail);

/** Limiter for the user-invite email endpoint (POST /mail/invite). */
export const inviteEmailLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.inviteEmail);

/** Limiter for re-sending an invitation (POST /invitations/:id/resend). */
export const invitationResendLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.invitationResend);

/** Limiter for connecting a Slack workspace (POST /extensions/slack/oauth/workspaces). */
export const slackWorkspaceCreateLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.slackWorkspaceCreate,
);

/** Generous limiter for the GET /health probe endpoint. */
export const healthCheckLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.healthCheck);

/** Per visitor and form: 10 a minute on the public intake live-check endpoint. */
export const intakeLiveChecksVisitorLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.intakeLiveChecksVisitor,
);

/** Per visitor and form: 20 a minute on the suggested risk level endpoints. */
export const intakeTierSuggestionVisitorLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.intakeTierSuggestionVisitor,
);

/** Per visitor and form: 3 per 10 minutes on the public intake prefill endpoint. */
export const intakePrefillVisitorLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.intakePrefillVisitor,
);

/** Vendor portal: reading an invitation link's state, per IP. */
export const vendorPortalInvitationLimiter = createRateLimiter(
  RATE_LIMIT_CONFIGS.vendorPortalInvitation,
);

/** Vendor portal: asking for a sign-in code, 10 an hour per IP. */
export const vendorPortalCodeLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.vendorPortalCode);

/** Vendor portal: verifying a sign-in code, 20 per 15 minutes per IP. */
export const vendorPortalVerifyLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.vendorPortalVerify);

/** Vendor portal: autosave and submit, 60 a minute per assessment. */
export const vendorPortalSaveLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.vendorPortalSave);

/** Vendor portal: evidence upload, download and delete, 60 per 15 minutes per assessment. */
export const vendorPortalFilesLimiter = createRateLimiter(RATE_LIMIT_CONFIGS.vendorPortalFiles);
