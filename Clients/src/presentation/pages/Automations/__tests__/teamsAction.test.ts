import { describe, it, expect } from "vitest";
import { mockActionTemplates } from "../data/mockData";
import { TEAMS_ACTION_TYPE, teamsWebhookUrlProblem } from "../utils/teamsWebhook";
import { actionsOfferedBy } from "../utils/actionsForTrigger";

describe("Send Teams message action", () => {
  const teams = mockActionTemplates.find((a) => a.type === TEAMS_ACTION_TYPE)!;
  const email = mockActionTemplates.find((a) => a.type === "send_email")!;

  it("asks for the webhook URL, a title and a message", () => {
    expect(teams.configurationSchema.map((f) => f.key)).toEqual(["webhook_url", "subject", "body"]);
  });

  it("is offered on every email trigger but scheduled reports", () => {
    expect(teams.compatibleTriggers).toEqual(
      email.compatibleTriggers!.filter((t) => t !== "scheduled_report"),
    );
  });
});

describe("teamsWebhookUrlProblem", () => {
  const url = "https://prod-1.westus.logic.azure.com/workflows/x/invoke?sig=s";

  it("accepts a Workflows URL", () => {
    expect(teamsWebhookUrlProblem(url, false)).toBeNull();
    expect(
      teamsWebhookUrlProblem("https://x.environment.api.powerplatform.com/powerautomate/x", false),
    ).toBeNull();
  });

  it("needs a URL unless one is saved", () => {
    expect(teamsWebhookUrlProblem("", false)).toBe("Enter the Teams webhook URL");
    expect(teamsWebhookUrlProblem("  ", true)).toBeNull();
    expect(teamsWebhookUrlProblem(undefined, true)).toBeNull();
  });

  it("refuses other addresses", () => {
    expect(teamsWebhookUrlProblem("nope", false)).toBe("The Teams webhook URL is not a valid URL");
    expect(teamsWebhookUrlProblem("http://prod-1.westus.logic.azure.com/x", true)).toBe(
      "Use the URL from the Teams Workflows app",
    );
    expect(teamsWebhookUrlProblem("https://contoso.webhook.office.com/webhookb2/x", false)).toBe(
      "Use the URL from the Teams Workflows app",
    );
  });
});

describe("actionsOfferedBy", () => {
  const email = { id: "a1", type: "send_email", name: "Email", configuration: {} } as any;
  const teams = { id: "a2", type: TEAMS_ACTION_TYPE, name: "Teams", configuration: {} } as any;

  it("drops a Teams message when the trigger becomes a scheduled report", () => {
    expect(actionsOfferedBy([email, teams], "scheduled_report")).toEqual([email]);
  });

  it("keeps both on a trigger that offers them", () => {
    expect(actionsOfferedBy([email, teams], "risk_updated")).toEqual([email, teams]);
  });
});
