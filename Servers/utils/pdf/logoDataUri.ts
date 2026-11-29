/**
 * Logos placed into server-rendered HTML are inline image data URIs only.
 * Anything else, a URL included, is dropped and the cover shows the
 * organization name instead.
 */

const LOGO_DATA_URI = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Longest data URI kept, in characters (2 MB). */
export const MAX_LOGO_DATA_URI_LENGTH = 2 * 1024 * 1024;

/** The logo when it is an inline png, jpeg, webp or gif data URI up to 2 MB. */
export function safeLogoDataUri(logo: string | null | undefined): string | undefined {
  if (typeof logo !== "string") return undefined;
  const value = logo.trim();
  if (value.length > MAX_LOGO_DATA_URI_LENGTH || !LOGO_DATA_URI.test(value)) return undefined;
  return value;
}

/**
 * The image's type read from its first bytes, so a stored file's declared
 * type is not trusted. Undefined for anything but png, jpeg, gif and webp.
 */
export function sniffImageType(bytes: Buffer): "png" | "jpeg" | "gif" | "webp" | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp";
  return undefined;
}

/** Image bytes as a logo data URI, or undefined when not an allowed image or too large. */
export function imageToLogoDataUri(bytes: Buffer | null | undefined): string | undefined {
  if (!bytes || bytes.length === 0) return undefined;
  const type = sniffImageType(bytes);
  if (!type) return undefined;
  return safeLogoDataUri(`data:image/${type};base64,${bytes.toString("base64")}`);
}
