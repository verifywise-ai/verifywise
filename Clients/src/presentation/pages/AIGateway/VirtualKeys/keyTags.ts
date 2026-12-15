/**
 * Tags on a virtual key, kept in the key's `metadata`. The gateway copies
 * them onto the spend of every call made with the key, where the cost-by-tag
 * report reads them. Written in the form as "team=risk, project=chatbot".
 */

export const MAX_KEY_TAGS = 16;
const MAX_TAG_VALUE_LENGTH = 512;
// The tag names the cost-by-tag report can be asked for (AIGateway routers/spend.py).
const TAG_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

export type KeyTags = Record<string, string>;

/** English messages; the page translates them. */
export type TagParseResult = { tags: KeyTags } | { error: string };

export function parseKeyTags(text: string): TagParseResult {
  // A Map, so a name such as "constructor" or "__proto__" is a name like any other.
  const tags = new Map<string, string>();
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) return { error: "Write each tag as name=value, for example team=risk" };
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!TAG_NAME.test(name)) {
      return { error: "Tag names can use letters, digits, _ and -, up to 64 characters" };
    }
    if (!value) return { error: "Each tag needs a value, for example team=risk" };
    if (value.length > MAX_TAG_VALUE_LENGTH) {
      return { error: "Tag values can be up to 512 characters" };
    }
    if (tags.has(name)) return { error: "Each tag name can be used once" };
    tags.set(name, value);
  }
  if (tags.size > MAX_KEY_TAGS) return { error: "A key can have up to 16 tags" };
  // fromEntries defines own properties, so "__proto__" stays a tag.
  return { tags: Object.fromEntries(tags) };
}

// A value with a comma can't be written in the comma-separated field.
const isTag = ([name, value]: [string, unknown]) =>
  TAG_NAME.test(name) &&
  ((typeof value === "string" && value !== "" && !value.includes(",")) ||
    (typeof value === "number" && Number.isFinite(value)));

/** The tags in a key's metadata that the form can show and edit. */
export function keyTags(metadata: Record<string, unknown> | null | undefined): KeyTags {
  return Object.fromEntries(
    Object.entries(metadata ?? {})
      .filter(isTag)
      .map(([name, value]) => [name, String(value)]),
  );
}

/**
 * What else the key's metadata holds (set through the API: lists, objects,
 * names the form can't write). Saving the form keeps it as it is.
 */
export function otherMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(metadata ?? {}).filter((entry) => !isTag(entry)));
}

export function formatKeyTags(tags: KeyTags): string {
  return Object.entries(tags)
    .map(([name, value]) => `${name}=${value}`)
    .join(", ");
}
