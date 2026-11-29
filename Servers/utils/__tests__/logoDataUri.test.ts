import {
  imageToLogoDataUri,
  MAX_LOGO_DATA_URI_LENGTH,
  safeLogoDataUri,
  sniffImageType,
} from "../pdf/logoDataUri";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const WEBP = Buffer.concat([
  Buffer.from("RIFF", "latin1"),
  Buffer.from([0x1a, 0, 0, 0]),
  Buffer.from("WEBPVP8 ", "latin1"),
]);

describe("safeLogoDataUri", () => {
  it.each(["png", "jpeg", "webp", "gif"])("keeps an inline %s data URI", (type) => {
    const uri = `data:image/${type};base64,iVBORw0KGgo=`;
    expect(safeLogoDataUri(uri)).toBe(uri);
  });

  it("trims surrounding whitespace", () => {
    expect(safeLogoDataUri("  data:image/png;base64,AAAA  ")).toBe("data:image/png;base64,AAAA");
  });

  it.each([
    ["an https URL", "https://example.com/logo.png"],
    ["an http URL", "http://127.0.0.1:3000/logo.png"],
    ["a file URL", "file:///etc/hosts"],
    ["an svg data URI", "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="],
    ["a non-base64 data URI", "data:image/png,rawbytes"],
    ["a text data URI", "data:text/html;base64,PGgxPg=="],
    ["a data URI with trailing content", 'data:image/png;base64,AAAA" onerror="x'],
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
  ])("drops %s", (_label, value) => {
    expect(safeLogoDataUri(value as string | null | undefined)).toBeUndefined();
  });

  it("drops a data URI over 2 MB", () => {
    const prefix = "data:image/png;base64,";
    const atLimit = prefix + "A".repeat(MAX_LOGO_DATA_URI_LENGTH - prefix.length);
    expect(safeLogoDataUri(atLimit)).toBe(atLimit);
    expect(safeLogoDataUri(atLimit + "A")).toBeUndefined();
  });
});

describe("sniffImageType", () => {
  it("reads the type from the first bytes", () => {
    expect(sniffImageType(PNG)).toBe("png");
    expect(sniffImageType(JPEG)).toBe("jpeg");
    expect(sniffImageType(GIF)).toBe("gif");
    expect(sniffImageType(WEBP)).toBe("webp");
  });

  it("returns undefined for other content", () => {
    expect(
      sniffImageType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")),
    ).toBeUndefined();
    expect(sniffImageType(Buffer.from("%PDF-1.7"))).toBeUndefined();
    expect(sniffImageType(Buffer.alloc(0))).toBeUndefined();
  });
});

describe("imageToLogoDataUri", () => {
  it("inlines an image with the type its bytes show", () => {
    expect(imageToLogoDataUri(PNG)).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(imageToLogoDataUri(JPEG)).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("gives none for missing, empty, non-image or oversized content", () => {
    expect(imageToLogoDataUri(null)).toBeUndefined();
    expect(imageToLogoDataUri(undefined)).toBeUndefined();
    expect(imageToLogoDataUri(Buffer.alloc(0))).toBeUndefined();
    expect(imageToLogoDataUri(Buffer.from("<svg/>"))).toBeUndefined();
    const huge = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    expect(imageToLogoDataUri(huge)).toBeUndefined();
  });
});
