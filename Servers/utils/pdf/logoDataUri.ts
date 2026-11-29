/**
 * Logos placed into server-rendered HTML are inline image data URIs only.
 * Anything else, a URL included, is dropped and the cover shows the
 * organization name instead. The logo is shown through <img>, which runs no
 * script in an SVG, and the renderers abort every external request.
 */

export type LogoImageType = "png" | "jpeg" | "gif" | "webp" | "svg+xml";

const LOGO_DATA_URI = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * Largest logo image kept, in bytes: the logo upload limit in Settings and on
 * the AI trust centre page (5 MB).
 */
export const MAX_LOGO_BYTES = 5 * 1024 * 1024;

/** Longest data URI kept, in characters: a MAX_LOGO_BYTES image in base64 plus its prefix. */
export const MAX_LOGO_DATA_URI_LENGTH =
  "data:image/svg+xml;base64,".length + Math.ceil(MAX_LOGO_BYTES / 3) * 4;

/** The logo when it is an inline png, jpeg, webp, gif or svg base64 data URI within the limit. */
export function safeLogoDataUri(logo: string | null | undefined): string | undefined {
  if (typeof logo !== "string") return undefined;
  const value = logo.trim();
  if (value.length > MAX_LOGO_DATA_URI_LENGTH || !LOGO_DATA_URI.test(value)) return undefined;
  return value;
}

/**
 * Whether the text is an SVG document: after an optional BOM, whitespace, an
 * XML declaration, comments and a doctype, the first element is <svg>.
 */
function isSvgDocument(bytes: Buffer): boolean {
  let text = bytes.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const prolog = /^(?:\s+|<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>)/i;
  for (let match = prolog.exec(text); match; match = prolog.exec(text)) {
    text = text.slice(match[0].length);
  }
  return /^<svg[\s>/]/.test(text);
}

/**
 * The image's type read from its bytes, so a stored file's declared type is
 * not trusted. Undefined for anything but png, jpeg, gif, webp and svg.
 */
export function sniffImageType(bytes: Buffer): LogoImageType | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  const head = bytes.subarray(0, 12).toString("latin1");
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp";
  if (bytes.length > 0 && isSvgDocument(bytes)) return "svg+xml";
  return undefined;
}

/** Why image bytes give no logo, or undefined when they give one. */
export function logoRejectionReason(
  bytes: Buffer | null | undefined,
): "missing" | "size" | "type" | undefined {
  if (!bytes || bytes.length === 0) return "missing";
  if (bytes.length > MAX_LOGO_BYTES) return "size";
  if (!sniffImageType(bytes)) return "type";
  return undefined;
}

/** Image bytes as a logo data URI, or undefined when not an allowed image or too large. */
export function imageToLogoDataUri(bytes: Buffer | null | undefined): string | undefined {
  if (!bytes || bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) return undefined;
  const type = sniffImageType(bytes);
  if (!type) return undefined;
  return safeLogoDataUri(`data:image/${type};base64,${bytes.toString("base64")}`);
}
