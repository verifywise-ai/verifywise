import { apiServices } from "../../infrastructure/api/networkServices";
import { getApiErrorReason } from "../utils/apiErrorReason";

/**
 * The Copilot usage extension's routes (Servers/routes/v1/copilotUsage.route.ts). Every one
 * needs the extension enabled for the organization, and organization.admin for the purposes,
 * the approvals, the coverage and the findings, or extension.admin for the rest; only the access needs nothing
 * more. The screens show failures themselves, so none raises the global error toast.
 */

const BASE = "/v1/copilot-usage";
const QUIET = { suppressGlobalErrorToast: true };

export interface CopilotUsageConnection {
  status: "not_connected" | "pending" | "active" | "needs_attention";
  status_reason: string | null;
  tenant_id: string | null;
  tenant_admin_email: string | null;
  connected_at: string | null;
  notice_confirmed_at: string | null;
}

export interface CopilotUsageTeamInput {
  group_id: string;
  name: string;
}

export interface CopilotUsageTeam extends CopilotUsageTeamInput {
  id: number;
  position: number;
}

export interface CopilotUsageSettings {
  ai_app: { id: number; name: string } | null;
  llm_key: { id: number; provider: string; model: string } | null;
  daily_limit: number;
  retention_days: number;
  show_employee_names: boolean;
  /** Prompts from this many days before a person is covered are checked too. 0: none. */
  earlier_days: CopilotEarlierDays;
  /** The owner of a sensitive use is notified about its findings. */
  notify_owner: boolean;
  /** Who else is. Null: every Admin. Can hold somebody who is not an Admin any more. */
  notify_user_ids: number[] | null;
}

export type CopilotEarlierDays = 0 | 7 | 30;

/** Only the fields sent are changed; null clears the app or the key. */
export interface CopilotUsageSettingsInput {
  ai_app_id?: number | null;
  llm_key_id?: number | null;
  daily_limit?: number;
  retention_days?: number;
  show_employee_names?: boolean;
  earlier_days?: CopilotEarlierDays;
  notify_owner?: boolean;
  notify_user_ids?: number[] | null;
  /** The server refuses 7 and 30 days without it. */
  confirm_earlier_prompts?: true;
}

/** Somebody who may open the results, and so can be notified. */
export interface CopilotUsageAdmin {
  id: number;
  name: string;
  surname: string;
  email: string;
}

export interface CopilotUsageOverview {
  connection: CopilotUsageConnection;
  teams: CopilotUsageTeam[];
  settings: CopilotUsageSettings;
  admins: CopilotUsageAdmin[];
  /** This deployment lets an Admin read recent prompts live (for test tenants). */
  prompt_preview: boolean;
}

/** `unknown`: too long ago to tell whether it was checked. */
export type CopilotUsagePromptStatus =
  "finding" | "possible" | "checked" | "not_checked" | "unknown";

export interface CopilotUsagePrompt {
  id: string;
  created_at: string;
  app_class: string;
  text: string;
  /** Null when employee names are off or Microsoft gave none. */
  employee: { name: string | null; email: string | null } | null;
  /** Null for a small team while employee names are off. */
  team: string | null;
  /** `purpose` is set for finding and possible. Missing for who may not open the results. */
  result?: { status: CopilotUsagePromptStatus; purpose: string | null };
}

export type CopilotUsagePeriod = "24h" | "7d" | "30d" | "all";

export interface CopilotUsagePromptPreview {
  /** The newest of the `total` prompts found. */
  prompts: CopilotUsagePrompt[];
  total: number;
  period: CopilotUsagePeriod;
  /** When it was read, as an ISO time. */
  to: string;
  /** Beyond the number of people one read takes. */
  people_left_out: number;
  /** Null when fewer than 5 people were read while employee names are off. */
  people_not_readable: number | null;
}

export type CopilotUsagePurposeRule = "prohibited" | "needs_approval";

export interface CopilotUsagePurposeOwner {
  id: number;
  name: string;
  surname: string;
}

export interface CopilotUsagePurpose {
  id: number;
  name: string;
  description: string;
  examples: string[];
  rule: CopilotUsagePurposeRule;
  enabled: boolean;
  owner: CopilotUsagePurposeOwner | null;
  /** Also true for an owner who is no longer an Admin. */
  owner_needed: boolean;
  policy: { id: number; title: string } | null;
}

export interface CopilotUsagePurposeInput {
  name: string;
  description: string;
  examples: string[];
  rule: CopilotUsagePurposeRule;
  owner_id: number | null;
  policy_id: number | null;
  enabled: boolean;
}

export type CopilotUsageApprovalState =
  | "active"
  | "upcoming"
  | "ended"
  | "not_linked"
  | "use_case_pending"
  | "use_case_rejected"
  | "no_effect";

export interface CopilotUsageApproval {
  id: number;
  purpose_id: number;
  /** `title` is null when the viewer may not see the use case. */
  use_case: { id: number; uc_id: string | null; title: string | null };
  /** Null means all teams. A team that was removed keeps its id here. */
  group_ids: string[] | null;
  /** Calendar days in UTC, as YYYY-MM-DD. */
  starts_on: string;
  ends_on: string | null;
  state: CopilotUsageApprovalState;
}

export interface CopilotUsageApprovalInput {
  purpose_id: number;
  project_id: number;
  group_ids: string[] | null;
  starts_on: string;
  ends_on: string | null;
}

export interface CopilotUsagePurposes {
  purposes: CopilotUsagePurpose[];
  approvals: CopilotUsageApproval[];
  teams: CopilotUsageTeam[];
  ai_app: CopilotUsageSettings["ai_app"];
  /** The people who can be chosen as an owner. */
  owners: CopilotUsagePurposeOwner[];
}

/** What the caller may open: each field stands for the routes behind it. */
export interface CopilotUsageAccess {
  settings: boolean;
  purposes: boolean;
  results: boolean;
  prompt_preview: boolean;
}

export interface CopilotUsageCoverage {
  /** `waiting`: set up, but no check finished since Microsoft 365 was connected. */
  status: "not_set_up" | "waiting" | "ready";
  last_finished_at: string | null;
  /** Why the last finished check ended early. A server before this field sends none. */
  last_run_code?: string | null;
  /**
   * A check failed after the last finished one, or none finished yet and one failed. A server
   * before this field and the next sends neither.
   */
  last_check_failed?: boolean;
  /** Checks run on a schedule. */
  automatic_checks?: boolean;
  /** The length of the period of `prompts`, `by_day`, `apps` and `by_team`. */
  days: number;
  prompts: { read: number; checked: number; not_checked: number };
  /**
   * Prompts read by the checks of each UTC day (YYYY-MM-DD), oldest first, days without any
   * included. Not the day a prompt was sent. A server before this field and by_team sends neither.
   * Null: hidden, because it would show the use of fewer than 5 people while names are off.
   */
  by_day?: Array<{ day: string; prompts: number }> | null;
  /** Most prompts first; last, with an empty class, those of all other apps. */
  apps: Array<{ app_class: string; prompts: number }>;
  /**
   * Prompts read per team, most first, current teams without any included. Last, without a
   * name, those of teams no longer covered and of small teams while names are off. Null as in by_day.
   */
  by_team?: Array<{ name: string | null; prompts: number }> | null;
  /**
   * Each person by their latest check. Rounded numbers may not add up to `covered`. Null when there are no numbers or they are hidden.
   */
  people: {
    covered: number;
    read: number;
    no_activity: number;
    /** Microsoft did not give their prompts. */
    not_readable: number;
    /** The check of them was not finished, and is tried again. */
    failed: number;
    waiting: number;
  } | null;
  people_hidden: boolean;
  /** Names are off and the numbers are rounded to 5. A server before this field sends none. */
  people_rounded?: boolean;
  teams_not_found: string[];
  /** Always 0 while `waiting`, whatever there is from before. */
  open_findings: number;
  /** The setting. A server before this field and the next three sends none of them. */
  earlier_days?: CopilotEarlierDays;
  /** Part of these days was not read yet. */
  earlier_left?: boolean;
  /** Earlier prompts were read, with the setting on or before it was turned off. */
  earlier_read?: boolean;
  /** For somebody fewer days are checked: the extension was turned on or connected again. */
  earlier_cut?: boolean;
}

export interface CopilotUsageFinding {
  id: number;
  /** The sensitive use, as it was named when the last prompt joined. */
  use: string;
  rule: CopilotUsagePurposeRule;
  /** Null for a team that must not be named while employee names are off. */
  team: string | null;
  status: "open" | "closed";
  /** Why it was closed: purpose_deleted, or dismissed_ and a CopilotUsageDismissReason. */
  outcome: string | null;
  /** Null: fewer than 5, when people is null. */
  prompts: number | null;
  /** Null: fewer than 5, while employee names are off. */
  people: number | null;
  /** Only the day counts, here and in last_seen_at, when people is null. */
  first_seen_at: string;
  last_seen_at: string;
  closed_at: string | null;
  owner: CopilotUsagePurposeOwner | null;
  policy: { id: number; title: string } | null;
  /** Changes when a prompt joins. A dismissal sends it back. */
  version: string;
}

export type CopilotUsageDismissReason = "wrong_use" | "fictional_data" | "acceptable_use" | "other";

export interface CopilotUsageFindings {
  /** Open ones first, then by the latest prompt. */
  findings: CopilotUsageFinding[];
  /** Can be more than the list holds. */
  total: number;
}

export interface CopilotUsageFindingDetails {
  id: number;
  /**
   * Flagged prompts not deleted yet. The numbers below count only these. Null, as the apps, for
   * fewer than 5 people while employee names are off.
   */
  stored_prompts: number | null;
  apps: Array<{ app_class: string; prompts: number }> | null;
  /** Null while employee names are off. */
  people: Array<{
    name: string | null;
    email: string | null;
    prompts: number;
    first_seen_at: string;
    last_seen_at: string;
  }> | null;
}

const payload = <T>(response: { data: unknown }): T => (response.data as { data: T }).data;

async function post<T>(path: string, body: unknown = {}, config = {}): Promise<T> {
  return payload(await apiServices.post(`${BASE}${path}`, body, { ...QUIET, ...config }));
}

async function put<T>(path: string, body: unknown): Promise<T> {
  return payload(await apiServices.put(`${BASE}${path}`, body, QUIET));
}

export async function getCopilotUsageAccess(): Promise<CopilotUsageAccess> {
  return payload(await apiServices.get(`${BASE}/access`, QUIET));
}

export async function getCopilotUsageCoverage(): Promise<CopilotUsageCoverage> {
  return payload(await apiServices.get(`${BASE}/coverage`, QUIET));
}

export async function getCopilotUsageFindings(): Promise<CopilotUsageFindings> {
  return payload(await apiServices.get(`${BASE}/findings`, QUIET));
}

export async function getCopilotUsageFinding(id: number): Promise<CopilotUsageFindingDetails> {
  return payload(await apiServices.get(`${BASE}/findings/${id}`, QUIET));
}

/** Refused when prompts joined the finding after this version of it was read. */
export const dismissCopilotUsageFinding = (
  { id, version }: Pick<CopilotUsageFinding, "id" | "version">,
  reason: CopilotUsageDismissReason,
) => post<{ id: number; outcome: string }>(`/findings/${id}/dismiss`, { reason, version });

export async function getCopilotUsage(): Promise<CopilotUsageOverview> {
  return payload(await apiServices.get(`${BASE}/settings`, QUIET));
}

export const saveCopilotUsageSettings = (input: CopilotUsageSettingsInput) =>
  put<CopilotUsageSettings>("/settings", input);

export const saveCopilotUsageTeams = (teams: CopilotUsageTeamInput[]) =>
  put<CopilotUsageTeam[]>("/teams", teams);

export const checkCopilotUsageTeam = (groupId: string) =>
  post<{ members: number }>("/teams/check", { group_id: groupId });

/** Read from Microsoft for this one answer. Keep it out of caches and browser storage. */
export const previewCopilotUsagePrompts = (period: CopilotUsagePeriod) =>
  post<CopilotUsagePromptPreview>("/prompts/preview", { period });

export const confirmCopilotUsageNotice = () => post<CopilotUsageConnection>("/connection/notice");

export const startCopilotUsageSignIn = () => post<{ url: string }>("/connection/sign-in");

/** `code` and `state` are one-time secrets: the request body is kept out of the console. */
export const completeCopilotUsageSignIn = (input: { code: string; state: string }) =>
  post<{ consent_url: string }>("/connection/sign-in/complete", input, { omitBodyFromLog: true });

/** `error` says that Microsoft did not grant the consent. */
export const completeCopilotUsageConsent = (input: { state: string; error?: string }) =>
  post<CopilotUsageConnection>("/connection/consent/complete", input, { omitBodyFromLog: true });

export const checkCopilotUsageConnection = () => post<CopilotUsageConnection>("/connection/check");

/** Which Microsoft app Copilot usage signs in with (camelCase, as the server sends it). */
export interface CopilotUsageAppRegistration {
  /** `organization`: saved by this organization. `deployment`: the server's own. */
  source: "organization" | "deployment" | "none";
  clientId: string | null;
  certificateThumbprint: string | null;
  certificateExpiresAt: string | null;
  /** The address the app registration must list as a redirect URI. */
  redirectUri: string;
  canEdit: boolean;
}

export interface CopilotUsageAppRegistrationInput {
  clientId: string;
  certificate: string;
  privateKey: string;
}

export async function getCopilotUsageAppRegistration(): Promise<CopilotUsageAppRegistration> {
  return payload(await apiServices.get(`${BASE}/app-registration`, QUIET));
}

/** Refused (409 disconnect_first) while Microsoft 365 is connected. */
export const saveCopilotUsageAppRegistration = (input: CopilotUsageAppRegistrationInput) =>
  put<CopilotUsageAppRegistration>("/app-registration", input);

export async function removeCopilotUsageAppRegistration(): Promise<CopilotUsageAppRegistration> {
  // apiServices.delete has already unwrapped the envelope.
  return (await apiServices.delete<CopilotUsageAppRegistration>(`${BASE}/app-registration`, QUIET))
    .data;
}

export async function disconnectCopilotUsage(): Promise<CopilotUsageConnection> {
  // apiServices.delete has already unwrapped the envelope.
  return (await apiServices.delete<CopilotUsageConnection>(`${BASE}/connection`, QUIET)).data;
}

export async function getCopilotUsagePurposes(): Promise<CopilotUsagePurposes> {
  return payload(await apiServices.get(`${BASE}/purposes`, QUIET));
}

export const createCopilotUsagePurpose = (input: CopilotUsagePurposeInput) =>
  post<CopilotUsagePurpose>("/purposes", input);

/** Answers the purposes that were added; none when all had been added before. */
export const addCopilotUsageStarterPurposes = () =>
  post<CopilotUsagePurpose[]>("/purposes/starter");

/** Only the fields sent are changed, here and in updateCopilotUsageApproval. */
export const updateCopilotUsagePurpose = (id: number, input: Partial<CopilotUsagePurposeInput>) =>
  put<CopilotUsagePurpose>(`/purposes/${id}`, input);

/** Its approvals are deleted too. */
export async function deleteCopilotUsagePurpose(id: number): Promise<void> {
  await apiServices.delete(`${BASE}/purposes/${id}`, QUIET);
}

export const createCopilotUsageApproval = (input: CopilotUsageApprovalInput) =>
  post<CopilotUsageApproval>("/approvals", input);

export const updateCopilotUsageApproval = (id: number, input: Partial<CopilotUsageApprovalInput>) =>
  put<CopilotUsageApproval>(`/approvals/${id}`, input);

export async function deleteCopilotUsageApproval(id: number): Promise<void> {
  await apiServices.delete(`${BASE}/approvals/${id}`, QUIET);
}

/**
 * The server's translated reason for a refusal, or null. This API answers `{ message, code }`,
 * in `data` for a 4xx and in `error` for a 502; the shared middleware answers plain text,
 * which is used for a 4xx only.
 */
export function copilotUsageErrorMessage(error: unknown): string | null {
  const { response, status } = (error ?? {}) as {
    response?: { data?: unknown; error?: unknown };
    status?: number;
  };
  for (const reason of [response?.data, response?.error]) {
    const { message, code } = (reason ?? {}) as { message?: unknown; code?: unknown };
    if (typeof code === "string" && typeof message === "string" && message) return message;
  }
  return status !== undefined && status < 500 ? getApiErrorReason(error) : null;
}
