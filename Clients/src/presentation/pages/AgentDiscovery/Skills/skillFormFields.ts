/**
 * The values of the skill form and their checks. The limits and texts are the
 * server's (Servers/services/agentSkills/agentSkill.validation.ts), so a field
 * reads the same whichever side refuses it.
 */
import type {
  SkillCreateInput,
  SkillDraftFields,
} from "../../../../domain/interfaces/i.agentSkill";

export interface SkillFormValues {
  name: string;
  description: string;
  content: string;
  source_url: string;
  /** One tool per line. */
  tools: string;
}

export type SkillFormErrors = Partial<Record<keyof SkillFormValues, string>>;

const NAME_MAX = 255;
const DESCRIPTION_MAX = 1024;
const CONTENT_MAX = 100_000;
const SOURCE_URL_MAX = 2000;
const TOOLS_MAX = 100;
const TOOL_NAME_MAX = 255;
const NOTE_MAX = 2000;

/** Characters as the server counts them: an emoji is one, not two. */
const characters = (text: string): number => Array.from(text).length;

export const toFormValues = (name: string, draft?: SkillDraftFields): SkillFormValues => ({
  name,
  description: draft?.description ?? "",
  content: draft?.content ?? "",
  source_url: draft?.source_url ?? "",
  tools: draft?.tools.join("\n") ?? "",
});

export const toInput = (values: SkillFormValues): SkillCreateInput => ({
  name: values.name.trim(),
  description: values.description.trim(),
  content: values.content,
  source_url: values.source_url.trim() || null,
  tools: [
    ...new Set(
      values.tools
        .split("\n")
        .map((tool) => tool.trim())
        .filter(Boolean),
    ),
  ],
});

/** An http or https address: the only kind that is shown as a link. */
export function isWebAddress(url: string): boolean {
  // The URL parser alone accepts "https:/host" and drops line breaks.
  if (!/^https?:\/\/\S+$/i.test(url)) return false;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

/** What is wrong with a trimmed name, in English: translate it with `t()`. */
export function nameError(name: string): string | undefined {
  if (!name) return "Name is required";
  if (characters(name) > NAME_MAX) return "Name must be 255 characters or fewer";
  return undefined;
}

/** What is wrong with the trimmed note of a version that is sent back. */
export function noteError(note: string): string | undefined {
  if (!note) return "Add a note that says what to change";
  if (characters(note) > NOTE_MAX) return "Note must be 2,000 characters or fewer";
  return undefined;
}

/** What is wrong with each field, in English: translate the texts with `t()`. */
export function validateSkill(input: SkillCreateInput): SkillFormErrors {
  const errors: SkillFormErrors = {};

  const wrongName = nameError(input.name);
  if (wrongName) errors.name = wrongName;

  if (!input.description) errors.description = "Description is required";
  else if (characters(input.description) > DESCRIPTION_MAX) {
    errors.description = "Description must be 1,024 characters or fewer";
  }

  if (!input.content.trim()) errors.content = "Skill text is required";
  else if (characters(input.content) > CONTENT_MAX) {
    errors.content = "Skill text must be 100,000 characters or fewer";
  }

  if (input.source_url) {
    if (characters(input.source_url) > SOURCE_URL_MAX) {
      errors.source_url = "Source link must be 2,000 characters or fewer";
    } else if (!isWebAddress(input.source_url)) {
      errors.source_url = "Source link must start with http:// or https:// and be a valid address";
    }
  }

  if (input.tools.length > TOOLS_MAX) errors.tools = "A skill can list up to 100 tools";
  else if (input.tools.some((tool) => characters(tool) > TOOL_NAME_MAX)) {
    errors.tools = "Each tool name must be 255 characters or fewer";
  }

  return errors;
}

/** The fields of a draft that differ from what is stored. */
export function changedDraftFields(
  stored: SkillDraftFields,
  input: SkillDraftFields,
): Partial<SkillDraftFields> {
  const changes: Partial<SkillDraftFields> = {};
  if (input.description !== stored.description) changes.description = input.description;
  if (input.content !== stored.content) changes.content = input.content;
  if (input.source_url !== stored.source_url) changes.source_url = input.source_url;
  if (input.tools.join("\n") !== stored.tools.join("\n")) changes.tools = input.tools;
  return changes;
}
