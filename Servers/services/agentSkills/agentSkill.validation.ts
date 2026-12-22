/**
 * Reads the bodies, ids and filters of /api/v1/agent-skills. Every function
 * returns typed values or throws a ValidationException that names the field.
 * What the caller may do with them is decided in agentSkill.service.ts.
 */
import { ValidationException } from "../../domain.layer/exceptions/custom.exception";
import type { SkillDraftFields, SkillFilters, SkillListStatus } from "../../utils/agentSkill.utils";

const NAME_MAX = 255;
const DESCRIPTION_MAX = 1024;
const CONTENT_MAX = 100_000;
const SOURCE_URL_MAX = 2000;
const TOOLS_MAX = 100;
const TOOL_NAME_MAX = 255;
const NOTE_MAX = 2000;
/** The largest id or revision an INTEGER column holds. */
const INTEGER_MAX = 2_147_483_647;

const LIST_STATUSES: readonly SkillListStatus[] = ["approved", "in_review", "draft", "retired"];

const M = {
  nameRequired: "Name is required",
  nameTooLong: "Name must be 255 characters or fewer",
  descriptionRequired: "Description is required",
  descriptionTooLong: "Description must be 1,024 characters or fewer",
  contentRequired: "Skill text is required",
  contentTooLong: "Skill text must be 100,000 characters or fewer",
  sourceUrlInvalid: "Source link must start with http:// or https:// and be a valid address",
  sourceUrlTooLong: "Source link must be 2,000 characters or fewer",
  toolsInvalid: "Tools must be a list of names",
  toolsTooMany: "A skill can list up to 100 tools",
  toolTooLong: "Each tool name must be 255 characters or fewer",
  noteRequired: "Add a note that says what to change",
  noteTooLong: "Note must be 2,000 characters or fewer",
  invalidCharacter: "The text contains a character that cannot be saved",
  revisionRequired: "Send the revision you read",
  nothingToChange: "Nothing to change was sent",
  ownerInvalid: "Choose an owner from the list",
  agentsInvalid: "Choose agents from the list",
  filterInvalid: "Invalid filter",
} as const;

export interface SkillCreateInput {
  name: string;
  draft: SkillDraftFields;
}

export interface SkillUpdateInput {
  name?: string;
  ownerId?: number;
}

export interface DraftUpdateInput {
  revision: number;
  changes: Partial<SkillDraftFields>;
}

export interface SendBackInput {
  revision: number;
  note: string;
}

const asObject = (body: unknown): Record<string, unknown> =>
  body && typeof body === "object" ? (body as Record<string, unknown>) : {};

/** Characters as PostgreSQL counts them: an emoji is one, not two. */
const characters = (text: string): number => Array.from(text).length;

const isInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= INTEGER_MAX;

/** PostgreSQL text cannot hold a null character. */
function refuseNullCharacter(text: string, field: string): void {
  if (text.includes("\u0000")) throw new ValidationException(M.invalidCharacter, field);
}

/** Text that must hold something besides white space, returned as it was sent. */
function requiredText(
  value: unknown,
  field: string,
  max: number,
  missing: string,
  tooLong: string,
): string {
  if (typeof value !== "string" || !value.trim()) throw new ValidationException(missing, field);
  refuseNullCharacter(value, field);
  if (characters(value) > max) throw new ValidationException(tooLong, field);
  return value;
}

const trimmed = (value: unknown): unknown => (typeof value === "string" ? value.trim() : value);

const parseName = (value: unknown): string =>
  requiredText(trimmed(value), "name", NAME_MAX, M.nameRequired, M.nameTooLong);

const parseDescription = (value: unknown): string =>
  requiredText(
    trimmed(value),
    "description",
    DESCRIPTION_MAX,
    M.descriptionRequired,
    M.descriptionTooLong,
  );

const parseContent = (value: unknown): string =>
  requiredText(value, "content", CONTENT_MAX, M.contentRequired, M.contentTooLong);

function parseSourceUrl(value: unknown): string | null {
  const field = "source_url";
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ValidationException(M.sourceUrlInvalid, field);
  const url = value.trim();
  if (!url) return null;
  refuseNullCharacter(url, field);
  if (characters(url) > SOURCE_URL_MAX) throw new ValidationException(M.sourceUrlTooLong, field);
  // The URL parser alone accepts "https:/host" and drops line breaks.
  if (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url)) {
    throw new ValidationException(M.sourceUrlInvalid, field);
  }
  return url;
}

function parseTools(value: unknown): string[] {
  const field = "tools";
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((tool) => typeof tool !== "string")) {
    throw new ValidationException(M.toolsInvalid, field);
  }
  const tools = [...new Set((value as string[]).map((tool) => tool.trim()).filter(Boolean))];
  if (tools.length > TOOLS_MAX) throw new ValidationException(M.toolsTooMany, field);
  for (const tool of tools) {
    refuseNullCharacter(tool, field);
    if (characters(tool) > TOOL_NAME_MAX) throw new ValidationException(M.toolTooLong, field);
  }
  return tools;
}

export function parseSkillCreate(body: unknown): SkillCreateInput {
  const source = asObject(body);
  return {
    name: parseName(source.name),
    draft: {
      description: parseDescription(source.description),
      content: parseContent(source.content),
      source_url: parseSourceUrl(source.source_url),
      tools: parseTools(source.tools),
    },
  };
}

export function parseSkillUpdate(body: unknown): SkillUpdateInput {
  const source = asObject(body);
  const input: SkillUpdateInput = {};
  if (source.name !== undefined) input.name = parseName(source.name);
  if (source.owner_id !== undefined) {
    if (!isInteger(source.owner_id)) throw new ValidationException(M.ownerInvalid, "owner_id");
    input.ownerId = source.owner_id;
  }
  if (Object.keys(input).length === 0) throw new ValidationException(M.nothingToChange, "body");
  return input;
}

/** The revision of the version the caller read. */
export function parseRevision(body: unknown): number {
  const { revision } = asObject(body);
  if (!isInteger(revision)) throw new ValidationException(M.revisionRequired, "revision");
  return revision;
}

/** The same from a query string, for a request without a body. */
export const parseRevisionQuery = (query: Record<string, unknown>): number =>
  parseRevision({ revision: parseRowId(query.revision) });

/** An edit of a draft: only the fields that were sent. */
export function parseDraftUpdate(body: unknown): DraftUpdateInput {
  const source = asObject(body);
  const revision = parseRevision(body);
  const changes: Partial<SkillDraftFields> = {};
  if (source.description !== undefined) changes.description = parseDescription(source.description);
  if (source.content !== undefined) changes.content = parseContent(source.content);
  if (source.source_url !== undefined) changes.source_url = parseSourceUrl(source.source_url);
  if (source.tools !== undefined) changes.tools = parseTools(source.tools);
  if (Object.keys(changes).length === 0) throw new ValidationException(M.nothingToChange, "body");
  return { revision, changes };
}

export function parseSendBack(body: unknown): SendBackInput {
  return {
    revision: parseRevision(body),
    note: requiredText(
      trimmed(asObject(body).note),
      "note",
      NOTE_MAX,
      M.noteRequired,
      M.noteTooLong,
    ),
  };
}

export function parseAgentIds(body: unknown): number[] {
  const ids = asObject(body).agent_ids;
  if (!Array.isArray(ids) || !ids.every(isInteger)) {
    throw new ValidationException(M.agentsInvalid, "agent_ids");
  }
  return [...new Set(ids)];
}

/** An id from the path or the query string, or null when it is not one. */
export function parseRowId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return isInteger(id) ? id : null;
}

/** The filters of the list; an empty value is the same as none. */
export function parseSkillFilters(query: Record<string, unknown>): SkillFilters {
  const filters: SkillFilters = {};
  const read = (field: string): string | undefined => {
    const value = query[field];
    if (value === undefined) return undefined;
    if (typeof value !== "string" || value.includes("\u0000")) {
      throw new ValidationException(M.filterInvalid, field);
    }
    return value.trim() || undefined;
  };
  const readId = (field: string): number | undefined => {
    const value = read(field);
    if (value === undefined) return undefined;
    const id = parseRowId(value);
    if (id === null) throw new ValidationException(M.filterInvalid, field);
    return id;
  };

  const search = read("search");
  if (search) filters.search = search;
  const status = read("status") as SkillListStatus | undefined;
  if (status) {
    if (!LIST_STATUSES.includes(status)) throw new ValidationException(M.filterInvalid, "status");
    filters.status = status;
  }
  const ownerId = readId("owner");
  if (ownerId) filters.ownerId = ownerId;
  const agentId = readId("agent");
  if (agentId) filters.agentId = agentId;
  return filters;
}
