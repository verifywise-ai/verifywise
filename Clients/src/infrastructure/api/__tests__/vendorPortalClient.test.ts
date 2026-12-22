import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VendorPortalError, portalCall, portalDownload } from "../vendorPortalClient";
import {
  getPortalAssessment,
  openPortalInvitation,
  uploadPortalFile,
  verifyPortalCode,
} from "../../../application/repository/vendorPortal.repository";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKEN = "T".repeat(43);

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn();
const lastCall = () =>
  fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit];

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("vendor portal client", () => {
  it("sends the link token in the body, never in the URL or a header", async () => {
    fetchMock.mockResolvedValue(
      answer(200, { data: { masked_email: "j***@a.test", code_minutes: 10 } }),
    );
    await openPortalInvitation(TOKEN);
    await fetchMock.mockResolvedValue(
      answer(200, { data: { session_token: "s", expires_in_seconds: 1 } }),
    );
    await verifyPortalCode(TOKEN, "123456");
    for (const [url, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(url).not.toContain(TOKEN);
      expect(JSON.stringify(init.headers)).not.toContain(TOKEN);
      expect(init.method).toBe("POST");
      expect(String(init.body)).toContain(TOKEN);
    }
  });

  it("sends no cookies and no Authorization header without a portal session", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: {} }));
    await openPortalInvitation(TOKEN);
    const [, init] = lastCall();
    expect(init.credentials).toBe("omit");
    expect(Object.keys(init.headers as object)).not.toContain("Authorization");
  });

  it("sends the portal session as a bearer token", async () => {
    fetchMock.mockResolvedValue(answer(200, { data: { status: "open" } }));
    await getPortalAssessment("portal-session");
    const [url, init] = lastCall();
    expect(url).toMatch(/\/api\/v1\/vendor-portal\/assessment$/);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer portal-session");
  });

  it("uploads a file as a form with the question it belongs to", async () => {
    fetchMock.mockResolvedValue(answer(201, { data: { id: 4 } }));
    await uploadPortalFile("s", "q1", new File(["x"], "report.pdf"));
    const [, init] = lastCall();
    const form = init.body as FormData;
    expect(form.get("question_id")).toBe("q1");
    expect((form.get("file") as File).name).toBe("report.pdf");
    // The browser sets the multipart boundary itself.
    expect(Object.keys(init.headers as object)).not.toContain("Content-Type");
  });

  it("turns a refusal into an error with its status, code and what came with it", async () => {
    fetchMock.mockResolvedValue(
      answer(400, {
        message: "Bad Request",
        data: { code: "code_wrong", message: "Falsch", remaining: 3 },
      }),
    );
    const failure = await portalCall("/invitation/verify", { method: "POST", json: {} }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(VendorPortalError);
    expect(failure).toMatchObject({ status: 400, code: "code_wrong", message: "Falsch" });
    expect((failure as VendorPortalError).detail.remaining).toBe(3);
  });

  it("reads a plain message and a body that is not JSON", async () => {
    fetchMock.mockResolvedValue(
      answer(401, { message: "Unauthorized", data: { message: "Ended" } }),
    );
    await expect(portalCall("/assessment", { session: "s" })).rejects.toMatchObject({
      status: 401,
      code: null,
      message: "Ended",
    });
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502 }));
    await expect(portalCall("/assessment", { session: "s" })).rejects.toMatchObject({
      status: 502,
    });
  });

  it("reports a request that got no answer with status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(portalCall("/assessment", { session: "s" })).rejects.toMatchObject({ status: 0 });
  });

  it("downloads a file as a blob, and refuses like any other call", async () => {
    fetchMock.mockResolvedValue(new Response("file-bytes", { status: 200 }));
    expect(await (await portalDownload("/assessment/files/3", "s")).text()).toBe("file-bytes");
    fetchMock.mockResolvedValue(answer(404, { data: { code: "not_found", message: "Gone" } }));
    await expect(portalDownload("/assessment/files/3", "s")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  // The portal must never send a staff session: it shares no client, store or storage key with
  // the signed-in app. A new import of one of these is caught here.
  it.each([
    ["infrastructure/api/vendorPortalClient.ts", resolve(HERE, "../vendorPortalClient.ts")],
    [
      "application/repository/vendorPortal.repository.ts",
      resolve(HERE, "../../../application/repository/vendorPortal.repository.ts"),
    ],
    [
      "pages/VendorPortal/index.tsx",
      resolve(HERE, "../../../presentation/pages/VendorPortal/index.tsx"),
    ],
    [
      "pages/VendorPortal/portalLogic.ts",
      resolve(HERE, "../../../presentation/pages/VendorPortal/portalLogic.ts"),
    ],
  ])("%s uses nothing of the staff session", (_name, path) => {
    const source = readFileSync(path, "utf8");
    // Code only: the comments say what is avoided.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/customAxios|networkServices|redux|authToken|useAuth\b/i);
    expect(code).not.toMatch(/localStorage/);
  });
});
