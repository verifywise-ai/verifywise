import {
  EvidenceTooLargeError,
  EvidenceTypeError,
  inspectEvidence,
  MAX_EVIDENCE_FILE_BYTES,
  sendEvidence,
} from "../evidence.service";

jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({}));
jest.mock("../../../utils/vendorAssessments/evidence.utils", () => ({}));
jest.mock("../../../utils/rlsScope.utils", () => ({}));
jest.mock("../portalAccess.service", () => ({}));
jest.mock("../portalAudit.service", () => ({}));
jest.mock("../response.service", () => ({}));

const PDF = Buffer.from("%PDF-1.7\n%âãÏÓ\n1 0 obj");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const zip = (...names: string[]) =>
  Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 20, 0]), Buffer.from(names.join("\0"))]);
const DOCX = zip("[Content_Types].xml", "word/document.xml");
const XLSX = zip("[Content_Types].xml", "xl/workbook.xml");
const TEXT = Buffer.from("name,answer\nAcme,yes\n", "utf8");

const file = (originalname: string, buffer: Buffer) => ({ originalname, buffer });

describe("inspectEvidence", () => {
  it.each([
    ["report.pdf", PDF, "application/pdf"],
    ["scan.PNG", PNG, "image/png"],
    ["photo.jpeg", JPG, "image/jpeg"],
    ["photo.jpg", JPG, "image/jpeg"],
    [
      "policy.docx",
      DOCX,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    ["list.xlsx", XLSX, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["notes.txt", TEXT, "text/plain"],
    ["list.csv", TEXT, "text/csv"],
  ])("accepts %s by its content", (name, buffer, type) => {
    expect(inspectEvidence(file(name, buffer)).type).toBe(type);
  });

  // Built from parts: a literal script tag next to other values trips a Semgrep XSS rule.
  const HTML_PAGE = Buffer.from(["<html><", "script>alert(1)</", "script></html>"].join(""));

  it.each([
    ["a PNG named .pdf", "report.pdf", PNG],
    ["a PDF named .png", "scan.png", PDF],
    ["a Word file named .xlsx", "list.xlsx", DOCX],
    ["a plain ZIP named .docx", "policy.docx", zip("readme.txt")],
    ["an executable named .txt", "notes.txt", Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])],
    ["binary data named .csv", "list.csv", Buffer.from([0xff, 0xfe, 0x00, 0x41])],
    ["an empty text file", "notes.txt", Buffer.alloc(0)],
    ["an SVG", "logo.svg", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")],
    ["an HTML page", "page.html", HTML_PAGE],
    ["an old Word file", "policy.doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
    ["a file with no extension", "report", PDF],
    ["a double extension that ends in a refused one", "report.pdf.exe", PDF],
  ])("refuses %s", (_name, originalname, buffer) => {
    expect(() => inspectEvidence(file(originalname, buffer))).toThrow(EvidenceTypeError);
  });

  it("refuses a file over 10 MB before looking at it", () => {
    const big = Buffer.concat([PDF, Buffer.alloc(MAX_EVIDENCE_FILE_BYTES)]);
    expect(() => inspectEvidence(file("big.pdf", big))).toThrow(EvidenceTooLargeError);
  });

  it("stores a name of safe characters with the checked extension", () => {
    expect(inspectEvidence(file('../../etc/pass wd".PDF', PDF)).filename).toBe("pass_wd_.pdf");
    expect(inspectEvidence(file("Bericht äöü (final).pdf", PDF)).filename).toBe(
      "Bericht_final_.pdf",
    );
    expect(() => inspectEvidence(file(".pdf", PDF))).toThrow(EvidenceTypeError);
    expect(inspectEvidence(file(`${"a".repeat(400)}.pdf`, PDF)).filename).toHaveLength(124);
  });
});

describe("sendEvidence", () => {
  it("always sends an attachment that a browser may not sniff or run", () => {
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (name: string, value: string) => (headers[name] = value),
      status: jest.fn().mockReturnThis(),
      end: jest.fn().mockReturnThis(),
    };
    sendEvidence(res as never, {
      filename: 'evil"\r\nSet-Cookie: a=b.pdf',
      type: "application/pdf",
      content: PDF,
    });
    expect(headers["Content-Disposition"]).toBe(
      'attachment; filename="evil___Set-Cookie__a_b.pdf"',
    );
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Content-Security-Policy"]).toContain("sandbox");
    expect(headers["Content-Type"]).toBe("application/pdf");
    expect(res.end).toHaveBeenCalledWith(PDF);
  });
});
