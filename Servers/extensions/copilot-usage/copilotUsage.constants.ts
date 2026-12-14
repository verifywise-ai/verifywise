export const COPILOT_USAGE_KEY = "copilot-usage";

/** Sync engine run kinds; "disconnect" keeps a sync from running while the data goes. */
export const COPILOT_USAGE_RUN_KINDS = ["manual", "scheduled", "disconnect"] as const;

/** How long a sign-in or consent state can be used. */
export const CONNECT_ATTEMPT_MINUTES = 10;

/** Microsoft Entra directory role template ids that may grant the app's permissions. */
export const GLOBAL_ADMINISTRATOR_ROLE_ID = "62e90394-69f5-4237-9190-012177145e10";
export const PRIVILEGED_ROLE_ADMINISTRATOR_ROLE_ID = "e8611ab8-c189-46e8-94e1-60213ab1f814";
export const ADMIN_ROLE_IDS: readonly string[] = [
  GLOBAL_ADMINISTRATOR_ROLE_ID,
  PRIVILEGED_ROLE_ADMINISTRATOR_ROLE_ID,
];

/** The tenant id Microsoft uses for personal accounts; never an organization. */
export const PERSONAL_ACCOUNT_TENANT_ID = "9188040d-6c67-4c5b-b112-36a304b66dad";

/** Application permissions the app needs, all three required. */
export const REQUIRED_GRAPH_ROLES: readonly string[] = [
  "AiEnterpriseInteraction.Read.All",
  "GroupMember.ReadBasic.All",
  "User.ReadBasic.All",
];

export const MICROSOFT_LOGIN_HOST = "login.microsoftonline.com";
export const GRAPH_HOST = "graph.microsoft.com";
export const GRAPH_BASE_URL = `https://${GRAPH_HOST}/v1.0`;
export const GRAPH_DEFAULT_SCOPE = `https://${GRAPH_HOST}/.default`;

/** Total requests per Graph call, the first included. */
export const GRAPH_MAX_ATTEMPTS = 5;
export const GRAPH_REQUEST_TIMEOUT_MS = 30_000;
export const GRAPH_BACKOFF_BASE_MS = 500;
export const GRAPH_MAX_WAIT_MS = 60_000;
/** Guard against a next-link loop. */
export const GRAPH_MAX_PAGES = 1000;
export const GRAPH_PAGE_SIZE = 999;

/**
 * Longest an Admin's request waits for Microsoft in all: every retry, wait and page of one
 * sign-in, consent, connection check or team check. Syncs bring their own signal.
 */
export const MICROSOFT_INTERACTIVE_LIMIT_MS = 30_000;

/** Limits of the live prompt preview: one answer to one click, not a sync. */
export const PROMPT_PREVIEW_MAX_PEOPLE = 50;
export const PROMPT_PREVIEW_MAX_PROMPTS = 200;
export const PROMPT_PREVIEW_CONCURRENCY = 5;
export const PROMPT_PAGE_SIZE = 100;

/** Periods the preview can read: their length, and their name in the audit ledger. */
export const PROMPT_PREVIEW_PERIODS = {
  "24h": { days: 1, name: "last 24 hours" },
  "7d": { days: 7, name: "last 7 days" },
  "30d": { days: 30, name: "last 30 days" },
  all: { days: null, name: "all time" },
} as const;
export type PromptPreviewPeriod = keyof typeof PROMPT_PREVIEW_PERIODS;
export const DEFAULT_PROMPT_PREVIEW_PERIOD: PromptPreviewPeriod = "7d";
/** Start of "all time": Copilot did not exist before it. */
export const FIRST_COPILOT_PROMPTS_AT = "2023-01-01T00:00:00.000Z";

/**
 * With employee names off, the prompt preview does not name a team with fewer people, and a
 * number of people from 1 to below this is not shown.
 */
export const SMALL_TEAM_SIZE = 5;

/** With employee names off, a number of people is given to the nearest multiple of this. */
export const PEOPLE_STEP = 5;

/** Prompts the model is asked about in one call, all of one conversation. */
export const RECOGNITION_GROUP_SIZE = 20;
/** Earlier prompts of the same conversation sent along, for understanding only. */
export const RECOGNITION_CONTEXT_SIZE = 5;
export const RECOGNITION_TIMEOUT_MS = 60_000;
/** What the model sees of a prompt longer than both together: its start and its end. */
export const PROMPT_HEAD_CHARS = 6000;
export const PROMPT_TAIL_CHARS = 2000;

/** The sync engine: how long one run may take, and how often it shows it is alive. */
export const SYNC_DEADLINE_MS = 30 * 60_000;
export const SYNC_HEARTBEAT_MS = 2 * 60_000;
/** People read in parallel. */
export const SYNC_PEOPLE_AT_ONCE = 3;
/** Prompts of one person handled in one step. */
export const SYNC_STEP_SIZE = 100;
/** A step that took this long asks about nothing further and is saved as far as it came. */
export const SYNC_STEP_MS = 5 * 60_000;
/**
 * This long before the deadline nothing new begins. The model is asked about one group at most
 * twice, so one that began just before leaves a minute to save.
 */
export const SYNC_CLOSING_MS = 2 * RECOGNITION_TIMEOUT_MS + 60_000;
/** A read starts this long before the watermark, so a prompt that arrived late is not missed. */
export const SYNC_OVERLAP_HOURS = 24;
/** A prompt older than this is counted as not checked, not read. Earlier prompts are exempt. */
export const SYNC_MAX_AGE_DAYS = 7;
/** Days before a person's coverage an organization can have checked too. 0: none. */
export const EARLIER_DAYS = [0, 7, 30] as const;
export type EarlierDays = (typeof EARLIER_DAYS)[number];
/** Earlier prompts are checked only until this part of the daily limit is used. */
export const EARLIER_LIMIT_SHARE = 0.5;
/**
 * Runs in a row in which the model failed for a person's earlier prompts, and none of theirs was
 * done, before those it failed for are counted as not checked.
 */
export const EARLIER_MAX_FAILED_RUNS = 5;
/** People in a row Microsoft refuses before the run gives up. */
export const SYNC_MAX_FAILURES_IN_A_ROW = 5;
/** Steps in which every model call failed before the run takes the model for down. */
export const SYNC_MAX_HELD_STEPS = 5;
/** Names asked for at the end of one run; the others wait for the next. */
export const SYNC_MAX_NAMES = 200;

/**
 * How long a handled prompt is remembered: a day longer than one is read, so that a cleanup
 * during a read cannot make a prompt look new.
 */
export const PROCESSED_DAYS = SYNC_MAX_AGE_DAYS + 1;
/**
 * How long the hash of a person the cleanup deleted is kept: the longest time that can be read
 * before somebody's coverage, and the hash period. By then none of that time is from before they
 * left, so nothing can be counted twice when they return as somebody new.
 */
export const FORMER_PEOPLE_DAYS = Math.max(...EARLIER_DAYS) + PROCESSED_DAYS;
/** How long the daily statistics are kept. */
export const STATS_DAYS = 365;

/** Prompts the model was unsure about, of one team and use, before a finding is opened. */
export const UNCLEAR_TO_OPEN = 3;

/** The Overview tab: the UTC days it sums, today included, and how many apps it names. */
export const COVERAGE_DAYS = 30;
export const COVERAGE_MAX_APPS = 20;
