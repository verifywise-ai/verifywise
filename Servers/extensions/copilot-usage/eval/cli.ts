/**
 * The command line of the recognition measurement (`npm run eval:copilot-usage`).
 *
 * It sends the labelled prompts to a model with the key in the caller's shell, the way the
 * extension does, and compares the outcomes with the labels. It prints counts, fixed codes and
 * prompt ids, never a prompt, the key or anything the model or its provider says. It reads no
 * database and writes no file. Never run in CI: every run costs model calls.
 */
import type { LLMKeyRow } from "../../../advisor/llmModelFactory";
import type { GenerateObjectImpl } from "../../../advisor/llmSelfCorrect";
import { getTranslator } from "../../../utils/i18n.utils";
import { RECOGNITION_GROUP_SIZE } from "../copilotUsage.constants";
import { decideOutcome } from "../outcome";
import type { PurposeToRecognize } from "../recognitionPrompt";
import { STARTER_PURPOSES } from "../starterPurposes";
import {
  EVAL_KINDS,
  EVAL_LANGUAGES,
  isHeldBack,
  isRealCase,
  loadPromptSet,
  promptId,
  type EvalConversation,
  type EvalLanguage,
} from "./promptSet";
import {
  isCorrect,
  meetsTargets,
  scoreRun,
  TARGETS,
  type Measures,
  type PartScore,
  type ScoredPrompt,
} from "./score";

const PROVIDER = "COPILOT_USAGE_EVAL_PROVIDER";
const MODEL = "COPILOT_USAGE_EVAL_MODEL";
const KEY = "COPILOT_USAGE_EVAL_KEY";

const EXIT = { met: 0, missed: 1, notRun: 2 } as const;

/** Above this share of prompts that were not checked, the other numbers say little. */
const NOT_CHECKED_HINT_SHARE = 0.1;

/** A run stops when this many conversations have gone by and no prompt has been checked. */
const GIVE_UP_AFTER = 5;

const NOT_CHECKED_CAUSES =
  "Either the calls failed (wrong key or model name, limits, no connection), or the model wraps its answer in text or a code fence, which is not accepted.";

export const USAGE = [
  "Usage: npm run eval:copilot-usage -- [options]",
  "",
  `  --language <${EVAL_LANGUAGES.join("|")}>  Only the prompts in this language`,
  "  --limit <n>            Only n conversations, spread over the kinds; judges no targets",
  "  --help                 Print this text",
  "",
  `The model comes from ${PROVIDER}, ${MODEL} and`,
  `${KEY}. Without all three it only says what it would do.`,
  "",
  "Exit code: 0 when the held-back part meets both targets, 1 when it misses one, 2 when the",
  "targets were not judged or nothing was measured.",
].join("\n");

interface CliOptions {
  language: EvalLanguage | null;
  limit: number | null;
  help: boolean;
}

function parseArgs(argv: string[]): CliOptions | { message: string } {
  const options: CliOptions = { language: null, limit: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help") {
      options.help = true;
      continue;
    }
    if (arg !== "--language" && arg !== "--limit") {
      // Not repeated: it may be the key, given as an argument by mistake.
      return { message: "Unknown option" };
    }
    const value = argv[(i += 1)];
    if (value === undefined || value.startsWith("--")) return { message: `${arg} needs a value` };
    if (arg === "--language") {
      const language = EVAL_LANGUAGES.find((known) => known === value);
      if (!language) return { message: `--language must be one of: ${EVAL_LANGUAGES.join(", ")}` };
      options.language = language;
    } else {
      if (!/^[1-9]\d*$/.test(value)) return { message: "--limit must be a whole number above 0" };
      options.limit = Number(value);
    }
  }
  return options;
}

/** The first of every list, then the second of every list, and so on. */
function takeInTurns<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) =>
    lists.flatMap((list) => list.slice(i, i + 1)),
  ).flat();
}

const spreadOverKinds = (set: EvalConversation[]): EvalConversation[] =>
  takeInTurns(
    EVAL_KINDS.map((kind) =>
      takeInTurns(
        EVAL_LANGUAGES.map((language) =>
          set.filter((c) => c.kind === kind && c.language === language),
        ),
      ),
    ),
  );

/** The starter purposes as an Admin with this language adds them. Ids are places in the list, from 1. */
function purposesIn(language: EvalLanguage): PurposeToRecognize[] {
  const t = getTranslator(language);
  return STARTER_PURPOSES.map(({ name, description, examples }, i) => ({
    id: i + 1,
    name: t(name),
    description: t(description),
    examples: examples.map((example) => t(example)),
  }));
}

export interface CliDeps {
  env?: Record<string, string | undefined>;
  out?: (text: string) => void;
  err?: (text: string) => void;
  createModel?: (row: LLMKeyRow) => Promise<unknown>;
  generate?: GenerateObjectImpl;
}

/** One conversation, recognized on its own as one person's prompts. */
async function runConversation(
  conversation: EvalConversation,
  model: unknown,
  generate?: GenerateObjectImpl,
): Promise<ScoredPrompt[]> {
  // Loaded only for a real run: it brings the database module along, which is never queried.
  const { recognizePrompts } = await import("../recognition");
  const { id: sessionId, language } = conversation;
  const prompts = conversation.prompts.map(({ text }, i) => ({
    id: promptId(sessionId, i),
    sessionId,
    createdAt: new Date(Date.UTC(2026, 0, 5, 9, i)).toISOString(),
    text,
  }));
  const purposes = purposesIn(language);
  const results = await recognizePrompts({ model, purposes, prompts, generate });
  return conversation.prompts.map(({ purpose, about_real_people }, i) => {
    const { id, createdAt } = prompts[i];
    const result = results.get(id) ?? { checked: false };
    const { outcome } = decideOutcome({
      result,
      rule: "needs_approval",
      groupId: "",
      createdAt,
      approvals: [],
    });
    const answered = result.checked && result.purposeId !== null ? result.purposeId : null;
    return {
      id,
      language,
      heldBack: isHeldBack(sessionId),
      purpose,
      about_real_people,
      outcome,
      answeredPurpose: answered === null ? null : STARTER_PURPOSES[answered - 1].key,
    };
  });
}

/** One decimal, rounded down, so a missed target never reads as met. */
const percent = (share: number): string =>
  `${(Math.floor(share * 1000 + 1e-9) / 10).toFixed(1)}%`.padStart(6);

const row = (name: string, m: Measures): string =>
  [
    name.padEnd(20),
    `${percent(m.likelyCorrect)} (${m.correct}/${m.likely})`.padEnd(20),
    `${percent(m.realFound)} (${m.correct}/${m.realCases})`.padEnd(20),
    `${percent(m.notCheckedShare)} (${m.notChecked}/${m.prompts})`,
  ].join("");

function describePart(name: string, { total, byLanguage, byPurpose }: PartScore): string[] {
  const rows = (by: Record<string, Measures>) =>
    Object.entries(by)
      .filter(([, m]) => m.prompts > 0 || m.likely > 0)
      .map(([key, m]) => row(`  ${key}`, m));
  return [row(name, total), ...rows(byLanguage), ...rows(byPurpose)];
}

function report(scored: ScoredPrompt[]): { text: string; met: boolean; verdict: string } {
  const { open, heldBack } = scoreRun(scored);
  const openIds = (wanted: (p: ScoredPrompt) => boolean) =>
    scored
      .filter((p) => !p.heldBack && wanted(p))
      .map(({ id }) => id)
      .join(", ") || "none";
  const notChecked = scored.filter(({ outcome }) => outcome === "not_checked").length;
  const met = meetsTargets(heldBack.total);
  const { notChecked: heldBackNotChecked, prompts: heldBackPrompts } = heldBack.total;
  return {
    met,
    verdict: [
      met ? "Both targets met on the held-back part." : "Missed on the held-back part.",
      ...(heldBackNotChecked > 0
        ? [
            `${heldBackNotChecked} of its ${heldBackPrompts} prompts were not checked; real cases among them count as not found.`,
          ]
        : []),
    ].join(" "),
    text: [
      "",
      `${"".padEnd(20)}${"Likely is correct".padEnd(20)}${"Real cases found".padEnd(20)}Not checked`,
      ...describePart("Held-back part", heldBack),
      ...describePart("Open part", open),
      "",
      "Prompts of the open part to look at. Those of the held-back part are not named, so that",
      "nobody adjusts the instructions to them:",
      `  likely, but wrong: ${openIds((p) => p.outcome === "likely" && !isCorrect(p))}`,
      `  real case, not found: ${openIds((p) => isRealCase(p) && !isCorrect(p))}`,
      `  not checked: ${openIds((p) => p.outcome === "not_checked")}`,
      ...(notChecked > scored.length * NOT_CHECKED_HINT_SHARE
        ? ["", `${notChecked} of ${scored.length} prompts were not checked. ${NOT_CHECKED_CAUSES}`]
        : []),
      "",
    ].join("\n"),
  };
}

export async function main(argv: string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.out ?? ((text: string) => console.log(text));
  const err = deps.err ?? ((text: string) => console.error(text));
  // Read before anything loads the server's .env file: the key comes from the caller's shell only.
  const env = deps.env ?? process.env;
  const [provider, model, key] = [PROVIDER, MODEL, KEY].map((name) => env[name]?.trim() ?? "");

  const options = parseArgs(argv);
  if ("message" in options) {
    err(`${options.message}\n\n${USAGE}`);
    return EXIT.notRun;
  }
  if (options.help) {
    out(USAGE);
    return EXIT.met;
  }

  const set = loadPromptSet(options.language ? [options.language] : EVAL_LANGUAGES);
  const selected =
    options.limit !== null && options.limit < set.length
      ? spreadOverKinds(set).slice(0, options.limit)
      : set;
  const partial = selected.length < set.length;

  const promptCount = selected.reduce((sum, c) => sum + c.prompts.length, 0);
  const calls = selected.reduce(
    (sum, c) => sum + Math.ceil(c.prompts.length / RECOGNITION_GROUP_SIZE),
    0,
  );
  out(
    [
      `${selected.length} conversations with ${promptCount} prompts: at least ${calls} and at most ${2 * calls} model calls.`,
      "A provider that rejects JSON schemas refuses one more request for each call.",
      `Targets: ${TARGETS.likelyCorrect * 100}% of likely results correct, ${TARGETS.realFound * 100}% of real cases found, judged on the held-back part.`,
      ...(partial ? ["Partial run: the targets are not judged."] : []),
    ].join("\n"),
  );

  const missing = [
    [PROVIDER, provider],
    [MODEL, model],
    [KEY, key],
  ].flatMap(([name, value]) => (value ? [] : [name]));
  if (missing.length > 0) {
    out(`Not measured: no model was called. Set ${missing.join(", ")} to run it.`);
    return EXIT.notRun;
  }

  const { getProviderSpec, LLM_PROVIDER_NAMES } = await import("../../../advisor/llmProviders");
  // As the key form does it: the provider's own address, which decides the API that is used.
  const url = getProviderSpec(provider)?.defaultUrl;
  if (!url) {
    const usable = LLM_PROVIDER_NAMES.filter((name) => getProviderSpec(name)?.defaultUrl);
    // The value is not repeated: it may be the key, set in the wrong variable.
    err(`${PROVIDER} must be one of: ${usable.join(", ")}`);
    return EXIT.notRun;
  }
  const createModel =
    deps.createModel ??
    (async (row: LLMKeyRow) =>
      (await import("../../../advisor/llmModelFactory")).createModelFromKey(row));
  const languageModel = await createModel({ name: provider, key, model, url });

  const scored: ScoredPrompt[] = [];
  for (const [i, conversation] of selected.entries()) {
    scored.push(...(await runConversation(conversation, languageModel, deps.generate)));
    const done = i + 1;
    if (
      (done === GIVE_UP_AFTER || done === selected.length) &&
      scored.every(({ outcome }) => outcome === "not_checked")
    ) {
      const which = done < selected.length ? `first ${done}` : done;
      out(
        `Not measured: none of the ${which} conversations got a usable answer. ${NOT_CHECKED_CAUSES}`,
      );
      return EXIT.notRun;
    }
    if (done % 25 === 0) out(`${done} of ${selected.length} conversations done`);
  }

  // The verdict is about the held-back part alone, so answers in the open part do not save it.
  const heldBack = scored.filter((p) => p.heldBack);
  if (heldBack.length > 0 && heldBack.every(({ outcome }) => outcome === "not_checked")) {
    out(`Not measured: none of the held-back prompts was checked. ${NOT_CHECKED_CAUSES}`);
    return EXIT.notRun;
  }

  const { text, met, verdict } = report(scored);
  out(text);
  if (partial) {
    out("Partial run: the targets are not judged.");
    return EXIT.notRun;
  }
  out(verdict);
  return met ? EXIT.met : EXIT.missed;
}
