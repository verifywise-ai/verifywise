jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));

import { refuseTypedTeamsWebhook } from "../automationFunctions";

describe("Advisor automation tools: Teams webhook URL", () => {
  it("refuses a typed URL, so it is never kept in a pending approval", async () => {
    await expect(
      refuseTypedTeamsWebhook({
        actions: [
          { action_type_id: 7, params: { webhook_url: "https://x.logic.azure.com/w?sig=s" } },
        ],
      }),
    ).resolves.toMatch(/Automations page/);
  });

  it("lets other actions and a Teams action without a URL through", async () => {
    await expect(
      refuseTypedTeamsWebhook({
        actions: [
          { action_type_id: 1, params: { to: ["a@b.c"] } },
          { action_type_id: 7, params: { webhook_url: " ", subject: "S" } },
        ],
      }),
    ).resolves.toBeNull();
    await expect(refuseTypedTeamsWebhook({ name: "Renamed" })).resolves.toBeNull();
  });
});
