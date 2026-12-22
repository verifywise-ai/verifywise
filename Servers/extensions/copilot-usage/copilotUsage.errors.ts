export type CopilotUsageErrorStatus = 400 | 403 | 404 | 409 | 502;

/** Status and English message of each refusal; the controller translates the message. */
export const COPILOT_USAGE_ERRORS = {
  notice_required: [400, "Confirm the employee notice before connecting Microsoft 365"],
  invalid_state: [400, "This sign-in link has expired or was already used. Start again"],
  not_admin: [
    400,
    "Sign in with a Global Administrator or Privileged Role Administrator account of your Microsoft 365 organization",
  ],
  nonce_mismatch: [400, "The Microsoft sign-in does not match this request. Start again"],
  no_tenant: [400, "Sign in with a work account that belongs to a Microsoft 365 organization"],
  exchange_failed: [400, "Microsoft did not accept the sign-in. Start again"],
  invalid_teams: [400, "Send the teams as a list of group ids and names"],
  invalid_group_id: [400, "Enter the group's object id, a UUID from Microsoft Entra"],
  duplicate_group: [400, "Each group can be added only once"],
  too_many_teams: [400, "You can cover up to 20 teams"],
  invalid_team_name: [400, "Give each team a name of 1 to 120 characters"],
  invalid_settings: [400, "Send at least one Copilot usage setting, and no other fields"],
  invalid_ai_app: [400, "Choose an AI app of this organization"],
  invalid_llm_key: [400, "Choose an LLM key of this organization"],
  invalid_daily_limit: [400, "The daily limit must be a whole number from 100 to 50,000"],
  invalid_retention_days: [
    400,
    "The retention period must be a whole number of days from 30 to 365",
  ],
  invalid_show_employee_names: [400, "Turn employee names either on or off"],
  invalid_earlier_days: [
    400,
    "Choose whether earlier prompts are checked: none, the last 7 days or the last 30 days",
  ],
  earlier_prompts_not_confirmed: [
    400,
    "Confirm that earlier prompts are sent to the LLM provider and that employees were told",
  ],
  invalid_notify_owner: [400, "Choose whether the owner of a sensitive use is notified"],
  invalid_notify_users: [400, "Choose the people to notify from the Admins of this organization"],
  invalid_purpose: [
    400,
    "Give the sensitive use a name of up to 120 characters, a description of up to 1,000 and up to 5 examples of up to 500. It needs a description before you can turn it on",
  ],
  invalid_owner: [400, "The owner must be an Admin of this organization"],
  owner_required: [400, "Choose an owner before you turn this sensitive use on"],
  invalid_policy: [400, "Choose a policy of this organization"],
  too_many_purposes: [400, "You can have up to 30 sensitive uses"],
  purpose_not_found: [404, "This sensitive use does not exist"],
  finding_not_found: [404, "This finding does not exist"],
  finding_closed: [409, "This finding is already closed"],
  finding_changed: [
    409,
    "More prompts were added to this finding. Check it again before you dismiss it.",
  ],
  invalid_dismiss_reason: [400, "Choose a reason for dismissing the finding"],
  duplicate_purpose: [409, "Another sensitive use already has this name"],
  invalid_approval: [
    400,
    "Choose a sensitive use, at least one of your teams or all teams, a start date, and no end date before it",
  ],
  invalid_use_case: [400, "Choose a use case of this organization that you can open"],
  too_many_approvals: [400, "You can have up to 200 approvals"],
  approval_not_found: [404, "This approval does not exist"],
  not_a_member: [403, "User does not belong to this organization"],
  results_not_allowed: [403, "Only an Admin can open the Copilot usage results"],
  no_ai_app: [409, "Choose the Copilot app in the settings first"],
  use_case_not_approved: [
    409,
    "This use case cannot be linked to the Copilot app: it is waiting for approval, was rejected or is organizational",
  ],
  purpose_prohibited: [409, "This sensitive use is not allowed, so it cannot be approved"],
  tenant_in_use: [
    409,
    "This Microsoft 365 organization is already connected to another VerifyWise organization",
  ],
  disconnect_first: [
    409,
    "Disconnect the current Microsoft 365 organization before connecting a different one",
  ],
  group_not_found: [404, "Microsoft 365 has no group with this id"],
  prompt_preview_off: [404, "The prompt preview is not turned on for this deployment"],
  invalid_period: [
    400,
    "Choose the last 24 hours, the last 7 days, the last 30 days or all time, and send no other fields",
  ],
  audit_ledger_off: [409, "Turn on the audit ledger first: each view of prompts is recorded there"],
  permission_missing: [
    409,
    "Microsoft 365 does not give VerifyWise permission to read prompts. Connect again to restore it",
  ],
  no_teams: [409, "Add and save a team first"],
  not_connected: [409, "Microsoft 365 is not connected"],
  sync_in_progress: [409, "A sync is running. Try again when it has finished"],
  microsoft_unavailable: [502, "Microsoft is temporarily unavailable. Try again later"],
  period_too_long: [
    502,
    "Reading from Microsoft took too long. Try again later, or choose a shorter period",
  ],
  read_too_slow: [502, "Reading from Microsoft took too long. Try again later"],
  microsoft_error: [502, "Microsoft did not complete the request"],
  // MicrosoftAuthError("not_configured"): the organization has no registration and the
  // deployment none either (microsoftFailure in connection.service).
  app_registration_missing: [409, "Add a Microsoft app registration before you connect"],
  invalid_app_registration: [
    400,
    "Send the application (client) ID, the certificate and the private key as text of up to 20,000 characters each",
  ],
} as const satisfies Record<string, readonly [CopilotUsageErrorStatus, string]>;

export type CopilotUsageErrorCode = keyof typeof COPILOT_USAGE_ERRORS;

/** Refusal with a fixed code and message: never carries provider text or a cause. */
export class CopilotUsageError extends Error {
  readonly code: CopilotUsageErrorCode;
  readonly status: CopilotUsageErrorStatus;
  constructor(code: CopilotUsageErrorCode) {
    const [status, message] = COPILOT_USAGE_ERRORS[code];
    super(message);
    this.name = "CopilotUsageError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Refusals of the organization's own app registration (credentials.service), with the status
 * and English message each answers with. disconnect_first shares its code with the connection's
 * refusal above, so the screen reacts the same way, but says what to do here.
 */
export const APP_REGISTRATION_ERRORS = {
  invalid_client_id: [
    400,
    "Enter the application (client) ID of the app registration, for example 00000000-0000-0000-0000-000000000000.",
  ],
  invalid_certificate: [
    400,
    "The certificate could not be read. Paste the certificate in PEM format.",
  ],
  certificate_expired: [
    400,
    "The certificate has expired. Upload a certificate that is still valid.",
  ],
  invalid_private_key: [
    400,
    "The private key could not be read. Paste the unencrypted private key in PEM format.",
  ],
  key_mismatch: [400, "The private key does not belong to this certificate."],
  disconnect_first: [
    409,
    "Disconnect Microsoft 365 before you change the client ID or remove the app registration.",
  ],
} as const satisfies Record<string, readonly [400 | 409, string]>;

export type CopilotCredentialsErrorCode = keyof typeof APP_REGISTRATION_ERRORS;

/** Refusal of an app registration with a fixed code and message: never carries the submitted text. */
export class CopilotCredentialsError extends Error {
  readonly code: CopilotCredentialsErrorCode;
  /** 409 for disconnect_first, 400 for every invalid input. */
  readonly status: 400 | 409;
  constructor(code: CopilotCredentialsErrorCode) {
    const [status, message] = APP_REGISTRATION_ERRORS[code];
    super(message);
    this.name = "CopilotCredentialsError";
    this.code = code;
    this.status = status;
  }
}
