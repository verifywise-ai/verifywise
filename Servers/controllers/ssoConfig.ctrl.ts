import { Request, Response } from "express";
import {
  AzureADConfigData,
  OidcConfigData,
  SSOConfigData,
  SSOProvider,
} from "../domain.layer/interfaces/i.ssoConfig";
import {
  MASKED_SECRET,
  getSSOConfigQuery,
  isSSOFeatureEnabled,
  saveSSOConfigQuery,
  setSSOEnabledQuery,
} from "../utils/ssoConfig.utils";
import { discoverOidc, normalizeIssuerUrl, OidcError } from "../services/oidc.service";
import {
  azureAdProvider,
  discoverSsoOrganization,
  sendSsoSignInOptions,
  getSsoLoginMode,
  oidcProvider,
} from "../services/ssoLoginOptions.service";
import { validateOidcConfigInput } from "../services/oidcConfig.service";
import { decryptSecret } from "../utils/secretEncryption.utils";
import { UnsafeOutboundUrlError } from "../utils/safeOutboundUrl";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";

function maskConfig<T extends SSOConfigData>(config: T): T {
  return { ...config, client_secret: MASKED_SECRET };
}

/** The `provider` query value, or undefined when it names no supported provider. */
function parseProvider(req: Request): SSOProvider | undefined {
  const provider = (req.query.provider as string) || "AzureAD";
  return provider === "AzureAD" || provider === "OIDC" ? provider : undefined;
}

const unsupportedProvider = (req: Request, res: Response) =>
  res.status(400).json(STATUS_CODE[400](req.t!("Unsupported SSO provider")));

/**
 * The stored OpenID Connect settings with the secret decrypted, for the
 * masked re-save check; undefined when none exist or the secret cannot be read.
 */
async function getExistingOidcConfig(organizationId: number): Promise<OidcConfigData | undefined> {
  const row = await getSSOConfigQuery(organizationId, "OIDC");
  if (!row) return undefined;
  const stored = row.config_data as unknown as OidcConfigData;
  try {
    return { ...stored, client_secret: decryptSecret(stored.client_secret) };
  } catch {
    return undefined;
  }
}

async function saveOidcConfig(req: Request, res: Response, organizationId: number) {
  const existing = await getExistingOidcConfig(organizationId);
  const validated = validateOidcConfigInput(req.body, existing);
  if (!validated.ok) {
    return res.status(400).json(STATUS_CODE[400](req.t!(validated.message, validated.vars)));
  }
  try {
    const issuer_url = normalizeIssuerUrl(validated.config.issuer_url);
    await discoverOidc(issuer_url, validated.config.client_id, validated.config.client_secret);
    const saved = await saveSSOConfigQuery(organizationId, "OIDC", {
      ...validated.config,
      issuer_url,
    });
    return res.status(200).json(
      STATUS_CODE[200]({
        ...saved,
        config_data: maskConfig(saved.config_data),
      }),
    );
  } catch (error) {
    if (error instanceof UnsafeOutboundUrlError) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("The issuer URL must be a public HTTPS address")));
    }
    if (error instanceof OidcError && error.code === "issuer_mismatch") {
      return res
        .status(400)
        .json(
          STATUS_CODE[400](
            req.t!("The discovery document names a different issuer than the one configured"),
          ),
        );
    }
    if (error instanceof OidcError) {
      return res
        .status(400)
        .json(
          STATUS_CODE[400](
            req.t!("The OpenID Connect provider's discovery document could not be loaded"),
          ),
        );
    }
    throw error;
  }
}

export const getSSOConfig = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Organization context required")));
    }
    const provider = parseProvider(req);
    if (!provider) return unsupportedProvider(req, res);
    const config = await getSSOConfigQuery(organizationId, provider);
    if (!config) {
      return res.status(404).json(STATUS_CODE[404](req.t!("SSO configuration not found")));
    }
    return res.status(200).json(
      STATUS_CODE[200]({
        ...config,
        config_data: maskConfig(config.config_data),
      }),
    );
  } catch (error) {
    logStructured("error", "failed to fetch SSO config", "getSSOConfig", "ssoConfig.ctrl.ts");
    logger.error("Error in getSSOConfig:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
};

export const saveSSOConfig = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Organization context required")));
    }
    const provider = parseProvider(req);
    if (!provider) return unsupportedProvider(req, res);
    if (provider === "OIDC") return await saveOidcConfig(req, res, organizationId);
    const body = req.body as AzureADConfigData;
    if (!body?.client_id || !body?.client_secret || !body?.tenant_id) {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("client_id, client_secret, and tenant_id are required")));
    }
    const saved = await saveSSOConfigQuery(organizationId, provider, body);
    return res.status(201).json(
      STATUS_CODE[201]({
        ...saved,
        config_data: maskConfig(saved.config_data),
      }),
    );
  } catch (error) {
    logStructured("error", "failed to save SSO config", "saveSSOConfig", "ssoConfig.ctrl.ts");
    logger.error("Error in saveSSOConfig:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
};

export const enableSSO = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Organization context required")));
    }
    const provider = parseProvider(req);
    if (!provider) return unsupportedProvider(req, res);
    await setSSOEnabledQuery(organizationId, provider, true);
    return res.status(200).json(STATUS_CODE[200]({ message: "SSO enabled" }));
  } catch (error) {
    logStructured("error", "failed to enable SSO", "enableSSO", "ssoConfig.ctrl.ts");
    logger.error("Error in enableSSO:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
};

export const disableSSO = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId;
    if (!organizationId) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Organization context required")));
    }
    const provider = parseProvider(req);
    if (!provider) return unsupportedProvider(req, res);
    await setSSOEnabledQuery(organizationId, provider, false);
    return res.status(200).json(STATUS_CODE[200]({ message: "SSO disabled" }));
  } catch (error) {
    logStructured("error", "failed to disable SSO", "disableSSO", "ssoConfig.ctrl.ts");
    logger.error("Error in disableSSO:", error);
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
};

export const checkSSOStatus = async (req: Request, res: Response) => {
  try {
    const provider = parseProvider(req);
    if (!provider) return unsupportedProvider(req, res);
    const orgIdRaw = req.query.organizationId as string | undefined;
    const organizationId = orgIdRaw ? parseInt(orgIdRaw, 10) : undefined;
    const notEnabled = () =>
      res.status(200).json(STATUS_CODE[200]({ isEnabled: false, hasConfig: false }));
    if (!organizationId) return notEnabled();

    // This answer is public, so a turned-off configuration reads the same as
    // none: it must not tell a caller which organizations set SSO up.
    const config = await getSSOConfigQuery(organizationId, provider);
    if (!config || !config.is_enabled) return notEnabled();

    if (provider === "OIDC") {
      const oidc = await oidcProvider(config);
      if (!oidc) {
        return res
          .status(200)
          .json(STATUS_CODE[200]({ isEnabled: false, hasConfig: true, error: "discovery_failed" }));
      }
      return res.status(200).json(
        STATUS_CODE[200]({
          isEnabled: true,
          hasConfig: true,
          organizationId: config.organization_id,
          ...oidc,
        }),
      );
    }
    return res.status(200).json(
      STATUS_CODE[200]({
        isEnabled: true,
        hasConfig: true,
        organizationId: config.organization_id,
        ...azureAdProvider(config),
      }),
    );
  } catch (error) {
    logStructured("error", "failed to check SSO status", "checkSSOStatus", "ssoConfig.ctrl.ts");
    logger.error("Error in checkSSOStatus:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
};

export const discoverSSO = async (req: Request, res: Response) => {
  try {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    if (typeof email !== "string") {
      return res.status(200).json(STATUS_CODE[200]({ found: false }));
    }
    return res.status(200).json(STATUS_CODE[200](await discoverSsoOrganization(email)));
  } catch (error) {
    logStructured(
      "error",
      "failed to discover SSO organization",
      "discoverSSO",
      "ssoConfig.ctrl.ts",
    );
    logger.error("Error in discoverSSO:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
};

/**
 * Answers 200 {} before any work and whatever the address is, so the response
 * never says whether it belongs to an organization or was rate capped.
 */
export const sendSSOOptions = (req: Request, res: Response) => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  res.status(200).json(STATUS_CODE[200]({}));
  if (typeof email !== "string") return;
  setImmediate(() => {
    sendSsoSignInOptions(email).catch((error) => {
      logStructured(
        "error",
        "failed to send SSO sign-in options",
        "sendSSOOptions",
        "ssoConfig.ctrl.ts",
      );
      logger.error("Error in sendSSOOptions:", error);
    });
  });
};

export const getSSOLoginMode = async (req: Request, res: Response) => {
  try {
    return res.status(200).json(STATUS_CODE[200](await getSsoLoginMode()));
  } catch (error) {
    logStructured("error", "failed to get SSO login mode", "getSSOLoginMode", "ssoConfig.ctrl.ts");
    logger.error("Error in getSSOLoginMode:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
};

export const getSSOFeatureStatus = (_req: Request, res: Response) => {
  return res.status(200).json(STATUS_CODE[200]({ enabled: isSSOFeatureEnabled() }));
};
