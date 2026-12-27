/**
 * Finds the images, audio and files embedded in a stored prompt, by the same
 * rules as the gateway when it leaves them out of a large one
 * (`_possible_files` in AIGateway/src/services/raw_prompt_writer.py). Text is
 * never taken for a file, also not text that looks like one.
 */

const MEDIA_PARTS = new Set([
  "image_url",
  "input_image",
  "image",
  "input_audio",
  "audio",
  "audio_url",
  "video_url",
  "video",
  "input_file",
  "file",
  "document",
]);
const DATA_KEYS = new Set(["data", "file_data"]);
const MEDIA_TYPE_KEYS = ["media_type", "mime_type", "mimeType"];
const DATA_URI = /^data:([\w.+-]+\/[\w.+-]+)?((?:;[^,;]{1,100})*),/i;

/** The size of the file in base64 text, or null when it is not base64. */
function base64Size(value: string): number | null {
  const digits = value.replace(/\s+/g, "").replace(/=+$/, "");
  if (!/^[\w+/-]+$/.test(digits) || digits.length % 4 === 1) return null;
  return Math.floor((digits.length * 3) / 4);
}

const textSize = (value: string) => new TextEncoder().encode(value).length;

/** The type and size of the file that `value` is, or null for a link, a name or text. */
function fileIn(value: string, key: string, kind: string): { type: string; size: number } | null {
  const uri = DATA_URI.exec(value);
  if (uri) {
    const encoded = value.slice(uri[0].length);
    const size = uri[2].toLowerCase().endsWith(";base64")
      ? base64Size(encoded)
      : textSize(encoded.replace(/%[\da-f]{2}/gi, "x"));
    return { type: uri[1] ?? kind, size: size ?? textSize(encoded) };
  }
  const size = DATA_KEYS.has(key) ? base64Size(value) : null;
  return size === null ? null : { type: kind, size };
}

/** A copy of `value` in which `describe` stands in for each embedded file. */
export function withoutFiles(
  value: unknown,
  describe: (type: string, size: number) => string,
  inside?: string,
): unknown {
  if (typeof value !== "object" || value === null) return value;

  const fields = value as Record<string, unknown>;
  const isText = fields.type === "text";
  let kind = isText ? undefined : inside;
  if (typeof fields.type === "string" && MEDIA_PARTS.has(fields.type)) kind = fields.type;
  const mediaType = MEDIA_TYPE_KEYS.map((key) => fields[key]).find((v) => typeof v === "string");
  const isFile = kind !== undefined || (mediaType !== undefined && !isText);
  const name = [mediaType, fields.format, kind].find((v) => typeof v === "string") ?? "file";

  const replaced = (key: string, item: unknown) => {
    if (typeof item === "string") {
      const file = isFile && key !== "text" ? fileIn(item, key, name as string) : null;
      return file ? describe(file.type, file.size) : item;
    }
    // The answer of an audio model comes back in a message, not in a part.
    const isAnswer = key === "audio" && typeof fields.role === "string";
    return withoutFiles(item, describe, isAnswer ? "audio" : kind);
  };
  if (Array.isArray(value)) return value.map((item, i) => replaced(String(i), item));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaced(key, item)]));
}
