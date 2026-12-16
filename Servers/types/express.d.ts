import "express";
import type { Transaction } from "sequelize";
import type { SupportedLang, Translator } from "../utils/i18n.utils";

declare module "express" {
  interface Request {
    userId?: number;
    role?: string;
    /**
     * File id from the route, parsed once by requireFileAccess after the
     * access check. Handlers behind it use this instead of re-parsing, so the
     * file checked is the file acted on.
     */
    fileId?: number;
    /** Resolved request language from Accept-Language. Set by i18nMiddleware. */
    lang?: SupportedLang;
    /** Translator bound to req.lang. Set by i18nMiddleware. */
    t?: Translator;
    /**
     * Organization ID for tenant isolation in shared-schema multi-tenancy.
     * Use this for database queries with WHERE organization_id = :organizationId
     */
    organizationId?: number;
    /**
     * Tenant hash string derived from organizationId.
     * Use this for tenant-schema queries like FROM "${tenantHash}".table_name
     * or for log file paths.
     */
    tenantHash?: string;
    /**
     * True when the authenticated user is a SuperAdmin (role_id = 5).
     * Set by authenticateJWT middleware.
     */
    isSuperAdmin?: boolean;
    /**
     * How authenticateJWT verified the caller: a session JWT (the console) or
     * an API token. Recorded as the channel of super admin activity.
     */
    authMethod?: "session" | "api_token";
    /** The MCP connection (oauth_grants.id) whose access token authenticated the request. Set by authenticateJWTForMcp. */
    mcpGrantId?: number;
    /** The api_tokens row that authenticated the request, when it was an API token. */
    apiTokenId?: number;
    /** Test bypass flag set by createTestApp({ bypassAuth: true }) for integration tests */
    testBypassAuth?: boolean;
    /** Per-request correlation id. Set by requestMetricsMiddleware. */
    requestId?: string;
    /**
     * RLS Phase 2 (flag-gated): per-request transaction scoped by
     * `SET LOCAL app.current_org`. Set by rlsEnforcement (invoked from
     * authenticateJWT) only when RLS_ENFORCEMENT_ENABLED=true.
     */
    rlsTransaction?: Transaction;
    /** Virtual key context, set by virtualKeyAuth middleware for /v1/* proxy routes */
    virtualKey?: {
      id: number;
      organizationId: number;
      name: string;
      allowed_endpoint_ids: number[];
      metadata: Record<string, string>;
    };
    /**
     * MRM ingestion-token context, set by mrmIngestionAuth middleware on the
     * machine-auth metric-push route. Distinct from JWT auth: pushes come from
     * headless customer pipelines, not a logged-in user.
     * `modelInventoryId` is null for an org-wide token, or a model id for a
     * per-model-scoped token.
     */
    mrmIngestionToken?: {
      tokenId: number;
      organizationId: number;
      modelInventoryId: number | null;
    };
  }
}
