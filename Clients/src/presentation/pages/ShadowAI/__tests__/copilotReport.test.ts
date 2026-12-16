import { addUp, copilotAppName } from "../copilotReport";

const t = (key: string) => key;

describe("copilotReport", () => {
  it("names the app from the end of Microsoft's class", () => {
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.BizChat", t)).toBe("Copilot Chat");
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.Word", t)).toBe("Word");
    expect(copilotAppName("IPM.SkypeTeams.Message.Copilot.Teams", t)).toBe("Microsoft Teams");
    expect(copilotAppName("Newcomer", t)).toBe("Newcomer");
    expect(copilotAppName("", t)).toBe("Other");
  });

  it("adds up equal names and keeps the order", () => {
    expect(
      addUp([
        { name: "b", count: 3 },
        { name: "a", count: 2 },
        { name: "b", count: 1 },
      ]),
    ).toEqual([
      { name: "b", count: 4 },
      { name: "a", count: 2 },
    ]);
  });
});
