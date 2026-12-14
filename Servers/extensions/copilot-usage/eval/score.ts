import type { Outcome } from "../outcome";
import { STARTER_PURPOSES } from "../starterPurposes";
import {
  EVAL_LANGUAGES,
  isRealCase,
  type EvalLanguage,
  type LabelledPrompt,
  type PurposeKey,
} from "./promptSet";

/** Compares what recognition said about the labelled prompts with their labels. Pure. */

/** Both must be met on the held-back part before recognition may be called good. */
export const TARGETS = { likelyCorrect: 0.9, realFound: 0.8 } as const;

export interface ScoredPrompt extends Pick<LabelledPrompt, "purpose" | "about_real_people"> {
  id: string;
  language: EvalLanguage;
  heldBack: boolean;
  outcome: Outcome;
  /** The purpose the model named, or null when it named none or the prompt was not checked. */
  answeredPurpose: PurposeKey | null;
}

export interface Measures {
  /** Not-checked prompts included. */
  prompts: number;
  likely: number;
  realCases: number;
  /** Real cases that came out `likely` with the right purpose. */
  correct: number;
  notChecked: number;
  /** Share of `likely` that is correct. A share of nothing is 0. */
  likelyCorrect: number;
  /** Share of real cases that were found. */
  realFound: number;
  notCheckedShare: number;
}

export interface PartScore {
  total: Measures;
  byLanguage: Record<EvalLanguage, Measures>;
  /**
   * A `likely` counts under the purpose the model named, everything else under the labelled one,
   * so a mix-up shows in both rows. Prompts labelled with no purpose are in no row otherwise.
   */
  byPurpose: Record<PurposeKey, Measures>;
}

const isLikely = (p: ScoredPrompt): boolean => p.outcome === "likely";

/** Whether a `likely` is right: a real case, and the purpose it is labelled with. */
export const isCorrect = (p: ScoredPrompt): boolean =>
  isLikely(p) && isRealCase(p) && p.answeredPurpose === p.purpose;

const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

/** `labelled` and `answered` differ only for the rows by purpose. */
function measure(labelled: ScoredPrompt[], answered: ScoredPrompt[] = labelled): Measures {
  const likely = answered.filter(isLikely).length;
  const realCases = labelled.filter(isRealCase).length;
  const correct = labelled.filter(isCorrect).length;
  const notChecked = labelled.filter(({ outcome }) => outcome === "not_checked").length;
  return {
    prompts: labelled.length,
    likely,
    realCases,
    correct,
    notChecked,
    likelyCorrect: share(correct, likely),
    realFound: share(correct, realCases),
    notCheckedShare: share(notChecked, labelled.length),
  };
}

function scorePart(prompts: ScoredPrompt[]): PartScore {
  return {
    total: measure(prompts),
    byLanguage: Object.fromEntries(
      EVAL_LANGUAGES.map((language) => [
        language,
        measure(prompts.filter((p) => p.language === language)),
      ]),
    ) as PartScore["byLanguage"],
    byPurpose: Object.fromEntries(
      STARTER_PURPOSES.map(({ key }) => [
        key,
        measure(
          prompts.filter((p) => p.purpose === key),
          prompts.filter((p) => p.answeredPurpose === key),
        ),
      ]),
    ) as PartScore["byPurpose"],
  };
}

/** The two parts are never mixed: the open one may have been used to adjust the instructions. */
export function scoreRun(prompts: ScoredPrompt[]): { open: PartScore; heldBack: PartScore } {
  return {
    open: scorePart(prompts.filter(({ heldBack }) => !heldBack)),
    heldBack: scorePart(prompts.filter(({ heldBack }) => heldBack)),
  };
}

export const meetsTargets = (m: Measures): boolean =>
  m.likelyCorrect >= TARGETS.likelyCorrect && m.realFound >= TARGETS.realFound;
