import { findingVersion, interactionHash, personHash } from "../hash";

const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
const USER = "bbbbbbbb-2222-4222-8222-222222222222";

describe("copilot usage hashes", () => {
  const saved = process.env.COPILOT_USAGE_HASH_KEY;
  beforeEach(() => {
    process.env.COPILOT_USAGE_HASH_KEY = "test-hash-key";
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.COPILOT_USAGE_HASH_KEY;
    else process.env.COPILOT_USAGE_HASH_KEY = saved;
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

  it("depends on the key", () => {
    const first = personHash(TENANT, USER);
    process.env.COPILOT_USAGE_HASH_KEY = "another-key";
    expect(personHash(TENANT, USER)).not.toBe(first);
  });

  it.each(["", "   ", undefined])("throws without a key (%p)", (key) => {
    if (key === undefined) delete process.env.COPILOT_USAGE_HASH_KEY;
    else process.env.COPILOT_USAGE_HASH_KEY = key;
    expect(() => personHash(TENANT, USER)).toThrow("The Copilot usage hash key is not set");
    expect(() => interactionHash(TENANT, USER, "x")).toThrow(/hash key is not set/);
  });
});
