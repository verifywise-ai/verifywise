const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: { query: (...args: unknown[]) => mockQuery(...args) },
}));

import type { Transaction } from "sequelize";
import { closeFindingsOfPurpose, storeOccurrences, type NewOccurrence } from "../findings.service";
import { addApproved } from "../stats.service";

const transaction = { id: "step" } as unknown as Transaction;
const occurrence = (interactionId: string, occurredAt: string): NewOccurrence => ({
  purposeId: 5,
  purposeName: "Screening",
  rule: "prohibited",
  personId: 7,
  groupId: "cccccccc-0000-4000-8000-000000000001",
  teamName: "One",
  interactionId,
  occurredAt: new Date(occurredAt),
  appClass: "Word",
  certainty: "likely",
  reasonCode: "states_purpose",
});

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue([[], 0]);
});

it("an empty list writes nothing", async () => {
  await storeOccurrences(1, [], transaction);
  await addApproved(1, [], transaction);
  expect(mockQuery).not.toHaveBeenCalled();
});

it("runs every statement in the caller's transaction and for one organization", async () => {
  await storeOccurrences(1, [occurrence("a", "2026-03-10T10:00:00Z")], transaction);
  await closeFindingsOfPurpose(1, 5, transaction);
  expect(mockQuery.mock.calls.length).toBeGreaterThan(1);
  for (const [sql, options] of mockQuery.mock.calls) {
    expect(sql).toContain("organization_id");
    expect(options).toMatchObject({ transaction, replacements: { orgId: 1 } });
  }
});

it("never gives the database an interaction id in the clear", async () => {
  await storeOccurrences(1, [occurrence("secret-id", "2026-03-10T10:00:00Z")], transaction);
  const sent = JSON.stringify(mockQuery.mock.calls);
  expect(sent).toContain("Screening");
  expect(sent).not.toContain("secret-id");
});

it("uses few statements, however many prompts there are", async () => {
  const many = Array.from({ length: 100 }, (_, i) => occurrence(`id-${i}`, "2026-03-10T10:00:00Z"));
  await storeOccurrences(1, many, transaction);
  expect(mockQuery.mock.calls.length).toBeLessThan(5);
});
