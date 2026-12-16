import { createHash, randomBytes } from "crypto";
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { decrypt, encrypt } from "../../utils/encryption.utils";
import { logStructured, logStructuredError } from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { withClaim } from "../sync-engine/claim";
import { SyncInProgressError, isUniqueViolation } from "../sync-engine/errors";
import { COPILOT_USAGE_KEY, CONNECT_ATTEMPT_MINUTES } from "./copilotUsage.constants";
import { CopilotUsageError } from "./copilotUsage.errors";
import { copilotRedirectUri } from "./credentials.service";
import { GraphError, createGraphClient } from "./graphClient";
import {
  MicrosoftAuthError,
  buildAdminConsentUrl,
  buildSignInUrl,
  evictAppToken,
  verifyAdminSignIn,
} from "./microsoftAuth";
import { withinMicrosoftLimit } from "./microsoftLimit";

export { CopilotUsageError };

const fileName = "connection.service.ts";

/**
 * The Microsoft 365 connection of an organization: notice, sign-in, admin consent, test
 * call, active.
 *
 * Every exported function runs in inOrganizationQueryScope, so its writes commit on their
 * own and not with the request, whose transaction is rolled back on an answer of 400 or
 * more: a consumed state stays consumed. Because others may write during a call to
 * Microsoft, what is stored after it is conditional on the row (or attempt) it was made for.
 *
 * Nothing here holds a transaction during such a call. With row-level security off, none is
 * open. With it on, the request's own transaction (rls.middleware) stays open until the
 * answer and keeps a pooled connection, for up to MICROSOFT_INTERACTIVE_LIMIT_MS. The pool
 * must be sized for that when row-level security is on.
 */

export type ConnectionStatus = "not_connected" | "pending" | "active" | "needs_attention";

export interface ConnectionView {
  status: ConnectionStatus;
  status_reason: string | null;
  tenant_id: string | null;
  tenant_admin_email: string | null;
  connected_at: string | null;
  notice_confirmed_at: string | null;
}

export interface ConnectionRow {
  id: number;
  status: ConnectionStatus;
  status_reason: string | null;
  tenant_id: string | null;
  tenant_admin_email: string | null;
  connected_at: Date | null;
  notice_confirmed_at: Date | null;
}

type AttemptStep = "sign_in" | "consent";

interface AttemptRow {
  id: number;
  verifier_encrypted: string | null;
  nonce_encrypted: string | null;
  tenant_id: string | null;
  tenant_admin_email: string | null;
}

const CONNECTION_COLUMNS =
  "id, status, status_reason, tenant_id, tenant_admin_email, connected_at, notice_confirmed_at";

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const randomToken = () => randomBytes(32).toString("base64url");
const hashState = (state: string) => sha256(state).toString("hex");

/** Shared with teams.service. Runs a write and returns the rows of its RETURNING clause. */
export async function write<T>(
  sql: string,
  replacements: Record<string, unknown>,
  transaction?: Transaction,
): Promise<T[]> {
  const [rows] = (await sequelize.query(sql, { replacements, transaction })) as unknown as [
    T[] | undefined,
    unknown,
  ];
  return rows ?? [];
}

function toView(row: ConnectionRow | undefined): ConnectionView {
  return {
    status: row?.status ?? "not_connected",
    status_reason: row?.status_reason ?? null,
    tenant_id: row?.tenant_id ?? null,
    tenant_admin_email: row?.tenant_admin_email ?? null,
    connected_at: row?.connected_at?.toISOString() ?? null,
    notice_confirmed_at: row?.notice_confirmed_at?.toISOString() ?? null,
  };
}

export async function loadConnection(orgId: number): Promise<ConnectionRow | undefined> {
  const rows = await sequelize.query<ConnectionRow>(
    `SELECT ${CONNECTION_COLUMNS} FROM copilot_usage_connections WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return rows[0];
}

/** Connection changes that span statements (claiming a tenant, disconnecting) take this lock first. */
export async function lockConnection(
  orgId: number,
  transaction: Transaction,
): Promise<ConnectionRow | undefined> {
  const rows = await sequelize.query<ConnectionRow>(
    `SELECT ${CONNECTION_COLUMNS} FROM copilot_usage_connections
      WHERE organization_id = :orgId FOR UPDATE;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0];
}

/**
 * Teams and people belong to one tenant, so while any are stored no other tenant may be
 * connected. People can outlast their team; a disconnect deletes both.
 */
async function assertTenantAllowed(
  orgId: number,
  current: ConnectionRow | undefined,
  tenantId: string,
  transaction?: Transaction,
): Promise<void> {
  if (current?.tenant_id === tenantId) return;
  const stored = await sequelize.query(
    `SELECT id FROM copilot_usage_teams WHERE organization_id = :orgId
     UNION ALL
     SELECT id FROM copilot_usage_people WHERE organization_id = :orgId
     LIMIT 1;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );
  if (stored.length > 0) throw new CopilotUsageError("disconnect_first");
}

/** The action is already saved, so a failed entry is logged and never fails it. */
async function audit(
  orgId: number,
  userId: number,
  eventType: "Create" | "Update" | "Delete",
  entityId: number | null,
  description: string,
): Promise<void> {
  try {
    await appendToAuditLedger({
      organizationId: orgId,
      entryType: "event_log",
      userId,
      eventType,
      entityType: "copilot_usage",
      entityId,
      description,
    });
  } catch (error) {
    logStructuredError("Copilot usage audit entry could not be written", error, "audit", fileName);
  }
}

/** Uses up the attempt this state belongs to. Commits at once, whatever happens next. */
async function consumeAttempt(
  orgId: number,
  userId: number,
  step: AttemptStep,
  state: unknown,
): Promise<AttemptRow> {
  if (typeof state !== "string" || !state) throw new CopilotUsageError("invalid_state");
  const [attempt] = await write<AttemptRow>(
    `UPDATE copilot_usage_connect_attempts SET used_at = now()
      WHERE state_hash = :stateHash AND organization_id = :orgId AND user_id = :userId
        AND step = :step AND used_at IS NULL AND expires_at > now()
      RETURNING *;`,
    { stateHash: hashState(state), orgId, userId, step },
  );
  if (!attempt) throw new CopilotUsageError("invalid_state");
  return attempt;
}

/** False once a disconnect has deleted the attempt a flow started from. */
async function attemptExists(
  orgId: number,
  attemptId: number,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query(
    `SELECT id FROM copilot_usage_connect_attempts
      WHERE id = :attemptId AND organization_id = :orgId;`,
    { replacements: { attemptId, orgId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
}

const SIGN_IN_REFUSALS = ["not_admin", "nonce_mismatch", "no_tenant", "exchange_failed"] as const;

/**
 * An outage, a missing app registration or a fixed catch-all code; only our own error code is
 * logged.
 */
export function microsoftFailure(error: unknown, functionName: string): CopilotUsageError {
  const code =
    error instanceof GraphError || error instanceof MicrosoftAuthError ? error.code : "unexpected";
  // No registration: the Admin's to fix in the settings, not a failure of Microsoft's.
  if (code === "not_configured") return new CopilotUsageError("app_registration_missing");
  logStructured("error", `Copilot usage Microsoft call failed: ${code}`, functionName, fileName);
  return new CopilotUsageError(
    code === "unavailable" || code === "throttled" ? "microsoft_unavailable" : "microsoft_error",
  );
}

export function getConnection(orgId: number): Promise<ConnectionView> {
  return inOrganizationQueryScope(orgId, async () => toView(await loadConnection(orgId)));
}

/** Records that the organization told its employees. The latest confirmation is kept. */
export function confirmNotice(orgId: number, userId: number): Promise<void> {
  return inOrganizationQueryScope(orgId, async () => {
    const [row] = await write<{ id: number }>(
      `INSERT INTO copilot_usage_connections
         (organization_id, notice_confirmed_at, notice_confirmed_by)
       VALUES (:orgId, now(), :userId)
       ON CONFLICT (organization_id) DO UPDATE
         SET notice_confirmed_at = now(), notice_confirmed_by = :userId, updated_at = now()
       RETURNING id;`,
      { orgId, userId },
    );
    await audit(
      orgId,
      userId,
      "Update",
      row.id,
      "Confirmed that employees were told about Copilot usage monitoring",
    );
  });
}

/** Starts the administrator sign-in that proves which tenant the Admin may connect. */
export function startSignIn(orgId: number, userId: number): Promise<{ url: string }> {
  return inOrganizationQueryScope(orgId, async () => {
    if (!(await loadConnection(orgId))?.notice_confirmed_at) {
      throw new CopilotUsageError("notice_required");
    }
    await write(
      `DELETE FROM copilot_usage_connect_attempts
        WHERE organization_id = :orgId AND expires_at <= now();`,
      { orgId },
    );
    const state = randomToken();
    const nonce = randomToken();
    const verifier = randomToken();
    let url: string;
    try {
      url = await withinMicrosoftLimit(() =>
        buildSignInUrl({
          orgId,
          state,
          nonce,
          codeChallenge: sha256(verifier).toString("base64url"),
          redirectUri: copilotRedirectUri(),
        }),
      );
    } catch (error) {
      throw microsoftFailure(error, "startSignIn");
    }
    await write(
      `INSERT INTO copilot_usage_connect_attempts
         (organization_id, user_id, step, state_hash, verifier_encrypted, nonce_encrypted, expires_at)
       VALUES (:orgId, :userId, 'sign_in', :stateHash, :verifier, :nonce,
               now() + make_interval(mins => :minutes));`,
      {
        orgId,
        userId,
        stateHash: hashState(state),
        verifier: encrypt(verifier),
        nonce: encrypt(nonce),
        minutes: CONNECT_ATTEMPT_MINUTES,
      },
    );
    return { url };
  });
}

/**
 * Finishes the sign-in and returns the admin consent URL of the verified tenant. The tenant
 * waits on the consent attempt; the connection does not change before completeConsent.
 */
export function completeSignIn(
  orgId: number,
  userId: number,
  input: { code: string; state: string },
): Promise<{ consentUrl: string }> {
  return inOrganizationQueryScope(orgId, async () => {
    const attempt = await consumeAttempt(orgId, userId, "sign_in", input.state);
    if (
      typeof input.code !== "string" ||
      !input.code ||
      !attempt.verifier_encrypted ||
      !attempt.nonce_encrypted
    ) {
      throw new CopilotUsageError("exchange_failed");
    }
    const codeVerifier = decrypt(attempt.verifier_encrypted);
    const nonce = decrypt(attempt.nonce_encrypted);

    const state = randomToken();
    let tenantId: string;
    let email: string | null;
    let consentUrl: string;
    try {
      const signedIn = await withinMicrosoftLimit(() =>
        verifyAdminSignIn({
          orgId,
          code: input.code,
          codeVerifier,
          nonce,
          redirectUri: copilotRedirectUri(),
        }),
      );
      tenantId = signedIn.tenantId.toLowerCase();
      email = signedIn.email;
      consentUrl = await buildAdminConsentUrl({
        orgId,
        tenantId,
        state,
        redirectUri: copilotRedirectUri(),
      });
    } catch (error) {
      const refusal =
        error instanceof MicrosoftAuthError &&
        SIGN_IN_REFUSALS.find((refused) => refused === error.code);
      throw refusal ? new CopilotUsageError(refusal) : microsoftFailure(error, "completeSignIn");
    }

    await sequelize.transaction(async (transaction) => {
      const current = await lockConnection(orgId, transaction);
      if (!(await attemptExists(orgId, attempt.id, transaction))) {
        throw new CopilotUsageError("invalid_state");
      }
      await assertTenantAllowed(orgId, current, tenantId, transaction);
      await write(
        `INSERT INTO copilot_usage_connect_attempts
           (organization_id, user_id, step, state_hash, tenant_id, tenant_admin_email, expires_at)
         VALUES (:orgId, :userId, 'consent', :stateHash, :tenantId, :email,
                 now() + make_interval(mins => :minutes));`,
        {
          orgId,
          userId,
          stateHash: hashState(state),
          tenantId,
          email,
          minutes: CONNECT_ATTEMPT_MINUTES,
        },
        transaction,
      );
    });
    return { consentUrl };
  });
}

/**
 * Stores the consented tenant on the connection. The unique constraint on tenant_id, not a
 * lookup, finds a tenant another organization holds, because row-level security hides that
 * row. Any refusal rolls back, so the previous connection is kept.
 */
async function claimTenant(
  orgId: number,
  attempt: AttemptRow & { tenant_id: string },
): Promise<ConnectionRow> {
  try {
    return await sequelize.transaction(async (transaction) => {
      const current = await lockConnection(orgId, transaction);
      if (!current || !(await attemptExists(orgId, attempt.id, transaction))) {
        throw new CopilotUsageError("invalid_state");
      }
      await assertTenantAllowed(orgId, current, attempt.tenant_id, transaction);
      // Consent for the tenant already held changes nothing until the test call answers.
      const sameTenant = current.tenant_id === attempt.tenant_id;
      const [row] = await write<ConnectionRow>(
        `UPDATE copilot_usage_connections
            SET tenant_id = :tenantId, tenant_admin_email = :email, status = :status,
                status_reason = :reason, connected_at = :connectedAt, updated_at = now()
          WHERE organization_id = :orgId
          RETURNING ${CONNECTION_COLUMNS};`,
        {
          orgId,
          tenantId: attempt.tenant_id,
          email: attempt.tenant_admin_email,
          status: sameTenant ? current.status : "pending",
          reason: sameTenant ? current.status_reason : null,
          connectedAt: sameTenant ? current.connected_at : null,
        },
        transaction,
      );
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CopilotUsageError("tenant_in_use");
    throw error;
  }
}

/**
 * Makes the test call and stores its result if the connection still holds the tenant that
 * was checked. An outage or a fault on our side throws and changes nothing. Returns the
 * connection as it is now.
 */
async function testConnection(orgId: number, tenantId: string): Promise<ConnectionView> {
  let allowed = true;
  try {
    await withinMicrosoftLimit((signal) => createGraphClient(orgId, tenantId).checkAccess(signal));
  } catch (error) {
    const code =
      error instanceof GraphError || error instanceof MicrosoftAuthError ? error.code : null;
    // Not "unauthorized": here it means Microsoft refused the app's own
    // credentials (an expired or wrong certificate), which says nothing about consent.
    if (code !== "forbidden" && code !== "consent_missing") {
      throw microsoftFailure(error, "testConnection");
    }
    allowed = false;
  }
  const result = allowed
    ? `status = 'active', status_reason = NULL, connected_at = COALESCE(connected_at, now())`
    : `status = CASE WHEN status IN ('active', 'needs_attention')
                     THEN 'needs_attention' ELSE 'pending' END,
       status_reason = CASE WHEN status IN ('active', 'needs_attention')
                            THEN 'consent_withdrawn' ELSE 'consent_not_ready' END`;
  const [row] = await write<ConnectionRow>(
    `UPDATE copilot_usage_connections SET ${result}, updated_at = now()
      WHERE organization_id = :orgId AND tenant_id = :tenantId
      RETURNING ${CONNECTION_COLUMNS};`,
    { orgId, tenantId },
  );
  return toView(row ?? (await loadConnection(orgId)));
}

/**
 * Notes that a sync could not use the connection. Changes the row only while it holds the
 * tenant that was asked about: another one may have been connected meanwhile.
 */
export function markNeedsAttention(
  orgId: number,
  tenantId: string,
  reason: string,
  transaction?: Transaction,
): Promise<void> {
  return inOrganizationQueryScope(orgId, async () => {
    await write(
      `UPDATE copilot_usage_connections
          SET status = 'needs_attention', status_reason = :reason, updated_at = now()
        WHERE organization_id = :orgId AND tenant_id = :tenantId;`,
      { orgId, tenantId, reason },
      transaction,
    );
  });
}

/**
 * Handles the return from Microsoft's consent page. `error` only says that consent was not
 * given; its text comes from the browser and is never stored, logged or returned.
 */
export function completeConsent(
  orgId: number,
  userId: number,
  input: { state: string; error?: string },
): Promise<ConnectionView> {
  return inOrganizationQueryScope(orgId, async () => {
    const attempt = await consumeAttempt(orgId, userId, "consent", input.state);
    if (input.error) {
      // A connection that has worked keeps its tenant and teams, even when it needs attention.
      await write(
        `UPDATE copilot_usage_connections
            SET status = 'not_connected', status_reason = 'consent_declined', tenant_id = NULL,
                tenant_admin_email = NULL, connected_at = NULL, updated_at = now()
          WHERE organization_id = :orgId AND status IN ('not_connected', 'pending');`,
        { orgId },
      );
      return toView(await loadConnection(orgId));
    }
    const { tenant_id: tenantId } = attempt;
    if (!tenantId) throw new CopilotUsageError("invalid_state");
    const connection = await claimTenant(orgId, { ...attempt, tenant_id: tenantId });
    await audit(
      orgId,
      userId,
      "Create",
      connection.id,
      `Connected Copilot usage to Microsoft 365 tenant ${tenantId}`,
    );
    return testConnection(orgId, tenantId);
  });
}

/** "Check again": repeats the test call without a new sign-in. */
export function checkConnection(orgId: number): Promise<ConnectionView> {
  return inOrganizationQueryScope(orgId, async () => {
    const tenantId = (await loadConnection(orgId))?.tenant_id;
    if (!tenantId) throw new CopilotUsageError("not_connected");
    return testConnection(orgId, tenantId);
  });
}

/**
 * Forgets the tenant, its teams, its people with their occurrences and progress, the hashes of
 * former people and of handled prompts and any sign-in under way, under the sync engine's claim so a running sync cannot
 * write data back. Settings, the notice, findings and statistics stay. Since the
 * last two would count a prompt twice, people new after the next connection have no earlier
 * prompts from before it (readEarlierFloor in people.service).
 */
export function disconnect(orgId: number, userId: number): Promise<void> {
  return inOrganizationQueryScope(orgId, async () => {
    let removed: { connectionId: number | null; tenantId: string | null } | null;
    try {
      removed = await withClaim(COPILOT_USAGE_KEY, orgId, "disconnect", userId, async (ctx) => ({
        value: await sequelize.transaction(async (transaction) => {
          await ctx.assertOwned(transaction);
          const current = await lockConnection(orgId, transaction);
          const teams = await write<{ id: number }>(
            `DELETE FROM copilot_usage_teams WHERE organization_id = :orgId RETURNING id;`,
            { orgId },
            transaction,
          );
          // Their occurrences go with them.
          await write(
            `DELETE FROM copilot_usage_people WHERE organization_id = :orgId;`,
            { orgId },
            transaction,
          );
          await write(
            `DELETE FROM copilot_usage_former_people WHERE organization_id = :orgId;`,
            { orgId },
            transaction,
          );
          await write(
            `DELETE FROM copilot_usage_processed WHERE organization_id = :orgId;`,
            { orgId },
            transaction,
          );
          await write(
            `DELETE FROM copilot_usage_connect_attempts WHERE organization_id = :orgId;`,
            { orgId },
            transaction,
          );
          await write(
            `UPDATE copilot_usage_connections
                SET status = 'not_connected', status_reason = NULL, tenant_id = NULL,
                    tenant_admin_email = NULL, connected_at = NULL, updated_at = now()
              WHERE organization_id = :orgId;`,
            { orgId },
            transaction,
          );
          const tenantId = current?.tenant_id ?? null;
          if (!tenantId && teams.length === 0) {
            // Nothing was connected: leave no history row.
            await ctx.release(transaction);
            return null;
          }
          await ctx.finalize({ counts: { teams: teams.length } }, transaction);
          return { connectionId: current?.id ?? null, tenantId };
        }),
      }));
    } catch (error) {
      if (error instanceof SyncInProgressError) throw new CopilotUsageError("sync_in_progress");
      throw error;
    }
    if (!removed) return;
    const { connectionId, tenantId } = removed;
    if (tenantId) evictAppToken(tenantId);
    await audit(
      orgId,
      userId,
      "Delete",
      connectionId,
      tenantId
        ? `Disconnected Copilot usage from Microsoft 365 tenant ${tenantId}`
        : "Disconnected Copilot usage from Microsoft 365",
    );
  });
}
