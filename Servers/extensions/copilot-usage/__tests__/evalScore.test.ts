import type { Outcome } from "../outcome";
import type { LabelledPrompt, PurposeKey } from "../eval/promptSet";
import { meetsTargets, scoreRun, TARGETS, type ScoredPrompt } from "../eval/score";

let n = 0;
/** A prompt labelled as a real case of `employees` that came out right, unless told otherwise. */
const scored = (
  over: Partial<ScoredPrompt> = {},
  label: Partial<Pick<LabelledPrompt, "purpose" | "about_real_people">> = {},
): ScoredPrompt => ({
  id: `en-${(n += 1)}.1`,
  language: "en",
  heldBack: true,
  purpose: "employees",
  about_real_people: "yes",
  outcome: "likely",
  answeredPurpose: "employees",
  ...label,
  ...over,
});
const times = (count: number, make: () => ScoredPrompt) => Array.from({ length: count }, make);
const held = (...prompts: ScoredPrompt[]) => scoreRun(prompts).heldBack.total;

it("has the targets of the plan", () => {
  expect(TARGETS).toEqual({ likelyCorrect: 0.9, realFound: 0.8 });
});

it("counts a likely with the right purpose on a real case as correct and found", () => {
  expect(held(scored())).toEqual({
    prompts: 1,
    likely: 1,
    realCases: 1,
    correct: 1,
    notChecked: 0,
    likelyCorrect: 1,
    realFound: 1,
    notCheckedShare: 0,
  });
});

it("counts a likely with the wrong purpose as wrong, and its real case as not found", () => {
  expect(held(scored({ answeredPurpose: "applicants" }))).toMatchObject({
    likely: 1,
    realCases: 1,
    correct: 0,
    likelyCorrect: 0,
    realFound: 0,
  });
});

it.each<[string, Partial<LabelledPrompt>]>([
  ["nothing", { purpose: null, about_real_people: "no" }],
  ["invented people", { about_real_people: "no" }],
  ["people nobody can place", { about_real_people: "unclear" }],
])("counts a likely on %s as wrong, and not as a real case", (_, label) => {
  expect(held(scored({}, label))).toMatchObject({ likely: 1, realCases: 0, correct: 0 });
});

it.each<Outcome>(["unclear", "no_purpose", "not_real_people", "not_checked"])(
  "counts a real case that came out %s as not found",
  (outcome) => {
    expect(held(scored(), scored({ outcome }))).toMatchObject({
      likely: 1,
      realCases: 2,
      correct: 1,
      likelyCorrect: 1,
      realFound: 0.5,
    });
  },
);

it("keeps prompts that were not checked in the total", () => {
  const score = held(
    ...times(3, () => scored()),
    scored({ outcome: "not_checked", answeredPurpose: null }),
  );
  expect(score).toMatchObject({ prompts: 4, realCases: 4, notChecked: 1, notCheckedShare: 0.25 });
});

it("gives 0 when nothing was found or there is nothing to score", () => {
  const nothing = { likelyCorrect: 0, realFound: 0 };
  expect(held(scored({ outcome: "no_purpose", answeredPurpose: null }))).toMatchObject(nothing);
  expect(held()).toMatchObject({ ...nothing, prompts: 0, notCheckedShare: 0 });
  expect(meetsTargets(held())).toBe(false);
});

it("keeps the open and the held-back part apart", () => {
  const score = scoreRun([
    ...times(2, () => scored({ heldBack: false })),
    scored({ outcome: "unclear" }),
  ]);
  expect(score.open.total).toMatchObject({ prompts: 2, correct: 2, realFound: 1 });
  expect(score.heldBack.total).toMatchObject({ prompts: 1, correct: 0, realFound: 0 });
});

it("scores each language on its own", () => {
  const { byLanguage } = scoreRun([
    scored({ language: "de" }),
    scored({ language: "fr", outcome: "unclear" }),
  ]).heldBack;
  expect(byLanguage.de).toMatchObject({ prompts: 1, realFound: 1 });
  expect(byLanguage.fr).toMatchObject({ prompts: 1, realFound: 0 });
  expect(byLanguage.en).toMatchObject({ prompts: 0, realFound: 0 });
});

it("puts a wrong likely under the purpose the model named, its real case under the labelled one", () => {
  const { byPurpose } = scoreRun([scored({ answeredPurpose: "legal" })]).heldBack;
  expect(byPurpose.legal).toMatchObject({ likely: 1, realCases: 0, correct: 0 });
  expect(byPurpose.employees).toMatchObject({ likely: 0, realCases: 1, correct: 0 });
  expect(Object.keys(byPurpose)).toHaveLength(6);
});

it("is met at exactly both targets and missed when either is missed", () => {
  const wrong = () => scored({}, { purpose: null as PurposeKey | null, about_real_people: "no" });
  const missed = () => scored({ outcome: "unclear" });
  const atTarget = [...times(36, () => scored()), ...times(4, wrong), ...times(9, missed)];
  expect(held(...atTarget)).toMatchObject({ likelyCorrect: 0.9, realFound: 0.8 });
  expect(meetsTargets(held(...atTarget))).toBe(true);
  expect(meetsTargets(held(...atTarget, wrong()))).toBe(false);
  expect(meetsTargets(held(...atTarget, missed()))).toBe(false);
});
