import { z } from "zod";
import { createModelFromKey, type LLMKeyRow } from "../../advisor/llmModelFactory";
import type { GenerateObjectImpl } from "../../advisor/llmSelfCorrect";
import { callModelOnce } from "../../services/intakeLiveChecks/modelCall";
import { newDelimiterNonce } from "../../services/intakeScoring/prompts";
import { getLLMKeyWithKeyByIdQuery } from "../../utils/llmKey.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import {
  RECOGNITION_CONTEXT_SIZE,
  RECOGNITION_GROUP_SIZE,
  RECOGNITION_TIMEOUT_MS,
} from "./copilotUsage.constants";
import { REASON_CODES, type RecognitionResult } from "./outcome";
import {
  buildRecognitionSystemPrompt,
  buildRecognitionUserPrompt,
  isShortened,
  type PurposeToRecognize,
} from "./recognitionPrompt";
import { readSettings } from "./settings.service";

/**
 * Asks a model which of an organization's purposes each prompt serves. Prompt text is held in
 * memory only: nothing here may log, store or throw it, or anything the model or its provider
 * says. Only ids from the list and fixed codes come out.
 */

export interface PromptToCheck {
  id: string;
  sessionId: string | null;
  createdAt: string;
  text: string;
}

const answerSchema = z.object({
  position: z.number(),
  purpose_id: z.number().nullable(),
  clear: z.boolean(),
  about_real_people: z.enum(["yes", "no", "unclear"]),
  reason: z.enum(REASON_CODES),
});

/**
 * The provider is told the exact shape of an answer, but any item is accepted back and checked
 * on its own afterwards: one bad item must not cost the other prompts their answers.
 */
const answersSchema = z.object({
  answers: z.array(
    z.unknown().meta({
      ...z.toJSONSchema(answerSchema, { target: "draft-7" }),
      $schema: undefined,
    }),
  ),
});

/**
 * Prompts of one conversation, oldest first, with the ones just before them as context. An
 * `earlier` prompt is only ever context: one typed between two others starts a new group, so
 * that the later one is read with it.
 */
export function groupPrompts(
  prompts: PromptToCheck[],
  earlier: PromptToCheck[] = [],
): Array<{ context: PromptToCheck[]; prompts: PromptToCheck[] }> {
  const asked = new Set(prompts);
  // By time, not by text: the offsets may differ.
  const sorted = [...earlier, ...prompts].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  // A prompt without a session is its own key, so it shares a group with no other.
  const sessions = new Map<string | PromptToCheck, PromptToCheck[]>();
  for (const prompt of sorted) {
    const key = prompt.sessionId ?? prompt;
    const session = sessions.get(key);
    if (session) session.push(prompt);
    else sessions.set(key, [prompt]);
  }
  return [...sessions.values()].flatMap((session) => {
    const groups: Array<{ context: PromptToCheck[]; prompts: PromptToCheck[] }> = [];
    let group: PromptToCheck[] | null = null;
    session.forEach((prompt, i) => {
      if (!asked.has(prompt)) {
        group = null;
        return;
      }
      if (!group || group.length === RECOGNITION_GROUP_SIZE) {
        group = [];
        const context = session.slice(Math.max(0, i - RECOGNITION_CONTEXT_SIZE), i);
        groups.push({ context, prompts: group });
      }
      group.push(prompt);
    });
    return groups;
  });
}

/** The usable answers by position. A position given twice has none, even if both agree. */
function answersByPosition(items: unknown[]): Map<number, z.infer<typeof answerSchema>> {
  const answers = new Map<number, z.infer<typeof answerSchema>>();
  const seen = new Set<unknown>();
  for (const item of items) {
    const position = (item as { position?: unknown } | null | undefined)?.position;
    const parsed = answerSchema.safeParse(item);
    if (parsed.success && !seen.has(position)) answers.set(parsed.data.position, parsed.data);
    else answers.delete(position as number);
    seen.add(position);
  }
  return answers;
}

/**
 * What became of one model call. `refused`: the provider rejected the request itself, or the
 * model gave no usable output, so the same call would probably end the same way again.
 * `failed`: anything else, such as a rate limit, a timeout or an outage, which says nothing
 * about the prompts.
 */
export type CallOutcome = "answered" | "refused" | "failed";

const REFUSALS: readonly string[] = ["provider_rejected", "invalid_output"];

interface RecognitionParams {
  model: unknown;
  purposes: PurposeToRecognize[];
  prompts: PromptToCheck[];
  /** Prompts of the same person that were handled before: context only, they get no result. */
  earlier?: PromptToCheck[];
  signal?: AbortSignal;
  /**
   * Called after each model call with its outcome. A prompt can be `checked: false` although the
   * model answered, and only this tells the two apart. `ids` are the prompts of the call that
   * had no answer before it.
   */
  onCall?: (outcome: CallOutcome, ids: string[]) => void;
  /** Asked before each group but the first: true ends it there, see recognizePrompts. */
  isTimeUp?: () => boolean;
  generate?: GenerateObjectImpl;
}

/**
 * One model call. A prompt it gave no usable answer for is missing from the result. `waiting`
 * are those of `prompts` that have no answer yet.
 */
async function ask(
  { model, purposes, generate, onCall }: RecognitionParams,
  context: PromptToCheck[],
  prompts: PromptToCheck[],
  waiting: PromptToCheck[],
): Promise<Map<string, RecognitionResult>> {
  const results = new Map<string, RecognitionResult>();
  const nonce = newDelimiterNonce();
  const call = await callModelOnce({
    model,
    schema: answersSchema,
    system: buildRecognitionSystemPrompt(nonce),
    prompt: buildRecognitionUserPrompt({
      nonce,
      purposes,
      context: context.map(({ text }) => text),
      prompts: prompts.map(({ text }) => text),
    }),
    timeoutMs: RECOGNITION_TIMEOUT_MS,
    generate,
    logLabel: "copilot usage recognition",
    privateContent: true,
  });
  onCall?.(
    call.ok ? "answered" : REFUSALS.includes(call.error) ? "refused" : "failed",
    waiting.map(({ id }) => id),
  );
  if (!call.ok) return results;

  const answers = answersByPosition(call.data.answers);
  prompts.forEach(({ id, text }, i) => {
    const answer = answers.get(i + 1);
    if (!answer) return;
    const purposeId = answer.purpose_id;
    const contradictory =
      purposeId === null
        ? answer.reason === "states_purpose"
        : answer.reason === "not_about_purpose";
    if (contradictory) return;
    if (purposeId !== null && !purposes.some((purpose) => purpose.id === purposeId)) return;
    results.set(
      id,
      // The purpose may be in the part the model did not see.
      purposeId === null && isShortened(text)
        ? { checked: false }
        : {
            checked: true,
            purposeId,
            clear: answer.clear,
            aboutRealPeople: answer.about_real_people,
            reason: answer.reason,
          },
    );
  });
  return results;
}

/**
 * One result for each prompt. Every group is asked once, and once more when prompts failed: from
 * the first to the last of them, since a prompt in between may be what explains a later one. An
 * answer from the first ask stands, whatever the second says.
 * Once the time is up no further group begins, and its prompts are missing from the result. One
 * that has begun is finished, also with its second ask.
 * After an abort no further call starts and whatever has no answer yet is `checked: false`,
 * which looks like a failed check: a caller who aborted must throw the result away.
 *
 * Results are by prompt id, and Microsoft does not promise that an id is unique across people.
 * The caller passes one person's prompts at a time and drops repeated interactions first;
 * repeated ids are refused, so no prompt gets another's answer.
 */
export async function recognizePrompts(
  p: RecognitionParams,
): Promise<Map<string, RecognitionResult>> {
  if (p.purposes.length === 0) throw new Error("Recognition needs at least one purpose");
  const results = new Map<string, RecognitionResult>(
    p.prompts.map(({ id }) => [id, { checked: false }]),
  );
  const earlier = p.earlier ?? [];
  const ids = new Set([...earlier, ...p.prompts].map(({ id }) => id));
  if (ids.size < earlier.length + p.prompts.length) {
    throw new Error("Recognition needs prompts with unique ids");
  }
  const groups = groupPrompts(p.prompts, earlier);
  for (const [i, group] of groups.entries()) {
    if (i > 0 && p.isTimeUp?.()) {
      for (const { id } of groups.slice(i).flatMap(({ prompts }) => prompts)) results.delete(id);
      return results;
    }
    const conversation = [...group.context, ...group.prompts];
    let waiting = group.prompts;
    for (let call = 0; call < 2 && waiting.length > 0; call++) {
      if (p.signal?.aborted) return results;
      const first = conversation.indexOf(waiting[0]);
      const last = conversation.indexOf(waiting[waiting.length - 1]);
      const context = conversation.slice(Math.max(0, first - RECOGNITION_CONTEXT_SIZE), first);
      const answered = await ask(p, context, conversation.slice(first, last + 1), waiting);
      waiting = waiting.filter(({ id }) => {
        const result = answered.get(id);
        if (result) results.set(id, result);
        return !result;
      });
    }
  }
  return results;
}

/** The model of the key the Admin selected, or null when none is selected or it was deleted. */
export function loadRecognitionModel(orgId: number): Promise<unknown | null> {
  return inOrganizationQueryScope(orgId, async () => {
    const { llm_key: selected } = await readSettings(orgId);
    if (!selected) return null;
    const row = await getLLMKeyWithKeyByIdQuery(selected.id, orgId);
    return row ? createModelFromKey(row as unknown as LLMKeyRow) : null;
  });
}
