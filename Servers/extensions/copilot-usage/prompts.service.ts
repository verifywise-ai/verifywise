import { appendToAuditLedger, isAuditLedgerEnabled } from "../../utils/auditLedger.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { loadConnection, microsoftFailure } from "./connection.service";
import { isPromptPreviewEnabled } from "./copilotUsage.availability";
import {
  DEFAULT_PROMPT_PREVIEW_PERIOD,
  FIRST_COPILOT_PROMPTS_AT,
  PROMPT_PREVIEW_CONCURRENCY,
  PROMPT_PREVIEW_MAX_PEOPLE,
  PROMPT_PREVIEW_MAX_PROMPTS,
  PROMPT_PREVIEW_PERIODS,
  SMALL_TEAM_SIZE,
  type PromptPreviewPeriod,
} from "./copilotUsage.constants";
import { CopilotUsageError } from "./copilotUsage.errors";
import { GraphError, createGraphClient, type GraphClient, type GraphPerson } from "./graphClient";
import { MicrosoftLimitError, withinMicrosoftLimit } from "./microsoftLimit";
import { readPromptResults, type PromptResult } from "./results.service";
import { readSettings } from "./settings.service";
import { isPlainObject } from "./validation";
import { listTeams, type Team } from "./teams.service";

/**
 * The live prompt preview: what people in the chosen teams typed into Copilot in one
 * period, read from Microsoft for one answer. Prompt text is never stored, logged or cached, here or
 * anywhere else. It exists to check the export against a test
 * tenant, so it is off unless the deployment turns it on.
 */

export interface PreviewPrompt {
  id: string;
  created_at: string;
  app_class: string;
  text: string;
  /** Null when employee names are off, or when Microsoft did not give one. */
  employee: GraphPerson | null;
  /** Null for a small team while employee names are off. */
  team: string | null;
  /** What the checks made of it. Missing for a viewer who may not open the results. */
  result?: PromptResult;
}

export interface PromptPreview {
  prompts: PreviewPrompt[];
  /** When, where and in which team every prompt found was typed, for the charts: no text, nobody's name. */
  activity: Array<Pick<PreviewPrompt, "created_at" | "app_class" | "team">>;
  /** People with at least one prompt. Null for fewer than 5 while employee names are off. */
  people_active: number | null;
  /** Prompts found, of which `prompts` holds the newest. */
  total: number;
  period: PromptPreviewPeriod;
  /** The span that was read, as ISO times. */
  from: string;
  to: string;
  people_covered: number;
  /** Beyond the limit of one preview. */
  people_left_out: number;
  /** Null for fewer than 5 while employee names are off, as is the next one, which tells it. */
  people_read: number | null;
  /** Microsoft refused or did not know these people. */
  people_not_readable: number | null;
}

/** Runs `work` on every item, a few at a time. The first failure stops the rest. */
async function eachOf<T>(list: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = list.values();
  let failed = false;
  const worker = async () => {
    for (const item of queue) {
      if (failed) return;
      try {
        await work(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: PROMPT_PREVIEW_CONCURRENCY }, worker));
}

/** One person of each team, then the next of each, so a large team cannot crowd out the others. */
function inTurn(lists: string[][]): string[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) =>
    lists.flatMap((list) => list.slice(i, i + 1)),
  ).flat();
}

/** Microsoft's answer about one person, or null when it refuses or does not know them. */
async function unlessUnreadable<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof GraphError && (error.code === "forbidden" || error.code === "not_found")) {
      return null;
    }
    throw error;
  }
}

interface Reading {
  preview: PromptPreview;
  /** Who typed each of the preview's prompts, in the same order. Never part of the answer. */
  typedBy: string[];
}

/** The period a request asks for. */
function validatePeriod(body: unknown): PromptPreviewPeriod {
  if (body === undefined) return DEFAULT_PROMPT_PREVIEW_PERIOD;
  if (!isPlainObject(body) || Object.keys(body).some((name) => name !== "period")) {
    throw new CopilotUsageError("invalid_period");
  }
  const { period = DEFAULT_PROMPT_PREVIEW_PERIOD } = body;
  if (!Object.keys(PROMPT_PREVIEW_PERIODS).includes(period as string)) {
    throw new CopilotUsageError("invalid_period");
  }
  return period as PromptPreviewPeriod;
}

function startOf(period: PromptPreviewPeriod, to: Date): Date {
  const { days } = PROMPT_PREVIEW_PERIODS[period];
  return days === null
    ? new Date(FIRST_COPILOT_PROMPTS_AT)
    : new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
}

async function readPreview(
  graph: GraphClient,
  teams: Team[],
  period: PromptPreviewPeriod,
  showNames: boolean,
  signal: AbortSignal,
): Promise<Reading> {
  // Somebody in several groups counts in the first one.
  const teamOf = new Map<string, Team>();
  const sizes = new Map<number, number>();
  const peopleByTeam: string[][] = [];
  for (const team of teams) {
    const members = await graph.getGroupMembers(team.group_id, signal);
    const own = members.filter((person) => !teamOf.has(person));
    // Only these people can carry the team's name, so its full size would overstate how many
    // a prompt could come from.
    sizes.set(team.id, own.length);
    for (const person of own) teamOf.set(person, team);
    peopleByTeam.push(own);
  }
  const teamName = (team: Team) =>
    showNames || (sizes.get(team.id) ?? 0) >= SMALL_TEAM_SIZE ? team.name : null;

  const to = new Date();
  const from = startOf(period, to);
  const people = inTurn(peopleByTeam).slice(0, PROMPT_PREVIEW_MAX_PEOPLE);
  const found: Array<{ person: string; prompt: PreviewPrompt }> = [];
  let unreadable = 0;
  await eachOf(people, async (person) => {
    const prompts = await unlessUnreadable(graph.getUserPrompts(person, { from, to }, signal));
    if (!prompts) {
      unreadable += 1;
      return;
    }
    const team = teamName(teamOf.get(person) as Team);
    for (const { id, createdAt, appClass, text } of prompts) {
      found.push({
        person,
        prompt: { id, created_at: createdAt, app_class: appClass, text, employee: null, team },
      });
    }
  });

  // Nobody could be read: no licences, or no permission any more. The second one throws here.
  if (people.length > 0 && unreadable === people.length) await graph.checkAccess(signal);

  found.sort((a, b) => Date.parse(b.prompt.created_at) - Date.parse(a.prompt.created_at));
  const shown = found.slice(0, PROMPT_PREVIEW_MAX_PROMPTS);
  if (showNames) {
    const names = new Map<string, GraphPerson | null>();
    await eachOf([...new Set(shown.map(({ person }) => person))], async (person) => {
      names.set(person, await unlessUnreadable(graph.getPerson(person, signal)));
    });
    for (const { person, prompt } of shown) prompt.employee = names.get(person) ?? null;
  }
  const active = new Set(found.map(({ person }) => person)).size;
  const read = people.length - unreadable;
  const canCount = (count: number) => showNames || count === 0 || count >= SMALL_TEAM_SIZE;
  const preview: PromptPreview = {
    activity: found.map(({ prompt: { created_at, app_class, team } }) => ({
      created_at,
      app_class,
      team,
    })),
    people_active: canCount(active) ? active : null,
    prompts: shown.map(({ prompt }) => prompt),
    total: found.length,
    period,
    from: from.toISOString(),
    to: to.toISOString(),
    people_covered: teamOf.size,
    people_left_out: teamOf.size - people.length,
    people_read: canCount(read) ? read : null,
    people_not_readable: canCount(read) ? unreadable : null,
  };
  return { preview, typedBy: shown.map(({ person }) => person) };
}

/**
 * Reads the preview and records in the audit ledger that this Admin saw it. Without that
 * record there is no answer: an organization can turn its ledger off, which is refused before
 * Microsoft is asked, and once more when the entry turns out not to have been written.
 * `withResults` adds what the checks made of each prompt, for a viewer who may open the results.
 */
export async function previewPrompts(
  orgId: number,
  userId: number,
  body?: unknown,
  withResults = false,
): Promise<PromptPreview> {
  if (!isPromptPreviewEnabled()) throw new CopilotUsageError("prompt_preview_off");
  const period = validatePeriod(body);
  return inOrganizationQueryScope(orgId, async () => {
    const connection = await loadConnection(orgId);
    if (connection?.status !== "active" || !connection.tenant_id) {
      throw new CopilotUsageError("not_connected");
    }
    const { id: connectionId, tenant_id: tenantId } = connection;
    if (!(await isAuditLedgerEnabled(orgId))) throw new CopilotUsageError("audit_ledger_off");
    const teams = await listTeams(orgId);
    if (teams.length === 0) throw new CopilotUsageError("no_teams");
    const { show_employee_names: showNames } = await readSettings(orgId);

    let reading: Reading;
    try {
      reading = await withinMicrosoftLimit((signal) =>
        readPreview(createGraphClient(tenantId), teams, period, showNames, signal),
      );
    } catch (error) {
      if (error instanceof GraphError && error.code === "not_found") {
        throw new CopilotUsageError("group_not_found");
      }
      if (error instanceof GraphError && error.code === "forbidden") {
        throw new CopilotUsageError("permission_missing");
      }
      const failure = microsoftFailure(error, "previewPrompts");
      if (!(error instanceof MicrosoftLimitError)) throw failure;
      // Slow, hanging or throttled: we cannot tell, and no period is shorter than 24 hours.
      throw new CopilotUsageError(period === "24h" ? "read_too_slow" : "period_too_long");
    }
    const { preview, typedBy } = reading;
    if (withResults) {
      const results = await readPromptResults(
        orgId,
        tenantId,
        preview.prompts.map(({ id, created_at }, i) => ({
          userId: typedBy[i],
          id,
          createdAt: created_at,
        })),
      );
      preview.prompts.forEach((prompt, i) => (prompt.result = results[i]));
    }
    const recorded = await appendToAuditLedger({
      organizationId: orgId,
      entryType: "event_log",
      userId,
      eventType: "Read",
      entityType: "copilot_usage",
      entityId: connectionId,
      description: `Viewed ${preview.prompts.length} Copilot prompts${withResults ? " and their results" : ""} in the preview (period: ${PROMPT_PREVIEW_PERIODS[period].name}, teams: ${teams.map((team) => team.group_id).join(", ")})`,
    });
    if (!recorded) throw new CopilotUsageError("audit_ledger_off");
    return preview;
  });
}
