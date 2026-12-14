import { isCalendarDay } from "../purposeLabels";

describe("isCalendarDay", () => {
  it.each(["2026-03-31", "2028-02-29", "0001-01-01", "9999-12-31"])("accepts %s", (value) => {
    expect(isCalendarDay(value)).toBe(true);
  });

  it.each([
    "",
    "202703-03-01",
    "2026-02-30",
    "2027-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "26-03-31",
    "2026-3-1",
    "2026-03-31T00:00",
  ])("refuses %j", (value) => {
    expect(isCalendarDay(value)).toBe(false);
  });
});
