/**
 * The email sent when a model is deployed: the template the service names must
 * exist where the notification service reads it, and fill every field.
 */
import { readFileSync } from "fs";
import path from "path";

const mockNotify = jest.fn().mockResolvedValue(undefined);
jest.mock("../proactiveNotify", () => ({ notifyProactive: (...a: unknown[]) => mockNotify(...a) }));
jest.mock("../workflows/triggers", () => ({
  triggerModelDeployment: jest.fn().mockResolvedValue(undefined),
}));

import { runModelDeployedSideEffects } from "../modelInventory.service";
import { TEMPLATES_DIR } from "../../constants/emailTemplates";
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";

it("sends the risk assessment email from a template that exists", async () => {
  runModelDeployedSideEffects({ organizationId: 1, userId: 2 }, 41, "Fraud <model>");

  const { email } = mockNotify.mock.calls[0][1].channels;
  const source = readFileSync(path.join(TEMPLATES_DIR, path.basename(email.template)), "utf8");
  const html = await compileMjmlToHtml(source, email.variables);

  expect(html).toContain("Fraud &lt;model&gt;");
  expect(html).toContain("41");
  expect(html).not.toMatch(/\{\{\w+\}\}/);
});
