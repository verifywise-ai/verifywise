import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { GatewayPurgeWarning, needsGatewayPurgeConfirmation } from "../index";
import { modulesForPath } from "../../../../i18n/routeModules";
import { LANGS } from "../../../../test/i18nHelpers";

const state = (guardrailDays: number, spendDays: number, autoPurge: boolean) => ({
  guardrailDays,
  spendDays,
  autoPurge,
});

describe("needsGatewayPurgeConfirmation", () => {
  it.each([
    ["turning automatic deletion on", state(90, 90, false), state(90, 90, true), true],
    ["shortening guardrail logs while it is on", state(90, 90, true), state(30, 90, true), true],
    ["shortening spend logs while it is on", state(90, 90, true), state(90, 7, true), true],
    ["lengthening a period while it is on", state(90, 90, true), state(180, 90, true), false],
    ["keeping the same periods while it is on", state(90, 90, true), state(90, 90, true), false],
    ["shortening while it stays off", state(90, 90, false), state(7, 7, false), false],
    ["turning it off", state(90, 90, true), state(7, 7, false), false],
  ])("%s -> %s", (_case, current, next, expected) => {
    expect(needsGatewayPurgeConfirmation(current, next)).toBe(expected);
  });
});

describe("GatewayPurgeWarning", () => {
  it("names both periods", () => {
    renderWithProviders(<GatewayPurgeWarning guardrailDays={30} spendDays={60} />);
    expect(
      screen.getByText(
        "Guardrail logs older than 30 days and spend logs older than 60 days will be deleted permanently every day. Deleted logs cannot be restored.",
      ),
    ).toBeInTheDocument();
  });
});

describe("GatewayPurgeWarning with an original prompt period", () => {
  it("names that period too", () => {
    renderWithProviders(
      <GatewayPurgeWarning guardrailDays={30} spendDays={60} rawPromptDays={45} />,
    );
    expect(
      screen.getByText("Original prompts older than 45 days are deleted too."),
    ).toBeInTheDocument();
  });

  it("says 1 day, not 1 days", () => {
    renderWithProviders(<GatewayPurgeWarning guardrailDays={1} spendDays={1} rawPromptDays={1} />);
    expect(
      screen.getByText(
        "Guardrail logs older than 1 day and spend logs older than 1 day will be deleted permanently every day. Deleted logs cannot be restored.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Original prompts older than 1 day are deleted too."),
    ).toBeInTheDocument();
  });

  it.each(["/ai-gateway/settings/guardrails", "/settings/data-retention"])(
    "has its texts in the dictionaries of %s",
    async (path) => {
      const modules = await Promise.all(
        modulesForPath(path).map((name) => import(`../../../../i18n/modules/${name}.ts`)),
      );
      const texts = [
        "Guardrail logs older than {guardrailPeriod} and spend logs older than {spendPeriod} will be deleted permanently every day. Deleted logs cannot be restored.",
        "Original prompts older than {period} are deleted too.",
        "{count} day",
        "{count} days",
      ];
      for (const lang of LANGS) {
        const dictionary = Object.assign({}, ...modules.map((module) => module[lang]));
        expect(texts.filter((text) => !dictionary[text])).toEqual([]);
      }
    },
  );
});
