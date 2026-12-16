jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { getTranslator } from "../../../utils/i18n.utils";
import logger from "../../../utils/logger/fileLogger";
import { type CliDeps, main } from "../eval/cli";
import { isHeldBack, isRealCase, loadPromptSet, type EvalConversation } from "../eval/promptSet";
import { PROMPT_HEAD_CHARS } from "../copilotUsage.constants";
import { STARTER_PURPOSES } from "../starterPurposes";

const KEY = "sk-secret-of-the-user";
const ENV = {
  COPILOT_USAGE_EVAL_PROVIDER: "OpenAI",
  COPILOT_USAGE_EVAL_MODEL: "some-model",
  COPILOT_USAGE_EVAL_KEY: KEY,
};
const set = loadPromptSet();
/** A long prompt reaches the model without its middle, so prompts are matched by their start. */
const start = (text: string) => text.slice(0, PROMPT_HEAD_CHARS);
const byStart = new Map(
  set.flatMap((c) => c.prompts).map((prompt) => [start(prompt.text), prompt]),
);
const promptCount = (list: EvalConversation[]) => list.flatMap((c) => c.prompts).length;

interface Asked {
  purposes: Array<{ id: number; name: string; description: string; examples: string[] }>;
  context: string[];
  prompts: Array<{ position: number; text: string }>;
}
function askedIn(prompt: string): Asked {
  const block = (tag: string) =>
    JSON.parse(new RegExp(`<${tag}-[0-9a-f]+>\\n(.*)\\n</${tag}-[0-9a-f]+>`, "s").exec(prompt)![1]);
  return { purposes: block("purposes"), ...block("prompts") };
}

type Answer = Record<string, unknown>;
/** Answers every prompt by its label, or as `change` says. */
function labelModel(change: (answer: Answer, text: string) => Answer = (answer) => answer) {
  const asked: Asked[] = [];
  const generate = jest.fn(async (params: any) => {
    const now = askedIn(params.prompt);
    asked.push(now);
    const answers = now.prompts.map(({ position, text }) => {
      const label = byStart.get(start(text))!;
      const index = STARTER_PURPOSES.findIndex(({ key }) => key === label.purpose);
      return change(
        {
          position,
          purpose_id: index < 0 ? null : now.purposes[index].id,
          clear: true,
          about_real_people: label.about_real_people,
          reason: index < 0 ? "not_about_purpose" : "asks_for_decision",
        },
        text,
      );
    });
    return { object: { answers } } as any;
  });
  return { generate, asked };
}

async function run(argv: string[], deps: CliDeps = {}) {
  const lines: string[] = [];
  const createModel = jest.fn(async () => ({}));
  const code = await main(argv, {
    env: ENV,
    createModel,
    generate: labelModel().generate,
    out: (text) => void lines.push(text),
    err: (text) => void lines.push(text),
    ...deps,
  });
  return { code, createModel, output: lines.join("\n") };
}
const callsIn = (output: string) =>
  /at least (\d+) and at most (\d+) model calls/.exec(output)!.slice(1).map(Number);

/** Nothing printed or logged may hold a prompt, the key or what the model said. */
function expectPrivate(output: string) {
  const logged = JSON.stringify(
    [logger.info, logger.warn, logger.error, logger.debug].map(
      (log) => (log as jest.Mock).mock.calls,
    ),
  );
  for (const text of [output, logged]) {
    expect(text).not.toContain(KEY);
    for (const prompt of byStart.keys()) {
      if (prompt.length > 12) expect(text).not.toContain(prompt.slice(0, 60));
    }
  }
}

beforeEach(() => jest.clearAllMocks());

describe("without all three variables", () => {
  it("says what it would do and how many calls that takes, and exits 2", async () => {
    const generate = jest.fn();
    const { code, output, createModel } = await run([], { env: {}, generate });
    expect(code).toBe(2);
    expect(output).toContain(`${set.length} conversations with ${promptCount(set)} prompts`);
    expect(callsIn(output)).toEqual([set.length, 2 * set.length]);
    for (const name of Object.keys(ENV)) expect(output).toContain(name);
    expect(output).toContain("Not measured");
    expect(generate).not.toHaveBeenCalled();
    expect(createModel).not.toHaveBeenCalled();
  });

  it.each(Object.keys(ENV))(
    "names only %s when only that one is missing or blank",
    async (name) => {
      const { code, output } = await run([], { env: { ...ENV, [name]: " " } });
      expect(code).toBe(2);
      for (const other of Object.keys(ENV)) expect(output.includes(other)).toBe(other === name);
      expectPrivate(output);
    },
  );
});

describe("arguments it cannot use", () => {
  it.each([
    [["--language", "es"], "--language must be one of: en, de, fr"],
    [["--language"], "--language needs a value"],
    [["--limit", "0"], "--limit must be a whole number above 0"],
    [["--limit", "2.5"], "--limit must be a whole number above 0"],
    [["--limit", "--language"], "--limit needs a value"],
    [["--all"], "Unknown option\n"],
  ])("%j", async (argv, message) => {
    const { code, output, createModel } = await run(argv);
    expect(code).toBe(2);
    expect(output).toContain(message);
    expect(createModel).not.toHaveBeenCalled();
  });

  it.each([
    [[KEY]],
    [["--key", KEY]],
    [[`--key=${KEY}`]],
    [["--language", KEY]],
    [["--limit", KEY]],
  ])("does not repeat a value, which may be the key (case %#)", async (argv) => {
    const { code, output } = await run(argv);
    expect(code).toBe(2);
    expect(output).not.toContain(KEY);
  });

  it.each(["Custom", "openai", KEY])(
    "a provider it cannot call, without repeating it",
    async (p) => {
      const env = { ...ENV, COPILOT_USAGE_EVAL_PROVIDER: p };
      const { code, output, createModel } = await run([], { env });
      expect(code).toBe(2);
      expect(output).toContain("COPILOT_USAGE_EVAL_PROVIDER must be one of: Anthropic, OpenAI");
      expect(output).not.toContain(p);
      expect(createModel).not.toHaveBeenCalled();
    },
  );
});

describe("a full run", () => {
  it("exits 0 when the model answers as labelled, with the fewest calls it announced", async () => {
    const { generate } = labelModel();
    const { code, output, createModel } = await run([], { generate });
    expect(code).toBe(0);
    expect(createModel).toHaveBeenCalledWith({
      name: "OpenAI",
      key: KEY,
      model: "some-model",
      url: "https://api.openai.com/v1/",
    });
    expect(generate).toHaveBeenCalledTimes(callsIn(output)[0]);
    expect(output).toMatch(/held-back part +100\.0% \(\d+\/\d+\)/i);
    expect(output).toContain("Both targets met on the held-back part");
    expect(sequelize.query).not.toHaveBeenCalled();
    expectPrivate(output);
  });

  it("announces the calls before the first one", async () => {
    const lines: string[] = [];
    let before = "";
    const { generate } = labelModel();
    await main(["--limit", "1"], {
      env: ENV,
      createModel: async () => ({}),
      out: (text) => void lines.push(text),
      generate: (params) => {
        before ||= lines.join("\n");
        return generate(params);
      },
    });
    expect(callsIn(before)).toEqual([1, 2]);
  });

  it("gives the purposes in the language of the prompts and each conversation alone", async () => {
    const { generate, asked } = labelModel();
    await run([], { generate });
    asked.forEach(({ purposes, context, prompts }, i) => {
      const t = getTranslator(set[i].language);
      expect(purposes.map(({ name }) => name)).toEqual(STARTER_PURPOSES.map(({ name }) => t(name)));
      expect(purposes[0].description).toBe(t(STARTER_PURPOSES[0].description));
      expect(purposes[5].examples).toEqual(STARTER_PURPOSES[5].examples.map((text) => t(text)));
      expect(context).toEqual([]);
      expect(prompts.map(({ text }) => start(text))).toEqual(
        set[i].prompts.map(({ text }) => start(text)),
      );
    });
  });

  it("exits 1 when the held-back part misses, and names only prompts of the open part", async () => {
    const { generate } = labelModel((answer) => ({ ...answer, clear: false }));
    const { code, output } = await run([], { generate });
    expect(code).toBe(1);
    expect(output).toContain("Missed on the held-back part");
    const named = new Set(output.match(/\b(?:en|de|fr)-\d{3}\.\d\b/g));
    const real = (heldBack: boolean) =>
      set
        .filter((c) => isHeldBack(c.id) === heldBack)
        .flatMap((c) => c.prompts.flatMap((p, i) => (isRealCase(p) ? [`${c.id}.${i + 1}`] : [])));
    expect([...named].sort()).toEqual(real(false).sort());
    expectPrivate(output);
  });

  it("says beside the verdict how many held-back prompts were not checked", async () => {
    const heldBack = set.filter((c) => isHeldBack(c.id));
    const failing = new Set(
      [heldBack[5], heldBack[9]].flatMap((c) => c.prompts.map((p) => p.text)),
    );
    const { generate } = labelModel();
    const { code, output } = await run([], {
      generate: async (params) => {
        const { prompts } = askedIn(String(params.prompt));
        if (prompts.some(({ text }) => failing.has(text))) throw new Error(prompts[0].text);
        return generate(params);
      },
    });
    expect(code).toBe(0);
    expect(output).toContain(
      `Both targets met on the held-back part. ${failing.size} of its ${promptCount(heldBack)} prompts were not checked; real cases among them count as not found.`,
    );
    expectPrivate(output);
  });

  it("gives no hint when nearly everything was checked", async () => {
    expect((await run([])).output).not.toContain("code fence");
  });
});

describe("a run that measures nothing", () => {
  const failing = () =>
    jest.fn(async () => {
      throw new Error(`401 for ${KEY}: ${set[0].prompts[0].text}`);
    });

  it("stops after 5 conversations without an answer, judges nothing and exits 2", async () => {
    const generate = failing();
    const { code, output } = await run([], { generate });
    expect(code).toBe(2);
    expect(generate).toHaveBeenCalledTimes(10);
    expect(output).toContain("Not measured: none of the first 5 conversations got a usable answer");
    expect(output).toMatch(/wrong key or model name.*code fence/i);
    expect(output).not.toMatch(/missed|targets met|%.*\(0/i);
    expect(logger.warn).toHaveBeenCalledWith(
      "copilot usage recognition: model call failed: provider_error",
    );
    expectPrivate(output);
  });

  it("says the same for a run too short to stop early", async () => {
    const generate = failing();
    const { code, output } = await run(["--limit", "3"], { generate });
    expect(code).toBe(2);
    expect(generate).toHaveBeenCalledTimes(6);
    expect(output).toContain("Not measured: none of the 3 conversations got a usable answer");
    expect(output).not.toContain("Real cases found");
  });

  it.each([[[]], [["--language", "de"]]])(
    "judges nothing when only open prompts were answered (%j)",
    async (argv) => {
      const heldBack = new Set(
        set.filter((c) => isHeldBack(c.id)).flatMap((c) => c.prompts.map((p) => start(p.text))),
      );
      const { generate } = labelModel();
      const { code, output } = await run(argv, {
        generate: async (params) => {
          const { prompts } = askedIn(String(params.prompt));
          if (prompts.some(({ text }) => heldBack.has(start(text)))) throw new Error("busy");
          return generate(params);
        },
      });
      expect(code).toBe(2);
      expect(output).toContain("Not measured: none of the held-back prompts was checked");
      expect(output).not.toMatch(/missed|targets met|real cases found +not/i);
      expectPrivate(output);
    },
  );

  it("goes on when one of the first 5 conversations got an answer", async () => {
    const { generate: answer } = labelModel();
    let calls = 0;
    const generate = jest.fn(async (params: any) => {
      calls += 1;
      if (calls <= 8) throw new Error("busy");
      return answer(params);
    });
    const { output } = await run([], { generate });
    expect(generate).toHaveBeenCalledTimes(set.length + 4);
    expect(output).not.toContain("Not measured");
  });
});

describe("a smaller run", () => {
  it("judges one language by its own held-back part", async () => {
    const { generate, asked } = labelModel();
    const { code, output } = await run(["--language", "de"], { generate });
    expect(code).toBe(0);
    expect(asked).toHaveLength(set.filter(({ language }) => language === "de").length);
    expect(output).not.toMatch(/^ +(en|fr) /m);
  });

  it("spreads --limit over the kinds and languages, and does not judge the targets", async () => {
    const { generate, asked } = labelModel();
    const { code, output } = await run(["--limit", "18"], { generate });
    expect(code).toBe(2);
    expect(output).toContain("Partial run: the targets are not judged");
    expect(output).not.toContain("Both targets met");
    const firstTexts = asked.map(({ prompts }) => prompts[0].text);
    const picked = set.filter((c) => firstTexts.includes(c.prompts[0].text));
    const count = (values: string[]) =>
      [...new Set(values)].map((value) => values.filter((other) => other === value).length);
    expect(count(picked.map(({ kind }) => kind))).toEqual([3, 3, 3, 3, 3, 3]);
    expect(count(picked.map(({ language }) => language))).toEqual([6, 6, 6]);
  });

  it("is a full run when the limit covers everything", async () => {
    expect((await run(["--limit", "1000"])).code).toBe(0);
  });
});
