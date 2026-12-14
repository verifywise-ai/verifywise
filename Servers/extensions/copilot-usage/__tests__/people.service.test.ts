jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { assignTeams, periodOf, type PersonToRead } from "../people.service";
import type { Team } from "../teams.service";

const team = (id: number): Team => ({
  id,
  group_id: `cccccccc-0000-4000-8000-${String(id).padStart(12, "0")}`,
  name: `Team ${id}`,
  position: id,
});
const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "aaaaaaaa-0000-4000-8000-00000000000b";
const C = "aaaaaaaa-0000-4000-8000-00000000000c";

describe("assignTeams", () => {
  it("counts somebody in two groups in the first one only", () => {
    const [first, second] = [team(2), team(1)];
    const { teamOf, sizes, unread } = assignTeams([
      { team: first, userIds: [A, B] },
      { team: second, userIds: [B, C] },
    ]);
    expect([...teamOf]).toEqual([
      [A, first],
      [B, first],
      [C, second],
    ]);
    expect([...sizes]).toEqual([
      [first.id, 2],
      [second.id, 1],
    ]);
    expect(unread.size).toBe(0);
  });

  it("counts an id that comes twice, in either case, once", () => {
    const { teamOf, sizes } = assignTeams([{ team: team(1), userIds: [A, A.toUpperCase()] }]);
    expect([...teamOf.keys()]).toEqual([A]);
    expect(sizes.get(1)).toBe(1);
  });

  it("gives a group that was not found no size, and an empty group a size of 0", () => {
    const { teamOf, sizes, unread } = assignTeams([
      { team: team(1), userIds: null },
      { team: team(2), userIds: [] },
    ]);
    expect(teamOf.size).toBe(0);
    expect([...sizes]).toEqual([[2, 0]]);
    expect([...unread]).toEqual([team(1).group_id]);
  });
});

describe("periodOf", () => {
  const now = new Date("2026-03-20T12:00:00Z");
  const long = new Date("2026-01-01T00:00:00Z");
  const person = (dates: Partial<PersonToRead>): PersonToRead => ({
    id: 1,
    userId: A,
    groupId: team(1).group_id,
    teamName: "Team 1",
    coveredSince: long,
    watermark: long,
    ...dates,
  });

  it.each([
    [
      "24 hours before the watermark",
      { watermark: new Date("2026-03-19T10:00:00Z") },
      long,
      "2026-03-18T10:00:00.000Z",
    ],
    [
      "the time the person was first covered",
      {
        watermark: new Date("2026-03-19T10:00:00Z"),
        coveredSince: new Date("2026-03-19T09:00:00Z"),
      },
      long,
      "2026-03-19T09:00:00.000Z",
    ],
    [
      "the time the extension was turned on",
      {
        watermark: new Date("2026-03-09T10:00:00Z"),
        coveredSince: new Date("2026-03-01T00:00:00Z"),
      },
      new Date("2026-03-20T08:00:00Z"),
      "2026-03-20T08:00:00.000Z",
    ],
  ])("starts at %s when that is the latest", (_label, dates, enabledAt, from) => {
    expect(periodOf({ person: person(dates), enabledAt, now })).toEqual({
      from: new Date(from),
      to: now,
    });
  });

  it.each([
    ["the watermark", { watermark: new Date("2026-03-25T00:00:00Z") }, long],
    ["the first covered time", { coveredSince: new Date("2026-03-25T00:00:00Z") }, long],
    ["the enablement", {}, new Date("2026-03-25T00:00:00Z")],
  ])("never starts after it ends, with %s in the future", (_label, dates, enabledAt) => {
    expect(periodOf({ person: person(dates), enabledAt, now })).toEqual({ from: now, to: now });
  });
});
