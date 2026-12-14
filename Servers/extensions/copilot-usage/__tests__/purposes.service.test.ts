const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
}));
// Role 1 is the built-in Admin, 7 a custom role that holds organization.admin, 2 a Reviewer.
jest.mock("../../../utils/roleMap", () => ({
  getRoleById: async (id: number) => ({ id, name: `role ${id}`, organizationId: null }),
}));
jest.mock("../../../utils/rolePermissions.utils", () => ({
  roleInfoHasPermission: async (_org: number, role: { id: number }, key: string) =>
    key === "organization.admin" && [1, 7].includes(role.id),
}));

import { getTranslator } from "../../../utils/i18n.utils";
import { CopilotUsageError } from "../copilotUsage.errors";
import {
  createPurpose,
  deletePurpose,
  getPurposesOverview,
  listPurposes,
  updatePurpose,
} from "../purposes.service";
import { STARTER_PURPOSES } from "../starterPurposes";

type Values = Record<string, any>;

const ROW: Values = {
  id: 5,
  name: "Ranking applicants",
  description: "Comparing applicants",
  examples: ["Rank these CVs"],
  rule: "needs_approval",
  enabled: false,
  owner_id: 3,
  owner_name: "Ada",
  owner_surname: "L",
  owner_eligible: true,
  policy_id: 9,
  policy_title: "Hiring policy",
};
const FIELDS = ["name", "description", "examples", "rule", "enabled", "owner_id", "policy_id"];

/** The stored purpose; inserts and updates change it, so checks of the saved state see them. */
let row: Values | null;

beforeEach(() => {
  jest.resetAllMocks();
  row = { ...ROW };
  mockQuery.mockImplementation(async (sql: string, options: { replacements: Values }) => {
    const values = options.replacements;
    if (/SELECT DISTINCT role_id/.test(sql))
      return [{ role_id: 1 }, { role_id: 2 }, { role_id: 7 }];
    if (/FOR KEY SHARE/.test(sql)) {
      return values.id === (/policy_manager/.test(sql) ? 9 : 3) ? [{ id: values.id }] : [];
    }
    if (/INSERT INTO copilot_usage_purposes|UPDATE copilot_usage_purposes/.test(sql)) {
      const sent = Object.fromEntries(FIELDS.filter((f) => f in values).map((f) => [f, values[f]]));
      row = { ...(row ?? ROW), ...sent };
      row.owner_eligible = row.owner_id !== null;
      return [[{ id: 5 }], 1];
    }
    if (/count\(\*\)/.test(sql)) return [{ total: 1 }];
    if (/FROM copilot_usage_purposes/.test(sql)) return row ? [row] : [];
    return [[], 0];
  });
});

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}
const written = (): Values => {
  const call = mockQuery.mock.calls.find(([sql]) =>
    /^\s*(INSERT INTO|UPDATE) copilot_usage_purposes/.test(sql),
  );
  return call?.[1].replacements;
};

const INVALID: Array<[unknown, string]> = [
  [{ name: "" }, "invalid_purpose"],
  [{ name: "  " }, "invalid_purpose"],
  [{ name: "x".repeat(121) }, "invalid_purpose"],
  [{ name: 5 }, "invalid_purpose"],
  [{ name: null }, "invalid_purpose"],
  [{ name: "a\u0000b" }, "invalid_purpose"],
  [{ description: "a\u0000b" }, "invalid_purpose"],
  [{ examples: ["fine", "a\u0000b"] }, "invalid_purpose"],
  [{ description: "x".repeat(1001) }, "invalid_purpose"],
  [{ description: null }, "invalid_purpose"],
  [{ examples: "Rank these" }, "invalid_purpose"],
  [{ examples: [5] }, "invalid_purpose"],
  [{ examples: ["x".repeat(501)] }, "invalid_purpose"],
  [{ examples: ["1", "2", "3", "4", "5", "6"] }, "invalid_purpose"],
  [{ rule: "allowed" }, "invalid_purpose"],
  [{ rule: ["prohibited"] }, "invalid_purpose"],
  [{ enabled: "true" }, "invalid_purpose"],
  [{ enabled: null }, "invalid_purpose"],
  [{ owner_id: "3" }, "invalid_owner"],
  [{ owner_id: 0 }, "invalid_owner"],
  [{ owner_id: 2 ** 31 }, "invalid_owner"],
  [{ policy_id: 1.5 }, "invalid_policy"],
  [{ policy_id: true }, "invalid_policy"],
  [{ organization_id: 2 }, "invalid_purpose"],
  [{ constructor: 1 }, "invalid_purpose"],
  [JSON.parse('{"__proto__": 1}'), "invalid_purpose"],
];

describe("validation", () => {
  it.each(INVALID)(
    "a new purpose refuses %j with 400 %s and touches nothing",
    async (bad, code) => {
      const input = Object.defineProperties(
        { name: "Fine" },
        Object.getOwnPropertyDescriptors(bad as object),
      );
      expect(await failure(createPurpose(1, input))).toMatchObject({ status: 400, code });
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );

  it.each(INVALID)("a change refuses %j with 400 %s and touches nothing", async (bad, code) => {
    expect(await failure(updatePurpose(1, 5, bad))).toMatchObject({ status: 400, code });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([null, undefined, [], "name", {}])("refuses %j as a whole", async (input) => {
    expect((await failure(createPurpose(1, input))).code).toBe("invalid_purpose");
    expect((await failure(updatePurpose(1, 5, input))).code).toBe("invalid_purpose");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("needs a name only for a new purpose", async () => {
    expect((await failure(createPurpose(1, { description: "x" }))).code).toBe("invalid_purpose");
    await expect(updatePurpose(1, 5, { description: "x" })).resolves.toBeDefined();
  });

  it("accepts every field at its limit", async () => {
    const input = {
      name: "x".repeat(120),
      description: "x".repeat(1000),
      examples: Array.from({ length: 5 }, (_, i) => `${i}`.repeat(500)),
      rule: "prohibited",
      owner_id: 3,
      policy_id: 9,
      enabled: true,
    };
    await createPurpose(1, input);
    expect(written()).toEqual({ orgId: 1, starterKey: null, ...input });
  });

  it("trims texts and drops blank examples before it counts them", async () => {
    await createPurpose(1, {
      name: "  Grading  ",
      description: " Marks \n",
      examples: ["", " a ", "b", "  ", "c", "d", "e"],
    });
    expect(written()).toMatchObject({
      name: "Grading",
      description: "Marks",
      examples: ["a", "b", "c", "d", "e"],
    });
  });

  it("fills in what a new purpose leaves out", async () => {
    await createPurpose(1, { name: "Grading" });
    expect(written()).toEqual({
      orgId: 1,
      starterKey: null,
      name: "Grading",
      description: "",
      examples: [],
      rule: "needs_approval",
      owner_id: null,
      policy_id: null,
      enabled: false,
    });
  });
});

describe("changing a purpose", () => {
  it("writes only what is sent and answers before and after", async () => {
    const { before, after } = await updatePurpose(1, 5, { enabled: true });
    expect(written()).toEqual({ orgId: 1, id: 5, enabled: true });
    expect(before.enabled).toBe(false);
    expect(after).toEqual({ ...before, enabled: true });
  });

  it.each([0, -1, 1.5, NaN, 2 ** 31])("is 404 for the id %p without asking", async (id) => {
    for (const work of [updatePurpose(1, id, { enabled: false }), deletePurpose(1, id)]) {
      expect(await failure(work)).toMatchObject({ status: 404, code: "purpose_not_found" });
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("turning a purpose on", () => {
  it("needs a description", async () => {
    expect((await failure(createPurpose(1, { name: "A", owner_id: 3, enabled: true }))).code).toBe(
      "invalid_purpose",
    );
    row = { ...ROW, description: "" };
    expect((await failure(updatePurpose(1, 5, { enabled: true }))).code).toBe("invalid_purpose");
  });

  it("needs an owner", async () => {
    const input = { name: "A", description: "B", enabled: true };
    expect(await failure(createPurpose(1, input))).toMatchObject({
      status: 400,
      code: "owner_required",
    });
    row = { ...ROW, owner_id: null, owner_eligible: false };
    expect((await failure(updatePurpose(1, 5, { enabled: true }))).code).toBe("owner_required");
  });

  it("works when the owner and the description come with it", async () => {
    row = { ...ROW, owner_id: null, owner_eligible: false, description: "" };
    const { after } = await updatePurpose(1, 5, { enabled: true, owner_id: 3, description: "B" });
    expect(after.enabled).toBe(true);
  });
});

describe("a purpose that is on", () => {
  it("cannot lose its description or its owner by a change", async () => {
    row = { ...ROW, enabled: true };
    expect((await failure(updatePurpose(1, 5, { description: " " }))).code).toBe("invalid_purpose");
    row = { ...ROW, enabled: true };
    expect((await failure(updatePurpose(1, 5, { owner_id: null }))).code).toBe("owner_required");
  });
});

describe("listPurposes", () => {
  it("answers no owner and no policy when they are gone", async () => {
    row = {
      ...ROW,
      owner_id: null,
      owner_name: null,
      owner_surname: null,
      owner_eligible: false,
      policy_id: null,
      policy_title: null,
    };
    expect(await listPurposes(1)).toEqual([
      {
        id: 5,
        name: "Ranking applicants",
        description: "Comparing applicants",
        examples: ["Rank these CVs"],
        rule: "needs_approval",
        enabled: false,
        owner: null,
        owner_needed: true,
        policy: null,
      },
    ]);
  });

  it("counts a role by its organization.admin permission, not by its name", async () => {
    await listPurposes(1);
    const [, options] = mockQuery.mock.calls.find(([sql]) =>
      /FROM copilot_usage_purposes/.test(sql),
    ) as [string, { replacements: Values }];
    expect(options.replacements.adminRoleIds).toEqual([1, 7]);
  });
});

describe("getPurposesOverview", () => {
  it("reads the Admin roles once, for the purposes and for the owners", async () => {
    await getPurposesOverview(1, { userId: 9, role: "Admin" });
    const asked = mockQuery.mock.calls.filter(([sql]) => /SELECT DISTINCT role_id/.test(sql));
    expect(asked).toHaveLength(1);
    const used = mockQuery.mock.calls.filter(([sql]) => /:adminRoleIds/.test(sql));
    expect(used.map(([, options]) => options.replacements.adminRoleIds)).toEqual([
      [1, 7],
      [1, 7],
    ]);
  });
});

describe("the starter list", () => {
  it("has the six purposes, each with its own key", () => {
    expect(new Set(STARTER_PURPOSES.map((starter) => starter.key)).size).toBe(6);
  });

  it.each(["en", "de", "fr"])("can be stored and is translated in %s", async (lang) => {
    const t = getTranslator(lang as never);
    for (const { name, description, examples } of STARTER_PURPOSES) {
      const texts = [name, description, ...examples];
      for (const text of texts) if (lang !== "en") expect(t(text)).not.toBe(text);
      mockQuery.mockClear();
      const input = {
        name: t(name),
        description: t(description),
        examples: examples.map((example) => t(example)),
      };
      await createPurpose(1, input);
      expect(written()).toMatchObject(input);
    }
  });
});
