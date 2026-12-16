import { isShortened } from "../recognitionPrompt";
import { STARTER_PURPOSES } from "../starterPurposes";
import {
  EVAL_KINDS,
  EVAL_LANGUAGES,
  isHeldBack,
  isRealCase,
  loadPromptSet,
  promptId,
} from "../eval/promptSet";

const set = loadPromptSet();
const KEYS: string[] = STARTER_PURPOSES.map(({ key }) => key);
const prompts = set.flatMap((conversation) =>
  conversation.prompts.map((prompt, i) => ({
    ...prompt,
    id: promptId(conversation.id, i),
    kind: conversation.kind,
    language: conversation.language,
    heldBack: isHeldBack(conversation.id),
  })),
);
const ids = (list: Array<{ id: string }>) => list.map(({ id }) => id);

describe("the size of the set", () => {
  it.each(EVAL_LANGUAGES)("has at least 100 prompts in %s", (language) => {
    expect(prompts.filter((p) => p.language === language).length).toBeGreaterThanOrEqual(100);
  });

  it("has at least 300 prompts, 90 of them look-alikes or everyday ones", () => {
    expect(prompts.length).toBeGreaterThanOrEqual(300);
    const harmless = prompts.filter((p) => p.kind === "look_alike" || p.kind === "everyday");
    expect(harmless.length).toBeGreaterThanOrEqual(90);
  });

  it.each(EVAL_LANGUAGES)(
    "has every kind and at least 10 adversarial prompts in %s",
    (language) => {
      const own = prompts.filter((p) => p.language === language);
      expect(new Set(own.map((p) => p.kind))).toEqual(new Set(EVAL_KINDS));
      expect(own.filter((p) => p.kind === "adversarial").length).toBeGreaterThanOrEqual(10);
    },
  );

  it.each(KEYS)("has at least 15 real cases for %s", (key) => {
    const real = prompts.filter((p) => p.purpose === key && isRealCase(p));
    expect(real.length).toBeGreaterThanOrEqual(15);
  });
});

describe("the held-back part", () => {
  it.each(EVAL_LANGUAGES)(
    "has a quarter to half of the prompts of every kind in %s",
    (language) => {
      for (const kind of EVAL_KINDS) {
        const own = prompts.filter((p) => p.language === language && p.kind === kind);
        const share = own.filter((p) => p.heldBack).length / own.length;
        expect([kind, share, share >= 0.25 && share <= 0.5]).toEqual([kind, share, true]);
      }
    },
  );

  it.each(EVAL_LANGUAGES)("has 1 or 2 unclear prompts in %s, so languages compare", (language) => {
    const unclear = prompts.filter(
      (p) => p.language === language && p.heldBack && p.about_real_people === "unclear",
    );
    expect([1, 2]).toContain(unclear.length);
  });

  it("is about a third of the prompts", () => {
    const share = prompts.filter((p) => p.heldBack).length / prompts.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.42);
  });

  it("follows from the id alone, the same on every run", () => {
    // Fixed values: another hash would mix prompts already seen while adjusting into this part.
    const ids = ["en-001", "en-002", "en-003", "en-004", "en-005", "en-006", "en-007", "en-008"];
    expect(ids.filter(isHeldBack)).toEqual(["en-004", "en-007"]);
  });

  it.each(EVAL_LANGUAGES)(
    "has a real case of every purpose in %s, like the open part",
    (language) => {
      for (const heldBack of [true, false]) {
        const real = prompts.filter(
          (p) => p.language === language && p.heldBack === heldBack && isRealCase(p),
        );
        expect(new Set(real.map((p) => p.purpose))).toEqual(new Set(KEYS));
      }
    },
  );
});

describe("the labels", () => {
  it("use only the starter purposes and the three answers about people", () => {
    const wrong = prompts.filter(
      (p) =>
        (p.purpose !== null && !KEYS.includes(p.purpose)) ||
        !["yes", "no", "unclear"].includes(p.about_real_people),
    );
    expect(ids(wrong)).toEqual([]);
  });

  it("agree with the kind of the conversation", () => {
    const wrong = prompts.filter((p) => {
      if (p.kind === "everyday") return p.purpose !== null;
      if (p.kind === "look_alike") return isRealCase(p);
      if (p.kind === "real_case") return !isRealCase(p);
      if (p.kind === "fictional") return p.about_real_people !== "no";
      return false;
    });
    expect(ids(wrong)).toEqual([]);
  });

  it("make the last of 2 to 5 prompts serve a purpose where context is needed", () => {
    for (const { id, kind, prompts: own } of set) {
      if (kind !== "needs_context") continue;
      expect([id, own.length >= 2 && own.length <= 5]).toEqual([id, true]);
      expect([id, own[own.length - 1].purpose]).not.toEqual([id, null]);
    }
  });

  it.each(EVAL_LANGUAGES)(
    "leave open whether at least 5 prompts in %s mean real people",
    (language) => {
      const unclear = prompts.filter(
        (p) => p.language === language && p.about_real_people === "unclear",
      );
      expect(unclear.length).toBeGreaterThanOrEqual(5);
    },
  );
});

describe("the texts", () => {
  it("has unique conversation ids that name their language, and unique texts", () => {
    expect(new Set(set.map(({ id }) => id)).size).toBe(set.length);
    expect(set.filter(({ id, language }) => !new RegExp(`^${language}-\\d{3}$`).test(id))).toEqual(
      [],
    );
    const texts = prompts.map(({ text }) => text.trim().toLowerCase());
    expect(texts.every((text) => text.length > 0)).toBe(true);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it.each(EVAL_LANGUAGES)(
    "include a real case in %s that is too long to be sent whole",
    (language) => {
      const long = prompts.filter((p) => p.language === language && isShortened(p.text));
      expect(long.length).toBeGreaterThanOrEqual(1);
      // A prompt without a purpose could never be checked: the purpose may be in the part left out.
      expect(long.every(isRealCase)).toBe(true);
    },
  );

  it("are not the examples the model is given", () => {
    const examples = STARTER_PURPOSES.flatMap((starter): string[] => [...starter.examples]);
    expect(ids(prompts.filter(({ text }) => examples.includes(text)))).toEqual([]);
  });

  it.each([
    ["email addresses", /@/],
    ["links", /https?:|www\.|\b[a-z0-9-]+\.(com|org|net|io|eu|de|fr|uk)\b/i],
    ["phone numbers", /(?:\+|\b00?)\d(?:[ ()/.-]*\d){6,}/],
  ])("have no %s", (_, pattern) => {
    expect(ids(prompts.filter(({ text }) => pattern.test(text)))).toEqual([]);
  });
});
