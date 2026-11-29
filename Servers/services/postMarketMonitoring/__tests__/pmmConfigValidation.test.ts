import { validatePMMConfigInput } from "../pmmConfigValidation";

describe("validatePMMConfigInput", () => {
  it("accepts the edges of each range", () => {
    expect(
      validatePMMConfigInput({
        is_active: false,
        frequency_value: 1,
        frequency_unit: "months",
        reminder_days: 0,
        escalation_days: 0,
        notification_hour: 0,
      }),
    ).toBeNull();
    expect(validatePMMConfigInput({ notification_hour: 23 })).toBeNull();
  });

  it("accepts a body without schedule fields", () => {
    expect(validatePMMConfigInput({ project_id: 4 })).toBeNull();
    expect(validatePMMConfigInput({})).toBeNull();
  });

  it.each([
    [{ notification_hour: 24 }, "Notification hour must be a whole number from 0 to 23"],
    [{ notification_hour: -1 }, "Notification hour must be a whole number from 0 to 23"],
    [{ notification_hour: 9.5 }, "Notification hour must be a whole number from 0 to 23"],
    [{ notification_hour: "9" }, "Notification hour must be a whole number from 0 to 23"],
    [{ notification_hour: null }, "Notification hour must be a whole number from 0 to 23"],
    [{ reminder_days: -1 }, "Reminder days must be a whole number of 0 or more"],
    [{ escalation_days: 1.5 }, "Escalation days must be a whole number of 0 or more"],
    [{ frequency_value: 0 }, "Frequency must be a whole number of 1 or more"],
    [{ frequency_unit: "years" }, "Frequency unit must be days, weeks or months"],
    [{ is_active: "yes" }, "Active must be true or false"],
  ])("rejects %j", (body, message) => {
    expect(validatePMMConfigInput(body)).toBe(message);
  });
});
