import { CopilotUsageError, type CopilotUsageErrorCode } from "./copilotUsage.errors";

/** What the purposes and the approvals have in common when they check what a save sends. */

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const refuse = (code: CopilotUsageErrorCode): never => {
  throw new CopilotUsageError(code);
};

/**
 * Checks every field sent before anything is read or stored. Something that is not an object,
 * nothing sent, or a field that is not in `fields` is refused with `code`. Each field then
 * answers the value to store.
 */
export function validateFields<T>(
  input: unknown,
  fields: { [K in keyof T]: (value: unknown) => T[K] },
  code: CopilotUsageErrorCode,
): Partial<T> {
  if (!isPlainObject(input)) return refuse(code);
  const names = Object.keys(fields) as Array<keyof T & string>;
  const sent = Object.keys(input);
  if (sent.length === 0 || sent.some((name) => !(names as string[]).includes(name))) {
    return refuse(code);
  }
  return Object.fromEntries(
    names.filter((name) => sent.includes(name)).map((name) => [name, fields[name](input[name])]),
  ) as Partial<T>;
}
