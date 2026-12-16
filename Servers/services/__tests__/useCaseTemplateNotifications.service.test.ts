jest.mock("../inAppNotification.service", () => ({
  sendInAppNotification: jest.fn().mockResolvedValue(undefined),
  buildEntityUrl: jest.fn((_type: string, id: number) => `/project-view?projectId=${id}`),
}));

import { sendInAppNotification } from "../inAppNotification.service";
import { notifyTemplateItemsAdded } from "../useCaseTemplateNotifications.service";
import { translate } from "../../utils/i18n.utils";

const send = sendInAppNotification as unknown as jest.Mock;

const base = {
  organizationId: 7,
  actorUserId: 1,
  useCase: { id: 42, project_title: "Refund bot", owner: 2 },
  templateName: "Refund agent",
  riskCount: 3,
  frameworkCount: 1,
};

describe("notifyTemplateItemsAdded", () => {
  beforeEach(() => send.mockClear());

  it("sends the owner one in-app notification counting risks and frameworks", async () => {
    await notifyTemplateItemsAdded(base);
    expect(send).toHaveBeenCalledTimes(1);
    const [organizationId, input, withEmail] = send.mock.calls[0];
    expect(organizationId).toBe(7);
    expect(withEmail).toBe(false);
    expect(input).toMatchObject({
      user_id: 2,
      type: "use_case_template_items_added",
      titleKey: "Items added from a use case template",
      messageKey: 'The "{template}" template added {count} items to "{useCase}".',
      messageVars: { template: "Refund agent", count: "4", useCase: "Refund bot" },
      entity_type: "use_case",
      entity_id: 42,
      entity_name: "Refund bot",
      action_url: "/project-view?projectId=42",
    });
  });

  it("uses the singular wording when one item was added", async () => {
    await notifyTemplateItemsAdded({ ...base, riskCount: 1, frameworkCount: 0 });
    const input = send.mock.calls[0][1];
    expect(input.messageKey).toBe('The "{template}" template added 1 item to "{useCase}".');
    expect(translate("en", input.messageKey, input.messageVars)).toBe(
      'The "Refund agent" template added 1 item to "Refund bot".',
    );
    for (const lang of ["de", "fr"]) {
      expect(translate(lang, input.messageKey, input.messageVars)).not.toBe(
        'The "Refund agent" template added 1 item to "Refund bot".',
      );
    }
  });

  it("skips a use case with no user owner", async () => {
    await notifyTemplateItemsAdded({ ...base, useCase: { ...base.useCase, owner: null } });
    expect(send).not.toHaveBeenCalled();
  });

  it("skips when the owner is the acting user", async () => {
    await notifyTemplateItemsAdded({ ...base, actorUserId: 2 });
    expect(send).not.toHaveBeenCalled();
  });

  it("skips when nothing was added", async () => {
    await notifyTemplateItemsAdded({ ...base, riskCount: 0, frameworkCount: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("has German and French texts for the title and message", () => {
    const vars = { template: "T", count: 2, useCase: "U" };
    const message = 'The "{template}" template added {count} items to "{useCase}".';
    for (const lang of ["de", "fr"]) {
      expect(translate(lang, "Items added from a use case template")).not.toBe(
        "Items added from a use case template",
      );
      const text = translate(lang, message, vars);
      expect(text).not.toBe('The "T" template added 2 items to "U".');
      expect(text).toContain("T");
      expect(text).toContain("2");
      expect(text).toContain("U");
    }
    expect(translate("en", message, vars)).toBe('The "T" template added 2 items to "U".');
  });
});
