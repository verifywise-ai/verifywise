import type { CopilotUsagePeriod } from "../../../../application/repository/copilotUsage.repository";
import { copilotAppName, countByTime, countNames } from "../copilotReport";

const t = (key: string) => key;

describe("copilotReport", () => {
  it("names the app from the end of Microsoft's class", () => {
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.BizChat", t)).toBe("Copilot Chat");
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.Word", t)).toBe("Word");
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.Teams", t)).toBe("Microsoft Teams");
    expect(copilotAppName("Newcomer", t)).toBe("Newcomer");
    expect(copilotAppName("", t)).toBe("Other");
  });

  it("counts names, most first, and keeps the ones asked for at zero", () => {
    expect(countNames(["b", "a", "a"], ["c"])).toEqual([
      { name: "a", count: 2 },
      { name: "b", count: 1 },
      { name: "c", count: 0 },
    ]);
  });
});

/** A report of prompts typed at `times`, read at `to`. */
const reportOf = (
  period: CopilotUsagePeriod,
  from: string | Date,
  to: string | Date,
  times: Date[],
) => ({
  period,
  from: new Date(from).toISOString(),
  to: new Date(to).toISOString(),
  activity: times.map((time) => ({ created_at: time.toISOString(), app_class: "x", team: null })),
});
const total = (bars: Array<{ count: number }>) => bars.reduce((sum, { count }) => sum + count, 0);

describe("countByTime, in the time zone of the test run", () => {
  it("counts per hour over 24 hours, from the hour the period starts in", () => {
    const to = new Date(2026, 5, 10, 9, 20);
    const from = new Date(2026, 5, 9, 9, 20);
    const bars = countByTime(
      reportOf("24h", from, to, [
        new Date(2026, 5, 9, 9, 21),
        new Date(2026, 5, 9, 9, 59, 59, 999),
        new Date(2026, 5, 9, 10, 0),
        new Date(2026, 5, 10, 9, 19),
      ]),
    );
    expect(bars).toHaveLength(25);
    expect(bars[0]).toEqual({ date: new Date(2026, 5, 9, 9), count: 2 });
    expect(bars[1]).toEqual({ date: new Date(2026, 5, 9, 10), count: 1 });
    expect(bars[2]).toEqual({ date: new Date(2026, 5, 9, 11), count: 0 });
    expect(bars[24]).toEqual({ date: new Date(2026, 5, 10, 9), count: 1 });
    expect(total(bars)).toBe(4);
  });

  it.each([
    ["7d", 7],
    ["30d", 30],
  ] as const)("counts local calendar days for %s, including empty ones", (period, days) => {
    const bars = countByTime(
      reportOf(period, new Date(2026, 7, 5 - days, 9), new Date(2026, 7, 5, 9), [
        new Date(2026, 7, 5 - days, 9, 1),
        new Date(2026, 6, 31, 23, 59),
        new Date(2026, 7, 1, 0, 0),
        new Date(2026, 7, 5, 8),
      ]),
    );
    expect(bars.map(({ date }) => date)).toEqual(
      Array.from({ length: days + 1 }, (_, i) => new Date(2026, 7, 5 - days + i)),
    );
    const counted = bars.filter(({ count }) => count > 0);
    expect(counted.map(({ date, count }) => [date.getDate(), count])).toEqual([
      [new Date(2026, 7, 5 - days).getDate(), 1],
      [31, 1],
      [1, 1],
      [5, 1],
    ]);
  });

  it("counts all time per month, from the month of the oldest prompt to now", () => {
    const bars = countByTime(
      reportOf("all", "2023-01-01T00:00:00Z", new Date(2026, 1, 15), [
        new Date(2026, 1, 1),
        new Date(2025, 10, 30, 23, 59),
        new Date(2025, 10, 2),
      ]),
    );
    expect(bars).toEqual([
      { date: new Date(2025, 10, 1), count: 2 },
      { date: new Date(2025, 11, 1), count: 0 },
      { date: new Date(2026, 0, 1), count: 0 },
      { date: new Date(2026, 1, 1), count: 1 },
    ]);
  });

  it("counts a large report", () => {
    const at = new Date(2026, 1, 1);
    const many = Array.from({ length: 200_000 }, () => at);
    const bars = countByTime(reportOf("all", "2023-01-01T00:00:00Z", new Date(2026, 1, 15), many));
    expect(bars).toEqual([{ date: at, count: 200_000 }]);
  });
});

describe("countByTime over a clock change in Toronto", () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Toronto";
    expect(new Date("2026-07-01T12:00:00Z").getHours()).toBe(8);
  });
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("keeps both hours apart when the clock goes back", () => {
    const bars = countByTime(
      reportOf("24h", "2026-10-31T17:30:00Z", "2026-11-01T17:30:00Z", [
        new Date("2026-11-01T05:10:00Z"),
        new Date("2026-11-01T06:10:00Z"),
        new Date("2026-11-01T06:20:00Z"),
      ]),
    );
    expect(bars).toHaveLength(25);
    expect(bars.filter(({ date }) => date.getHours() === 1).map(({ count }) => count)).toEqual([
      1, 2,
    ]);
    expect(total(bars)).toBe(3);
  });

  it("starts in the right hour when the period begins in the repeated one", () => {
    const bars = countByTime(reportOf("24h", "2026-11-01T06:30:00Z", "2026-11-02T06:30:00Z", []));
    expect(bars[0].date).toEqual(new Date("2026-11-01T06:00:00Z"));
    expect(bars).toHaveLength(25);
  });

  it("leaves the missing hour out when the clock goes forward", () => {
    const bars = countByTime(
      reportOf("24h", "2026-03-07T17:30:00Z", "2026-03-08T17:30:00Z", [
        new Date("2026-03-08T06:59:00Z"),
        new Date("2026-03-08T07:01:00Z"),
      ]),
    );
    const hours = bars.map(({ date, count }) => [date.getHours(), count]);
    expect(hours).toContainEqual([1, 1]);
    expect(hours).toContainEqual([3, 1]);
    expect(hours.map(([hour]) => hour)).not.toContain(2);
  });

  it.each([
    // 23:30 back to 00:30 of the first day: seven calendar days, not eight.
    ["back", "2026-10-26T04:30:00Z", "2026-11-02T04:30:00Z", [26, 27, 28, 29, 30, 31, 1]],
    // 00:30 back to 23:30 of the day before: nine.
    ["forward", "2026-03-02T04:30:00Z", "2026-03-09T04:30:00Z", [1, 2, 3, 4, 5, 6, 7, 8, 9]],
  ])("draws exactly the days that were read when the clock goes %s", (_way, from, to, dates) => {
    const first = new Date(Date.parse(from) + 1000);
    const bars = countByTime(reportOf("7d", from, to, [first]));
    expect(bars.map(({ date }) => date.getDate())).toEqual(dates);
    expect(bars.every(({ date }) => date.getHours() === 0)).toBe(true);
    expect(bars[0].count).toBe(1);
  });
});
