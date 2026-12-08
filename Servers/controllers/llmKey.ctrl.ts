import { Request, Response } from "express";
import { UniqueConstraintError } from "sequelize";
import { sequelize } from "../database/db";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import { logEvent } from "../utils/logger/dbLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  createLLMKeyQuery,
  deleteLLMKeyQuery,
  getLLMKeyQuery,
  getLLMKeysQuery,
  getLLMKeyWithKeyByIdQuery,
  getLLMProviderUrl,
  isValidLLMProvider,
  updateLLMKeyByIdQuery,
} from "../utils/llmKey.utils";
import { ILLMKey, LLMProvider } from "../domain.layer/interfaces/i.llmKey";
import { resetVulnerabilityConsentOnProviderChangeQuery } from "../utils/aiDetectionRiskScoring.utils";
import {
  HAS_NON_KEY_CHARACTERS,
  LLMKeyToVerify,
  verifyLLMKey,
} from "../services/llmKeyVerification";
import { LLMKeyToList, listModelsForKey } from "../services/llmModelListing";
import { resolveModelId } from "../advisor/llmModelFactory";
import { LLM_PROVIDER_NAMES } from "../advisor/llmProviders";

import { translateError } from "../utils/i18n.utils";
import { roleHasPermission } from "../utils/rolePermissions.utils";
import { BUILTIN_ROLE_PERMISSIONS } from "../config/rolePermissions.config";
const fileName = "llmKey.ctrl.ts";

/**
 * Only the scheme and host of a provider URL. A credential can sit in the
 * user info, query string, path or fragment, and readers without
 * llmKeys.admin only need to see which endpoint is used.
 */
const urlOrigin = (url: string | null | undefined): string | null | undefined => {
  if (!url) return url;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/**
 * A Custom provider's credentials usually sit in its headers, and sometimes
 * in its URL (user:token@, ?api-key=, a path segment), so only roles that
 * manage keys (llmKeys.admin) see them. Everyone else gets the rest of the
 * row: the Advisor, reporting and Start here only need to know a key exists
 * and which provider/model it is. Built-in providers' URLs are fixed public
 * constants and stay as they are.
 *
 * If the permission lookup fails, the built-in role matrix (no database)
 * decides, so an Admin still gets full data: the edit form would otherwise
 * load the masked values and save them back over the real ones.
 */
const hideCredentialsUnlessManager = async <
  T extends { name?: string; custom_headers?: unknown; url?: string | null },
>(
  req: Request,
  keys: T[],
): Promise<T[]> => {
  let canManage: boolean;
  try {
    canManage = await roleHasPermission(req.organizationId ?? null, req.role!, "llmKeys.admin");
  } catch (error) {
    logger.error("Could not resolve llmKeys.admin; using the built-in role matrix:", error);
    canManage = BUILTIN_ROLE_PERMISSIONS[req.role!]?.has("llmKeys.admin") ?? false;
  }
  if (canManage) return keys;
  return keys.map((key) =>
    key.name === "Custom"
      ? { ...key, custom_headers: null, url: urlOrigin(key.url) }
      : { ...key, custom_headers: null },
  );
};

/**
 * Validate that custom_headers is a plain object with string keys and string values.
 */
function isValidCustomHeaders(headers: unknown): headers is Record<string, string> {
  if (typeof headers !== "object" || headers === null || Array.isArray(headers)) return false;
  return Object.entries(headers).every(([k, v]) => typeof k === "string" && typeof v === "string");
}

/**
 * The providers the legacy /api/llm-keys writes take. That surface is frozen
 * (Servers/CLAUDE.md), so providers added later are /api/v1 only.
 */
const LEGACY_LLM_PROVIDER_NAMES: readonly string[] = [
  "Anthropic",
  "OpenAI",
  "OpenRouter",
  "Custom",
];

/** The legacy writes' original refusal of a provider they do not take. */
const legacyProviderRefusal = (req: Request): string =>
  req.t!("Invalid provider name. Must be one of: Anthropic, OpenAI, OpenRouter, Custom");

/**
 * The provider, key, URL and headers of a key that is not saved yet, checked
 * the way create checks them: a known provider, a URL for Custom (built-in
 * providers always get their registry URL, whatever the body says), and
 * headers that are string pairs. An error is the translated message for a 400.
 * `legacy` limits the providers to the legacy surface's four.
 */
const readNewKeyInput = (
  req: Request,
  { legacy = false }: { legacy?: boolean } = {},
): { input: LLMKeyToList } | { error: string } => {
  const { name, key, url: userUrl, custom_headers } = req.body ?? {};

  if (!name || typeof name !== "string" || !key || typeof key !== "string") {
    return { error: req.t!("Name and key are required") };
  }
  if (legacy && !LEGACY_LLM_PROVIDER_NAMES.includes(name)) {
    return { error: legacyProviderRefusal(req) };
  }
  if (!isValidLLMProvider(name)) {
    return {
      error: req.t!("Invalid provider name. Must be one of: {providers}", {
        providers: LLM_PROVIDER_NAMES.join(", "),
      }),
    };
  }
  if (name === "Custom" && (!userUrl || typeof userUrl !== "string")) {
    return { error: req.t!("Endpoint URL is required for Custom provider") };
  }
  if (custom_headers !== undefined && custom_headers !== null) {
    if (!isValidCustomHeaders(custom_headers)) {
      return {
        error: req.t!("custom_headers must be an object with string keys and string values"),
      };
    }
  }
  return {
    input: {
      name: name as LLMProvider,
      key,
      url: name === "Custom" ? userUrl : getLLMProviderUrl(name as LLMProvider),
      custom_headers: custom_headers || null,
    },
  };
};

export const getLLMKeyStatus = async (req: Request, res: Response) => {
  const functionName = "getLLMKeyStatus";

  logStructured("processing", `starting LLM Key status check`, functionName, fileName);
  try {
    const llmKeys = await getLLMKeysQuery(req.organizationId!);
    const providers = [...new Set(llmKeys.map((k: any) => k.name as string))];
    logStructured(
      "successful",
      `LLM Key status: ${llmKeys.length} keys found`,
      functionName,
      fileName,
    );
    return res.status(200).json(
      STATUS_CODE[200]({
        hasKeys: llmKeys.length > 0,
        keyCount: llmKeys.length,
        providers,
      }),
    );
  } catch (error) {
    logStructured("error", `unexpected error checking LLM Key status`, functionName, fileName);
    logger.error("Error in getLLMKeyStatus:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

export const getLLMKeys = async (req: Request, res: Response) => {
  const functionName = "getLLMKeys";

  logger.debug(`Fetching LLM Keys`);
  logStructured("processing", `starting LLM Keys fetch`, functionName, fileName);
  try {
    const llmKeys = await hideCredentialsUnlessManager(
      req,
      await getLLMKeysQuery(req.organizationId!),
    );
    logStructured("successful", `fetched ${llmKeys.length} LLM Keys`, functionName, fileName);
    logger.debug(`Fetched ${llmKeys.length} LLM Keys`);
    return res.status(200).json(STATUS_CODE[200](llmKeys));
  } catch (error) {
    logStructured("error", `unexpected error fetching LLM Keys`, functionName, fileName);
    await logEvent(
      "Error",
      `Unexpected error fetching LLM Keys: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("Error in getLLMKeys:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

export const getLLMKey = async (req: Request, res: Response) => {
  const functionName = "getLLMKey";

  logger.debug(`Fetching LLM Keys`);
  logStructured("processing", `starting LLM Key fetch`, functionName, fileName);
  try {
    const name = req.params.name as string;
    const llmKey = await hideCredentialsUnlessManager(
      req,
      await getLLMKeyQuery(req.organizationId!, name),
    );
    logStructured("successful", `fetched LLM Key`, functionName, fileName);
    logger.debug(`Fetched LLM Key with name: ${name}`);
    return res.status(200).json(STATUS_CODE[200](llmKey));
  } catch (error) {
    logStructured("error", `unexpected error fetching LLM Key`, functionName, fileName);
    await logEvent(
      "Error",
      `Unexpected error fetching LLM Key: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("Error in getLLMKey:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * The v1 writes check the key with its provider before saving
 * (`services/llmKeyVerification.ts`). The legacy /api/llm-keys writes keep
 * their contract (ADR 0001) and save without a check.
 */
interface WriteOptions {
  verify: boolean;
}

/**
 * Check the key and send the refusal when it fails. Returns true when a
 * response was sent. A rejection is a 400; "could not check" is a 409 unless
 * the body says skip_verification: true, in which case the save goes on.
 * Both carry { message, code } and, for a more specific cause, `reason`.
 */
const refuseUnverifiedKey = async (
  req: Request,
  res: Response,
  input: LLMKeyToVerify,
): Promise<boolean> => {
  const result = await verifyLLMKey(input);
  if (result.ok) return false;
  const { code, reason } = result;
  const extra = reason ? { reason } : {};
  if (code === "unreachable") {
    if (req.body?.skip_verification === true) return false;
    const message =
      reason === "cannot_list_models"
        ? req.t!("This key cannot list models, so it could not be fully checked.")
        : reason === "model_not_listed"
          ? input.name === "Custom"
            ? req.t!("{model} is not in this endpoint's model list.", { model: input.model })
            : req.t!("{model} is not in {provider}'s model list.", {
                model: input.model,
                provider: input.name,
              })
          : req.t!("Could not reach {provider} to check this key.", {
              provider: input.name === "Custom" ? req.t!("the endpoint") : input.name,
            });
    res.status(409).json(STATUS_CODE[409]({ message, code, ...extra }));
    return true;
  }
  const message =
    code === "workspace_required"
      ? req.t!(
          "This Anthropic key is not tied to a workspace. Create the key inside a workspace in the Anthropic Console, or enter the workspace ID.",
        )
      : code === "model_unavailable"
        ? req.t!("This key cannot use {model}. Choose another model.", { model: input.model })
        : reason === "bad_characters"
          ? req.t!("The key contains characters a key cannot have. Paste it again.")
          : req.t!("The provider rejected this key. Check that you copied all of it.");
  res.status(400).json(STATUS_CODE[400]({ message, code, ...extra }));
  return true;
};

/** Only the error's name: a fetch or header error can quote the key. */
const logVerificationFailure = (error: unknown) =>
  logger.error(`Error verifying LLM key: ${(error as Error)?.name ?? "unknown error"}`);

export const createLLMKey = (req: Request, res: Response) =>
  createLLMKeyWith(req, res, { verify: false });

/** POST /api/v1/llm-keys: the key is checked with its provider first. */
export const createLLMKeyV1 = (req: Request, res: Response) =>
  createLLMKeyWith(req, res, { verify: true });

const createLLMKeyWith = async (req: Request, res: Response, { verify }: WriteOptions) => {
  const functionName = "createLLMKey";

  const { model } = req.body;
  const checked = readNewKeyInput(req, { legacy: !verify });
  if ("error" in checked) {
    return res.status(400).json(STATUS_CODE[400](checked.error));
  }
  const { name, key, url, custom_headers } = checked.input;

  // Checked before the transaction opens: the provider can take seconds.
  if (verify) {
    try {
      const refused = await refuseUnverifiedKey(req, res, {
        name,
        key,
        // The model the Advisor will use, the provider default when none is set.
        model: resolveModelId({ name, model: typeof model === "string" ? model : null }),
        url,
        custom_headers,
      });
      if (refused) {
        logStructured("error", `LLM Key for ${name} failed verification`, functionName, fileName);
        return;
      }
    } catch (error) {
      logVerificationFailure(error);
      return res
        .status(500)
        .json(STATUS_CODE[500](req.t!("The key could not be checked. Try again.")));
    }
  }

  const transaction = await sequelize.transaction();
  logStructured("processing", `starting LLM Key creation for ${name}`, functionName, fileName);
  logger.debug(`Creating LLM Key: ${name}`);
  try {
    const data: ILLMKey = {
      name,
      key,
      url,
      model,
      custom_headers,
    };
    const llmKey = await createLLMKeyQuery(data, req.organizationId!, transaction);
    logStructured("successful", `created LLM Key ${llmKey.id}`, functionName, fileName);
    logger.debug(`Created LLM Key: ${llmKey.id}`);

    await transaction.commit();
    return res.status(201).json(STATUS_CODE[201](llmKey));
  } catch (error) {
    await transaction.rollback();
    if (error instanceof ValidationException) {
      logStructured("error", `validation failed: ${error.message}`, functionName, fileName);
      await logEvent(
        "Error",
        `Validation error during LLM Key creation: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }
    if (error instanceof UniqueConstraintError) {
      logStructured("error", `duplicate API key value`, functionName, fileName);
      await logEvent(
        "Error",
        `Duplicate API key value during LLM Key creation`,
        req.userId!,
        req.organizationId!,
      );
      return res
        .status(400)
        .json(
          STATUS_CODE[400](
            req.t!(
              "This API key is already configured. Please use a different API key or edit the existing entry.",
            ),
          ),
        );
    }
    logStructured("error", `unexpected error: ${name}`, functionName, fileName);
    await logEvent(
      "Error",
      `Unexpected error during LLM Key creation: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("Error in createLLMKey:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

export const updateLLMKey = (req: Request, res: Response) =>
  updateLLMKeyWith(req, res, { verify: false });

/** PATCH /api/v1/llm-keys/:id: a change to the key, provider, URL, model or headers is checked first. */
export const updateLLMKeyV1 = (req: Request, res: Response) =>
  updateLLMKeyWith(req, res, { verify: true });

const updateLLMKeyWith = async (req: Request, res: Response, { verify }: WriteOptions) => {
  const functionName = "updateLLMKey";

  const { name, key, model, url: userUrl, custom_headers } = req.body;
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  // The legacy write keeps its original four providers and refusal.
  if (!verify && name && !LEGACY_LLM_PROVIDER_NAMES.includes(name)) {
    return res.status(400).json(STATUS_CODE[400](legacyProviderRefusal(req)));
  }

  // Validate that name is a valid LLM provider if provided
  if (name && !isValidLLMProvider(name)) {
    return res.status(400).json(
      STATUS_CODE[400](
        req.t!("Invalid provider name. Must be one of: {providers}", {
          providers: LLM_PROVIDER_NAMES.join(", "),
        }),
      ),
    );
  }

  // For Custom provider, URL is required
  if (name === "Custom" && userUrl !== undefined) {
    if (typeof userUrl !== "string" || !userUrl) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("Endpoint URL is required for Custom provider")));
    }
  }

  // Validate custom_headers if provided
  if (custom_headers !== undefined && custom_headers !== null) {
    if (!isValidCustomHeaders(custom_headers)) {
      return res
        .status(400)
        .json(
          STATUS_CODE[400](
            req.t!("custom_headers must be an object with string keys and string values"),
          ),
        );
    }
  }

  // A change to anything the provider sees is checked against the key as it
  // will be saved: the request's fields over the stored ones. Before the
  // transaction opens, since the provider can take seconds.
  const changesWhatProviderSees =
    name !== undefined ||
    key !== undefined ||
    userUrl !== undefined ||
    model !== undefined ||
    custom_headers !== undefined;
  const mustCheck = verify && changesWhatProviderSees;
  // A URL without a provider only means something for a stored Custom key.
  const urlOnly = !name && userUrl !== undefined;

  let stored: Awaited<ReturnType<typeof getLLMKeyWithKeyByIdQuery>> = null;
  if (mustCheck || urlOnly) {
    try {
      stored = await getLLMKeyWithKeyByIdQuery(id, req.organizationId!);
    } catch (error) {
      logger.error(`Error loading LLM key ${id}: ${(error as Error)?.name ?? "unknown error"}`);
      return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
    }
    if (!stored) {
      logStructured("error", `LLM Key not found for update: ID ${id}`, functionName, fileName);
      return res.status(404).json(STATUS_CODE[404]({}));
    }
  }

  // For Custom provider, use user-provided URL; otherwise auto-populate
  let url: string | undefined;
  if (name === "Custom") {
    url = userUrl;
  } else if (name) {
    url = getLLMProviderUrl(name as LLMProvider);
  } else if (urlOnly && stored?.name === "Custom") {
    if (typeof userUrl !== "string" || !userUrl) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("Endpoint URL is required for Custom provider")));
    }
    url = userUrl;
  }

  // A new provider or endpoint never gets the stored key or headers: the key
  // has to be sent again, and stored headers are dropped unless resent.
  const urlChanged = !!stored && url !== undefined && url !== stored.url;
  const destinationChanged = !!stored && ((!!name && name !== stored.name) || urlChanged);
  if (verify && destinationChanged && !key) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](
          req.t!("Enter the API key again when you change the provider or the endpoint."),
        ),
      );
  }
  const headersToSave =
    custom_headers !== undefined ? custom_headers || null : verify && urlChanged ? null : undefined;

  if (mustCheck && stored) {
    try {
      const effectiveName = (name || stored.name) as LLMProvider;
      const refused = await refuseUnverifiedKey(req, res, {
        name: effectiveName,
        key: key || stored.key,
        model: resolveModelId({ name: effectiveName, model: model || stored.model }),
        url: url !== undefined ? url : stored.url,
        custom_headers: headersToSave !== undefined ? headersToSave : stored.custom_headers,
      });
      if (refused) {
        logStructured("error", `LLM Key ${id} failed verification`, functionName, fileName);
        return;
      }
    } catch (error) {
      logVerificationFailure(error);
      return res
        .status(500)
        .json(STATUS_CODE[500](req.t!("The key could not be checked. Try again.")));
    }
  }

  const transaction = await sequelize.transaction();
  logStructured("processing", `starting LLM Key update for ${name}`, functionName, fileName);
  logger.debug(`Updating LLM Key: ${name}`);
  try {
    const data: Partial<ILLMKey> = {
      ...(name && { name: name as LLMProvider }),
      ...(key && { key }),
      ...(url !== undefined && { url }),
      ...(model && { model }),
      ...(headersToSave !== undefined && { custom_headers: headersToSave }),
    };
    // A different provider or endpoint invalidates AI Detection's consent to
    // send code through this key; compare against the stored values first.
    await resetVulnerabilityConsentOnProviderChangeQuery(
      id,
      req.organizationId!,
      { name: data.name, url: data.url },
      transaction,
    );
    const llmKey = await updateLLMKeyByIdQuery(id, data, req.organizationId!, transaction);

    if (llmKey) {
      logStructured("successful", `updated LLM Key ${id}`, functionName, fileName);
      logger.debug(`updated LLM Key: ${id}`);

      await transaction.commit();
      return res.status(200).json(STATUS_CODE[200](llmKey));
    }

    await transaction.rollback();
    logStructured("error", `LLM Key not found for update: ID ${id}`, functionName, fileName);

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await transaction.rollback();
    if (error instanceof ValidationException) {
      logStructured("error", `validation failed: ${error.message}`, functionName, fileName);
      await logEvent(
        "Error",
        `Validation error during LLM Key update: ${error.message}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(400).json(STATUS_CODE[400](translateError(req, error)));
    }
    if (error instanceof UniqueConstraintError) {
      logStructured("error", `duplicate API key value`, functionName, fileName);
      await logEvent(
        "Error",
        `Duplicate API key value during LLM Key update`,
        req.userId!,
        req.organizationId!,
      );
      return res
        .status(400)
        .json(
          STATUS_CODE[400](
            req.t!("This API key is already configured. Please use a different API key."),
          ),
        );
    }
    logStructured("error", `unexpected error: ${name}`, functionName, fileName);
    await logEvent(
      "Error",
      `Unexpected error during LLM Key update: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("Error in updateLLMKey:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * Send the chat models a key can use: 200 with { models, defaultModel,
 * complete }, or the key check's refusals, 400 { message, code:
 * "invalid_key" } and 409 { message, code: "unreachable" }, so the form
 * handles both the same way. The key is never sent back or logged.
 */
const sendModelList = async (req: Request, res: Response, input: LLMKeyToList) => {
  let result;
  try {
    result = await listModelsForKey(input);
  } catch (error) {
    // Only the error's name: a fetch or header error can quote the key.
    logger.error(`Error listing LLM models: ${(error as Error)?.name ?? "unknown error"}`);
    return res
      .status(500)
      .json(STATUS_CODE[500](req.t!("The model list could not be loaded. Try again.")));
  }
  if (result.ok) {
    const { models, defaultModel, complete } = result;
    return res.status(200).json(STATUS_CODE[200]({ models, defaultModel, complete }));
  }
  if (result.code === "unreachable") {
    const message = req.t!("Could not get the model list from {provider}.", {
      provider: input.name === "Custom" ? req.t!("the endpoint") : input.name,
    });
    return res.status(409).json(STATUS_CODE[409]({ message, code: result.code }));
  }
  const badCharacters = HAS_NON_KEY_CHARACTERS.test(input.key);
  const message = badCharacters
    ? req.t!("The key contains characters a key cannot have. Paste it again.")
    : req.t!("The provider rejected this key. Check that you copied all of it.");
  return res.status(400).json(
    STATUS_CODE[400]({
      message,
      code: result.code,
      ...(badCharacters ? { reason: "bad_characters" } : {}),
    }),
  );
};

/**
 * POST /api/v1/llm-keys/models: the models a key that is not saved yet can
 * use. The body is checked the way create checks it.
 */
export const listLLMKeyModels = async (req: Request, res: Response) => {
  const checked = readNewKeyInput(req);
  if ("error" in checked) {
    return res.status(400).json(STATUS_CODE[400](checked.error));
  }
  return sendModelList(req, res, checked.input);
};

/**
 * GET /api/v1/llm-keys/:id/models: the models a saved key of the caller's
 * organization can use, with its stored key, URL and headers. Another
 * organization's id, or one that is not a positive integer, is a 404.
 */
export const listStoredLLMKeyModels = async (req: Request, res: Response) => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = /^\d+$/.test(raw ?? "") ? Number(raw) : NaN;
  const notFound = () =>
    res.status(404).json(STATUS_CODE[404]({ message: req.t!("LLM key not found") }));
  if (!Number.isSafeInteger(id) || id < 1) return notFound();

  let stored: Awaited<ReturnType<typeof getLLMKeyWithKeyByIdQuery>>;
  try {
    stored = await getLLMKeyWithKeyByIdQuery(id, req.organizationId!);
  } catch (error) {
    logger.error(`Error loading LLM key ${id}: ${(error as Error)?.name ?? "unknown error"}`);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
  if (!stored) return notFound();

  return sendModelList(req, res, {
    name: stored.name as LLMProvider,
    key: stored.key,
    url: stored.url,
    custom_headers: stored.custom_headers,
  });
};

export const deleteLLMKey = async (req: Request, res: Response) => {
  const functionName = "deleteLLMKey";

  const { id } = req.params;
  logger.debug(`Deleting LLM Key: ${id}`);
  logStructured("processing", `starting LLM Key deletion for ${id}`, functionName, fileName);
  try {
    const idValue = Array.isArray(id) ? id[0] : id;
    const success = await deleteLLMKeyQuery(parseInt(idValue), req.organizationId!);
    if (!success) {
      logStructured("error", `LLM Key not found: ${id}`, functionName, fileName);
      await logEvent(
        "Error",
        `LLM Key not found for deletion: ${id}`,
        req.userId!,
        req.organizationId!,
      );
      await logEvent(
        "Error",
        `LLM Key not found for deletion: ${id}`,
        req.userId!,
        req.organizationId!,
      );
      return res.status(404).json(STATUS_CODE[404]({ message: req.t!("LLM key not found") }));
    }
    logStructured("successful", `deleted LLM Key: ${id}`, functionName, fileName);
    logger.debug(`Deleted LLM Key: ${id}`);
    return res
      .status(200)
      .json(STATUS_CODE[200]({ message: req.t!("LLM Key deleted successfully") }));
  } catch (error) {
    logStructured("error", `unexpected error: ${id}`, functionName, fileName);
    await logEvent(
      "Error",
      `Unexpected error during LLM Key deletion: ${(error as Error).message}`,
      req.userId!,
      req.organizationId!,
    );
    logger.error("Error in deleteLLMKey:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};
