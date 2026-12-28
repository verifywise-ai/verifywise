import { NextFunction, Request, Response } from "express";
import { logStructured } from "../../utils/logger/fileLogger";
import { logSuccess } from "../../utils/logger/logHelper";
import { appendRetentionChangeToLedger } from "../../utils/retentionAudit.utils";
import { STATUS_CODE } from "../../utils/statusCode.utils";
import type { ProjectViewer } from "../../utils/projectVisibility.utils";
import { getAccess, mayOpenResults } from "./access.service";
import {
  createApproval,
  deleteApproval,
  updateApproval,
  type ApprovalValues,
} from "./approvals.service";
import {
  checkConnection,
  completeConsent,
  completeSignIn,
  confirmNotice,
  disconnect,
  getConnection,
  startSignIn,
} from "./connection.service";
import { isPromptPreviewEnabled } from "./copilotUsage.availability";
import {
  APP_REGISTRATION_ERRORS,
  COPILOT_USAGE_ERRORS,
  CopilotCredentialsError,
  CopilotUsageError,
} from "./copilotUsage.errors";
import {
  getAppRegistration,
  removeAppRegistration,
  saveAppRegistration,
  type AppRegistrationView,
} from "./credentials.service";
import { dismissFinding } from "./findings.service";
import { getFindingDetails, listFindings } from "./findingsList.service";
import { previewPrompts } from "./prompts.service";
import {
  addStarterPurposes,
  createPurpose,
  deletePurpose,
  getPurposesOverview,
  updatePurpose,
  type Purpose,
} from "./purposes.service";
import { getOverview, saveSettings, type CopilotUsageSettings } from "./settings.service";
import { STARTER_PURPOSES } from "./starterPurposes";
import { getCoverage } from "./stats.service";
import { checkTeam, saveTeams, type Team } from "./teams.service";

const fileName = "copilotUsage.ctrl.ts";

const orgId = (req: Request): number => req.organizationId as number;
const userId = (req: Request): number => req.userId as number;
const viewer = (req: Request): ProjectViewer => ({
  userId: userId(req),
  role: req.role as string,
});

/** The id in the path, or 0, which no row has. */
function pathId(req: Request): number {
  const id = String(req.params.id);
  return /^\d{1,10}$/.test(id) ? Number(id) : 0;
}

/** A string from the body, or "" for anything else, which every service refuses with a 400. */
function text(req: Request, name: string): string {
  const value = req.body?.[name];
  return typeof value === "string" ? value : "";
}

/**
 * - CopilotUsageError → its status, with `{ message, code }`: the translated message and the
 *   stable code the screen reacts to. As everywhere, STATUS_CODE puts it in `data` for a
 *   4xx and in `error` for a 502
 * - CopilotCredentialsError (the app registration) → 400, or 409 for disconnect_first, the same way
 * - anything else → 500 with a generic message. Only the error's name and SQLSTATE are
 *   logged: a database error quotes its statement.
 */
function sendError(req: Request, res: Response, err: unknown, functionName: string) {
  if (err instanceof CopilotUsageError) {
    const message = req.t!(COPILOT_USAGE_ERRORS[err.code][1]);
    return res.status(err.status).json(STATUS_CODE[err.status]({ message, code: err.code }));
  }
  if (err instanceof CopilotCredentialsError) {
    const message = req.t!(APP_REGISTRATION_ERRORS[err.code][1]);
    return res.status(err.status).json(STATUS_CODE[err.status]({ message, code: err.code }));
  }
  const { name, original } = (err ?? {}) as { name?: string; original?: { code?: string } };
  const cause = [name ?? "unknown error", original?.code].filter(Boolean).join(" ");
  logStructured("error", `Copilot usage request failed: ${cause}`, functionName, fileName);
  return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
}

/** Answers 200 with what `work` returns. */
const handle =
  (functionName: string, work: (req: Request) => Promise<unknown>) =>
  async (req: Request, res: Response): Promise<any> => {
    try {
      return res.status(200).json(STATUS_CODE[200](await work(req)));
    } catch (err) {
      return sendError(req, res, err, functionName);
    }
  };

// ---- Access, coverage and findings ---------------------------------------

/** Open to every member: the answer is four booleans about the caller. */
export const getCopilotUsageAccess = handle("getCopilotUsageAccess", (req) => getAccess(req));

/** Lets through whoever GET /access tells that they may open the results. */
export const requireCopilotResults = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  try {
    if (!(await mayOpenResults(req))) throw new CopilotUsageError("results_not_allowed");
  } catch (err) {
    return sendError(req, res, err, "requireCopilotResults");
  }
  return next();
};

export const getCopilotUsageCoverage = handle("getCopilotUsageCoverage", (req) =>
  getCoverage(orgId(req)),
);

export const getCopilotUsageFindings = handle("getCopilotUsageFindings", (req) =>
  listFindings(orgId(req)),
);

/** The answer can name employees, so no cache may keep it. */
export const getCopilotUsageFinding = async (req: Request, res: Response): Promise<any> => {
  res.setHeader("Cache-Control", "no-store");
  return answerFinding(req, res);
};

const answerFinding = handle("getCopilotUsageFinding", (req) =>
  getFindingDetails(orgId(req), pathId(req)),
);

// ---- Settings ------------------------------------------------------------

/** "label from x to y, ..." for the values that changed; "" when none did. */
function describeDifferences<T extends Record<string, unknown>>(before: T, after: T): string {
  return Object.keys(after)
    .filter((label) => before[label] !== after[label])
    .map((label) => `${label} from ${before[label]} to ${after[label]}`)
    .join(", ");
}

/** "daily limit from 5000 to 700, ..." for the settings that changed; "" when none did. */
function describeChanges(before: CopilotUsageSettings, after: CopilotUsageSettings): string {
  const values = (settings: CopilotUsageSettings) => ({
    "AI app": settings.ai_app?.id ?? "none",
    "LLM key": settings.llm_key?.id ?? "none",
    "daily limit": settings.daily_limit,
    "retention days": settings.retention_days,
    "show employee names": settings.show_employee_names,
    "days of earlier prompts": settings.earlier_days,
    "notify owners": settings.notify_owner,
    // By id, as the order of this list means nothing. Ids only, no names.
    "notified users":
      settings.notify_user_ids === null
        ? "all Admins"
        : [...settings.notify_user_ids].sort((x, y) => x - y).join(" and ") || "none",
  });
  return describeDifferences(values(before), values(after));
}

const logChange = (
  req: Request,
  eventType: "Create" | "Update" | "Delete",
  functionName: string,
  description: string,
) =>
  logSuccess({
    eventType,
    description,
    functionName,
    fileName,
    userId: userId(req),
    organizationId: orgId(req),
  });

export const getCopilotUsageSettings = handle("getCopilotUsageSettings", async (req) => ({
  ...(await getOverview(orgId(req))),
  prompt_preview: isPromptPreviewEnabled(orgId(req)),
}));

export const updateCopilotUsageSettings = handle("updateCopilotUsageSettings", async (req) => {
  const { before, after } = await saveSettings(orgId(req), req.body);
  const changes = describeChanges(before, after);
  if (changes) {
    // Without the confirmation the service saves no 7 or 30 days.
    const confirmed = before.earlier_days !== after.earlier_days && after.earlier_days > 0;
    await logChange(
      req,
      "Update",
      "updateCopilotUsageSettings",
      `Updated Copilot usage settings: ${changes}` +
        (confirmed
          ? ". Confirmed that earlier prompts are sent to the LLM provider and that employees were told"
          : ""),
    );
  }
  // Here, so that the settings page and the Data retention tab both leave exactly one entry of
  // the type data_retention. logChange above writes a general one besides.
  if (before.retention_days !== after.retention_days) {
    await appendRetentionChangeToLedger({
      organizationId: orgId(req),
      userId: userId(req),
      description: `Copilot usage findings retention changed from ${before.retention_days} days to ${after.retention_days} days`,
      functionName: "updateCopilotUsageSettings",
      fileName,
    });
  }
  return after;
});

// ---- Closing findings ----------------------------------------------------

/** The log names no sensitive use and no team, as for the purposes. */
export const dismissCopilotUsageFinding = handle("dismissCopilotUsageFinding", async (req) => {
  const finding = await dismissFinding(orgId(req), pathId(req), req.body);
  await logChange(
    req,
    "Update",
    "dismissCopilotUsageFinding",
    `Closed Copilot usage finding ${finding.id} (${finding.outcome})`,
  );
  return finding;
});

// ---- Teams ---------------------------------------------------------------

/** In their order. Names are free text: quoted, so a line break cannot forge a log line. */
const describeTeams = (teams: Team[]): string =>
  teams.map((team) => `${JSON.stringify(team.name)} (${team.group_id})`).join(", ") || "none";

export const updateCopilotUsageTeams = handle("updateCopilotUsageTeams", async (req) => {
  const { before, after } = await saveTeams(orgId(req), req.body);
  const [from, to] = [describeTeams(before), describeTeams(after)];
  if (from !== to) {
    await logChange(
      req,
      "Update",
      "updateCopilotUsageTeams",
      `Updated Copilot usage teams: from ${from} to ${to}`,
    );
  }
  return after;
});

export const checkCopilotUsageTeam = handle("checkCopilotUsageTeam", (req) =>
  checkTeam(orgId(req), text(req, "group_id")),
);

// ---- Purposes ------------------------------------------------------------
// The log calls them sensitive uses, as the page does. Names, descriptions and examples are
// the organization's own text: the log has none of them.

const describePurpose = (purpose: Purpose): string =>
  `Copilot usage sensitive use ${purpose.id} (rule: ${purpose.rule}, enabled: ${purpose.enabled})`;

/** "name, rule from needs_approval to prohibited" for the fields that changed; "" for none. */
function describePurposeChanges(before: Purpose, after: Purpose): string {
  const changed = [
    before.name !== after.name && "name",
    before.description !== after.description && "description",
    JSON.stringify(before.examples) !== JSON.stringify(after.examples) && "examples",
    before.owner?.id !== after.owner?.id && "owner",
    before.policy?.id !== after.policy?.id && "policy",
    before.rule !== after.rule && `rule from ${before.rule} to ${after.rule}`,
    before.enabled !== after.enabled && `enabled from ${before.enabled} to ${after.enabled}`,
  ];
  return changed.filter(Boolean).join(", ");
}

/** By index, so that the i18n check can follow every text to its translation. */
const starterTexts = (req: Request) =>
  STARTER_PURPOSES.map((starter, i) => ({
    key: starter.key,
    name: req.t!(STARTER_PURPOSES[i].name),
    description: req.t!(STARTER_PURPOSES[i].description),
    examples: starter.examples.map((_, j) => req.t!(STARTER_PURPOSES[i].examples[j])),
  }));

export const getCopilotUsagePurposes = handle("getCopilotUsagePurposes", (req) =>
  getPurposesOverview(orgId(req), viewer(req)),
);

export const createCopilotUsagePurpose = handle("createCopilotUsagePurpose", async (req) => {
  const purpose = await createPurpose(orgId(req), req.body);
  await logChange(req, "Create", "createCopilotUsagePurpose", `Added ${describePurpose(purpose)}`);
  return purpose;
});

export const addCopilotUsageStarterPurposes = handle(
  "addCopilotUsageStarterPurposes",
  async (req) => {
    const added = await addStarterPurposes(orgId(req), starterTexts(req));
    for (const purpose of added) {
      await logChange(
        req,
        "Create",
        "addCopilotUsageStarterPurposes",
        `Added ${describePurpose(purpose)}`,
      );
    }
    return added;
  },
);

export const updateCopilotUsagePurpose = handle("updateCopilotUsagePurpose", async (req) => {
  const { before, after } = await updatePurpose(orgId(req), pathId(req), req.body);
  const changes = describePurposeChanges(before, after);
  if (changes) {
    await logChange(
      req,
      "Update",
      "updateCopilotUsagePurpose",
      `Updated Copilot usage sensitive use ${after.id}: ${changes}`,
    );
  }
  return after;
});

export const deleteCopilotUsagePurpose = handle("deleteCopilotUsagePurpose", async (req) => {
  const purpose = await deletePurpose(orgId(req), pathId(req));
  await logChange(
    req,
    "Delete",
    "deleteCopilotUsagePurpose",
    `Deleted ${describePurpose(purpose)}`,
  );
  return purpose;
});

// ---- Approvals -----------------------------------------------------------
// Ids and dates only: a use case's title may be hidden from whoever reads the log.

const describeApproval = (approval: ApprovalValues): string =>
  `Copilot usage approval ${approval.id} (sensitive use ${approval.purpose_id}, use case ` +
  `${approval.use_case.id}, groups: ${approval.group_ids?.join(", ") ?? "all"}, from ` +
  `${approval.starts_on} to ${approval.ends_on ?? "no end"})`;

/** "start from 2027-01-01 to 2027-02-01, ..." for the values that changed; "" for none. */
function describeApprovalChanges(before: ApprovalValues, after: ApprovalValues): string {
  const values = (approval: ApprovalValues) => ({
    "sensitive use": approval.purpose_id,
    "use case": approval.use_case.id,
    // Sorted, as the order of the groups means nothing.
    groups: approval.group_ids ? `(${[...approval.group_ids].sort().join(", ")})` : "all",
    start: approval.starts_on,
    end: approval.ends_on ?? "none",
  });
  return describeDifferences(values(before), values(after));
}

export const createCopilotUsageApproval = handle("createCopilotUsageApproval", async (req) => {
  const approval = await createApproval(orgId(req), viewer(req), req.body);
  await logChange(
    req,
    "Create",
    "createCopilotUsageApproval",
    `Added ${describeApproval(approval)}`,
  );
  return approval;
});

export const updateCopilotUsageApproval = handle("updateCopilotUsageApproval", async (req) => {
  const { before, after } = await updateApproval(orgId(req), viewer(req), pathId(req), req.body);
  const changes = describeApprovalChanges(before, after);
  if (changes) {
    await logChange(
      req,
      "Update",
      "updateCopilotUsageApproval",
      `Updated Copilot usage approval ${after.id}: ${changes}`,
    );
  }
  return after;
});

export const deleteCopilotUsageApproval = handle("deleteCopilotUsageApproval", async (req) => {
  const approval = await deleteApproval(orgId(req), pathId(req));
  await logChange(
    req,
    "Delete",
    "deleteCopilotUsageApproval",
    `Deleted ${describeApproval(approval)}`,
  );
  return { id: approval.id };
});

// ---- Prompt preview ------------------------------------------------------

/** The answer holds what employees typed: no cache may keep it, and nothing here logs it. */
export const previewCopilotUsagePrompts = async (req: Request, res: Response): Promise<any> => {
  res.setHeader("Cache-Control", "no-store");
  return answerPromptPreview(req, res);
};

const answerPromptPreview = handle("previewCopilotUsagePrompts", async (req) =>
  previewPrompts(orgId(req), userId(req), req.body, await mayOpenResults(req)),
);

// ---- Connection ----------------------------------------------------------
// The service writes these actions to the audit ledger itself. `code` and `state` are
// credentials: nothing here logs a request body.

export const confirmCopilotUsageNotice = handle("confirmCopilotUsageNotice", async (req) => {
  await confirmNotice(orgId(req), userId(req));
  return getConnection(orgId(req));
});

export const startCopilotUsageSignIn = handle("startCopilotUsageSignIn", (req) =>
  startSignIn(orgId(req), userId(req)),
);

export const completeCopilotUsageSignIn = handle("completeCopilotUsageSignIn", async (req) => {
  const { consentUrl } = await completeSignIn(orgId(req), userId(req), {
    code: text(req, "code"),
    state: text(req, "state"),
  });
  return { consent_url: consentUrl };
});

export const completeCopilotUsageConsent = handle("completeCopilotUsageConsent", (req) =>
  completeConsent(orgId(req), userId(req), {
    state: text(req, "state"),
    // Only that there was an error: its text comes from the browser.
    ...(req.body?.error ? { error: "declined" } : {}),
  }),
);

export const checkCopilotUsageConnection = handle("checkCopilotUsageConnection", (req) =>
  checkConnection(orgId(req)),
);

export const disconnectCopilotUsage = handle("disconnectCopilotUsage", async (req) => {
  await disconnect(orgId(req), userId(req));
  return getConnection(orgId(req));
});

// ---- App registration ----------------------------------------------------
// The body holds the private key: it goes to the service and nowhere else, and the answer is
// the view, field by field, so nothing the service returns besides can reach the browser.

const MAX_REGISTRATION_FIELD = 20000;
const REGISTRATION_FIELDS = ["clientId", "certificate", "privateKey"] as const;

/** The three fields, each a string of up to 20,000 characters; the service checks the rest. */
function registrationInput(req: Request): Record<(typeof REGISTRATION_FIELDS)[number], string> {
  const body = req.body;
  const valid =
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    REGISTRATION_FIELDS.every(
      (name) => typeof body[name] === "string" && body[name].length <= MAX_REGISTRATION_FIELD,
    );
  if (!valid) throw new CopilotUsageError("invalid_app_registration");
  return { clientId: body.clientId, certificate: body.certificate, privateKey: body.privateKey };
}

const registrationView = (view: AppRegistrationView): AppRegistrationView => ({
  source: view.source,
  clientId: view.clientId,
  certificateThumbprint: view.certificateThumbprint,
  certificateExpiresAt: view.certificateExpiresAt,
  redirectUri: view.redirectUri,
  canEdit: view.canEdit,
});

export const getCopilotUsageAppRegistration = handle(
  "getCopilotUsageAppRegistration",
  async (req) => registrationView(await getAppRegistration(orgId(req))),
);

export const saveCopilotUsageAppRegistration = handle(
  "saveCopilotUsageAppRegistration",
  async (req) => {
    const view = registrationView(await saveAppRegistration(orgId(req), registrationInput(req)));
    await logChange(
      req,
      "Update",
      "saveCopilotUsageAppRegistration",
      `Saved the Microsoft app registration of Copilot usage: client ID ${view.clientId}, thumbprint ${view.certificateThumbprint}`,
    );
    return view;
  },
);

export const removeCopilotUsageAppRegistration = handle(
  "removeCopilotUsageAppRegistration",
  async (req) => {
    const view = registrationView(await removeAppRegistration(orgId(req)));
    await logChange(
      req,
      "Delete",
      "removeCopilotUsageAppRegistration",
      "Removed the Microsoft app registration of Copilot usage",
    );
    return view;
  },
);
