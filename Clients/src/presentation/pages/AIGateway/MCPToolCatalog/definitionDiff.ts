/**
 * Comparing two definitions of an MCP tool. They come from an outside server,
 * so a field can hold any JSON value, whatever the protocol says.
 */

export type ParamChange = {
  name: string;
  kind: "added" | "removed" | "changed";
  before?: string;
  after?: string;
};

/** The compared fields, in the order they are shown. */
export const DEFINITION_FIELDS = [
  "name",
  "title",
  "description",
  "inputSchema",
  "outputSchema",
  "annotations",
] as const;

export type DefinitionField = (typeof DEFINITION_FIELDS)[number];

/** unrecorded: the approved definition is from before this field was stored. */
export type FieldStatus = "same" | "changed" | "added" | "removed" | "unrecorded";

export type FieldComparison = {
  field: DefinitionField;
  status: FieldStatus;
  before: unknown;
  after: unknown;
};

type JsonObject = Record<string, unknown>;

export const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const has = (object: JsonObject, key: string) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * The same text for values the gateway counts as equal: key order does not
 * matter, nor does the order of a "required" list.
 */
function stableText(value: unknown, key?: string): string {
  if (Array.isArray(value)) {
    const items = value.map((item) => stableText(item));
    if (key === "required" && value.every((item) => typeof item === "string")) items.sort();
    return `[${items.join(",")}]`;
  }
  if (isJsonObject(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((name) => `${JSON.stringify(name)}:${stableText(value[name], name)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === "" ||
  (typeof value === "object" && Object.keys(value).length === 0);

/** The properties of an input schema, and the rest of it. */
function splitSchema(schema: JsonObject): { params: JsonObject; rest: JsonObject } {
  if (!isJsonObject(schema.properties)) return { params: {}, rest: schema };
  const { properties, ...rest } = schema;
  return { params: properties as JsonObject, rest };
}

/**
 * Changes in the top-level properties of two input schemas. Without an object
 * before, every parameter offered now counts as added.
 */
export function paramChanges(before: unknown, after: unknown): ParamChange[] {
  if (!isJsonObject(after)) return [];
  const old = isJsonObject(before) ? splitSchema(before).params : {};
  const offered = splitSchema(after).params;
  const changes: ParamChange[] = [];
  for (const name of Object.keys(old)) {
    if (!has(offered, name)) {
      changes.push({ name, kind: "removed", before: asText(old[name]) });
    } else if (stableText(old[name]) !== stableText(offered[name])) {
      changes.push({
        name,
        kind: "changed",
        before: asText(old[name]),
        after: asText(offered[name]),
      });
    }
  }
  for (const name of Object.keys(offered)) {
    if (!has(old, name)) changes.push({ name, kind: "added", after: asText(offered[name]) });
  }
  return changes;
}

/** True when two schemas differ in something paramChanges does not list. */
export function schemaChangedElsewhere(before: unknown, after: unknown): boolean {
  if (!isJsonObject(before) || !isJsonObject(after)) {
    return stableText(before) !== stableText(after);
  }
  return stableText(splitSchema(before).rest) !== stableText(splitSchema(after).rest);
}

const PARAMETER_KEYS = ["type", "properties", "required"];

/**
 * True when listing the parameters of a schema would leave out some of its
 * content. "type" and "required" count too when they hold anything but the
 * expected values, since a server can put any text there.
 */
export function hasContentBeyondParams(schema: unknown): boolean {
  if (!isJsonObject(schema)) return true;
  if (has(schema, "properties") && !isJsonObject(schema.properties)) return true;
  if (has(schema, "type") && schema.type !== "object") return true;
  if (has(schema, "required")) {
    const { params } = splitSchema(schema);
    const { required } = schema;
    if (!Array.isArray(required)) return true;
    if (!required.every((name) => typeof name === "string" && has(params, name))) return true;
  }
  return Object.keys(schema).some((key) => !PARAMETER_KEYS.includes(key));
}

/** Every field worth showing: those that are empty on both sides are left out. */
export function compareDefinitions(approved: JsonObject, offered: JsonObject): FieldComparison[] {
  const fields: FieldComparison[] = [];
  for (const field of DEFINITION_FIELDS) {
    const before = approved[field];
    const after = offered[field];
    let status: FieldStatus = "changed";
    if (stableText(before) === stableText(after)) status = "same";
    else if (!has(approved, field)) status = "unrecorded";
    else if (isEmpty(before) && !isEmpty(after)) status = "added";
    else if (!isEmpty(before) && isEmpty(after)) status = "removed";
    if (status === "same" && isEmpty(before)) continue;
    fields.push({ field, status, before, after });
  }
  return fields;
}

// Control and format characters, private use, lone surrogates, line and
// paragraph separators, everything Unicode says to draw as nothing (zero-width,
// bidi, tags, variation selectors, fillers), the blank braille cell, and spaces
// other than the plain one.
const HIDDEN =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;

/** Makes characters that cannot be seen visible, as codes like <U+200B>. */
export function showHidden(text: string): string {
  return text.replace(HIDDEN, (char) =>
    char === "\n" || char === "\t"
      ? char
      : `<U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`,
  );
}

/** A string as it is, nothing for null or undefined, anything else as JSON. */
export function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}
