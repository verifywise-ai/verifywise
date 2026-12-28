/**
 * The locked log copy switch, LOG_EXPORT_ENABLED, read the same way on the
 * backend as on the AI Gateway (a pydantic bool there): on for 1, on, t,
 * true, y or yes in any case, ignoring surrounding spaces. Anything else is
 * off. `true` is the documented value.
 */
const TRUE_VALUES = new Set(["1", "on", "t", "true", "y", "yes"]);

export function isEnvFlagOn(value: string | undefined): boolean {
  return value !== undefined && TRUE_VALUES.has(value.trim().toLowerCase());
}

export function isLogExportEnabled(): boolean {
  return isEnvFlagOn(process.env.LOG_EXPORT_ENABLED);
}
