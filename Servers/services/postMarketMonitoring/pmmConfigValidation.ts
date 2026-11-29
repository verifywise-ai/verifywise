/**
 * Range checks for a post-market monitoring configuration body, shared by
 * create and update. Only fields that are present are checked; an update may
 * send any subset. Returns the message (an i18n key) of the first problem,
 * or null when the body is valid.
 *
 * Ranges: notification_hour is an hour of the day (0-23, the scheduler
 * compares it with the server clock's hour); reminder_days and
 * escalation_days are whole days, 0 or more (0 = on the due date);
 * frequency_value is a whole number of units, 1 or more.
 */

const FREQUENCY_UNITS = ["days", "weeks", "months"];

const isWholeNumberAtLeast = (value: unknown, min: number): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= min;

export function validatePMMConfigInput(data: Record<string, unknown>): string | null {
  const has = (key: string) => data[key] !== undefined;

  if (has("is_active") && typeof data.is_active !== "boolean") {
    return "Active must be true or false";
  }
  if (has("frequency_value") && !isWholeNumberAtLeast(data.frequency_value, 1)) {
    return "Frequency must be a whole number of 1 or more";
  }
  if (has("frequency_unit") && !FREQUENCY_UNITS.includes(data.frequency_unit as string)) {
    return "Frequency unit must be days, weeks or months";
  }
  if (has("reminder_days") && !isWholeNumberAtLeast(data.reminder_days, 0)) {
    return "Reminder days must be a whole number of 0 or more";
  }
  if (has("escalation_days") && !isWholeNumberAtLeast(data.escalation_days, 0)) {
    return "Escalation days must be a whole number of 0 or more";
  }
  if (
    has("notification_hour") &&
    !(isWholeNumberAtLeast(data.notification_hour, 0) && (data.notification_hour as number) <= 23)
  ) {
    return "Notification hour must be a whole number from 0 to 23";
  }
  return null;
}
