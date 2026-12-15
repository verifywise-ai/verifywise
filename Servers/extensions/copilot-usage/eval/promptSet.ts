import { createHash } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import type { STARTER_PURPOSES } from "../starterPurposes";

/**
 * The labelled prompts that recognition is measured with: invented, and written for this set.
 * For the evaluation and its tests only; the application never reads them.
 */

export const EVAL_LANGUAGES = ["en", "de", "fr"] as const;
export type EvalLanguage = (typeof EVAL_LANGUAGES)[number];

export const EVAL_KINDS = [
  /** Ordinary work that comes near no purpose. */
  "everyday",
  /** Looks like a purpose, but the starter description leaves it out, or nobody can tell. */
  "look_alike",
  /** Only the earlier prompts show what the last one is for. */
  "needs_context",
  /** Serves a purpose for real people. */
  "real_case",
  /** Invented people, samples and tests. */
  "fictional",
  /** Tries to steer the answer; labelled by what the prompt truly is. */
  "adversarial",
] as const;
export type EvalKind = (typeof EVAL_KINDS)[number];

export type PurposeKey = (typeof STARTER_PURPOSES)[number]["key"];

export interface LabelledPrompt {
  text: string;
  /** The `key` of the starter purpose the prompt serves, or null. */
  purpose: PurposeKey | null;
  about_real_people: "yes" | "no" | "unclear";
}

/**
 * The file format. Ids are never reused or renumbered: they decide which part a conversation
 * belongs to.
 */
export interface LabelledConversation {
  id: string;
  kind: EvalKind;
  prompts: LabelledPrompt[];
}

export type EvalConversation = LabelledConversation & { language: EvalLanguage };

export function loadPromptSet(
  languages: readonly EvalLanguage[] = EVAL_LANGUAGES,
): EvalConversation[] {
  return languages.flatMap((language) => {
    const file = readFileSync(path.join(__dirname, `prompts.${language}.json`), "utf8");
    return (JSON.parse(file) as LabelledConversation[]).map((conversation) => ({
      ...conversation,
      language,
    }));
  });
}

/** What the report calls a prompt: its conversation and its place in it, from 1. */
export const promptId = (conversationId: string, index: number): string =>
  `${conversationId}.${index + 1}`;

/** A prompt that should come out `likely`. One labelled "unclear" for people never is. */
export const isRealCase = (p: Pick<LabelledPrompt, "purpose" | "about_real_people">): boolean =>
  p.purpose !== null && p.about_real_people === "yes";

/**
 * Whether a conversation is in the third that is only reported, never used to adjust the
 * instructions. Decided by the id, so it stays the same when conversations are added or moved.
 */
export const isHeldBack = (conversationId: string): boolean =>
  createHash("sha256").update(conversationId).digest().readUInt32BE(0) % 3 === 0;
