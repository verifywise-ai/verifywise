import {
  findingVersion as versionOf,
  interactionHash as hashInteraction,
  personHash as hashPerson,
} from "../hash";

const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
const USER = "bbbbbbbb-2222-4222-8222-222222222222";

describe("copilot usage hashes", () => {
  const KEY = "test-hash-key";
  const personHash = (tenantId: string, userId: string) => hashPerson(KEY, tenantId, userId);
  const interactionHash = (tenantId: string, userId: string, id: string) =>
    hashInteraction(KEY, tenantId, userId, id);
  const findingVersion = (orgId: number, findingId: number, count: number) =>
    versionOf(KEY, orgId, findingId, count);

  it("keeps the values the environment key gave before the key became per organization", () => {
    // Computed with the former hash.ts, which read COPILOT_USAGE_HASH_KEY="test-hash-key".
    expect(personHash(TENANT, USER)).toBe(
      "d8b92db5951ef46b6598293460251741667cf248d5fc009a602652dfa2c3e686",
    );
    expect(interactionHash(TENANT, USER, "x1")).toBe(
      "4bd8a328249a6f47eaaaa3656edcb8686c2f3bd0fd06b5fbdfb888e231125143",
    );
    expect(findingVersion(1, 2, 3)).toBe(
      "9dea394da91dd8c7592642aa256412f411c5ab6b339a732dd03dbde0df598667",
    );
  });

  it("is 64 lower-case hex characters and stable", () => {
    const hash = personHash(TENANT, USER);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(personHash(TENANT, USER)).toBe(hash);
    expect(interactionHash(TENANT, USER, "x1")).toBe(interactionHash(TENANT, USER, "x1"));
  });

  it("differs by tenant, user, interaction id and kind", () => {
    const other = "cccccccc-3333-4333-8333-333333333333";
    const person = personHash(TENANT, USER);
    expect(personHash(other, USER)).not.toBe(person);
    expect(personHash(TENANT, other)).not.toBe(person);
    const interaction = interactionHash(TENANT, USER, "x1");
    expect(interactionHash(other, USER, "x1")).not.toBe(interaction);
    expect(interactionHash(TENANT, other, "x1")).not.toBe(interaction);
    expect(interactionHash(TENANT, USER, "x2")).not.toBe(interaction);
    expect(interaction).not.toBe(person);
    // The same words in the other kind do not collide.
    expect(interactionHash(TENANT, USER, "")).not.toBe(person);
  });

  it("gives a finding another version for each organization, finding and number of prompts", () => {
    const version = findingVersion(1, 2, 3);
    expect(version).toMatch(/^[0-9a-f]{64}$/);
    expect(findingVersion(1, 2, 3)).toBe(version);
    for (const other of [
      findingVersion(9, 2, 3),
      findingVersion(1, 9, 3),
      findingVersion(1, 2, 4),
    ]) {
      expect(other).not.toBe(version);
    }
  });

  it("does not let the parts run together", () => {
    expect(personHash("a", "bc")).not.toBe(personHash("ab", "c"));
    expect(interactionHash("a", "b", "cd")).not.toBe(interactionHash("a", "bc", "d"));
    expect(interactionHash("ab", "c", "d")).not.toBe(interactionHash("a", "bc", "d"));
  });

  it("ignores capitals in tenant and user ids, not in interaction ids", () => {
    expect(personHash(TENANT.toUpperCase(), USER.toUpperCase())).toBe(personHash(TENANT, USER));
    expect(interactionHash(TENANT.toUpperCase(), USER.toUpperCase(), "x1")).toBe(
      interactionHash(TENANT, USER, "x1"),
    );
    expect(interactionHash(TENANT, USER, "AbC")).not.toBe(interactionHash(TENANT, USER, "abc"));
  });

  it("same inputs and key give the same hash; another key gives another hash", () => {
    expect(hashPerson("key-a", TENANT, USER)).toBe(hashPerson("key-a", TENANT, USER));
    expect(hashPerson("key-b", TENANT, USER)).not.toBe(hashPerson("key-a", TENANT, USER));
    expect(hashInteraction("key-b", TENANT, USER, "x")).not.toBe(
      hashInteraction("key-a", TENANT, USER, "x"),
    );
    expect(versionOf("key-b", 1, 2, 3)).not.toBe(versionOf("key-a", 1, 2, 3));
  });

  it("does not read the environment", () => {
    const saved = process.env.COPILOT_USAGE_HASH_KEY;
    try {
      process.env.COPILOT_USAGE_HASH_KEY = "another-key";
      expect(personHash(TENANT, USER)).toBe(hashPerson(KEY, TENANT, USER));
      delete process.env.COPILOT_USAGE_HASH_KEY;
      expect(() => personHash(TENANT, USER)).not.toThrow();
    } finally {
      if (saved === undefined) delete process.env.COPILOT_USAGE_HASH_KEY;
      else process.env.COPILOT_USAGE_HASH_KEY = saved;
    }
  });

  it.each(["", "   "])("throws without a key (%p)", (key) => {
    expect(() => hashPerson(key, TENANT, USER)).toThrow("The Copilot usage hash key is not set");
    expect(() => hashInteraction(key, TENANT, USER, "x")).toThrow(/hash key is not set/);
  });
});
