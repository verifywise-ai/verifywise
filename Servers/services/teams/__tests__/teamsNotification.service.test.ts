/**
 * Teams Workflows webhook sender: which URLs are accepted, the Adaptive Card
 * it posts, and how a failed post is reported.
 */

jest.mock("axios", () => {
  const post = jest.fn();
  return {
    __esModule: true,
    default: { post, isAxiosError: (e: any) => Boolean(e?.isAxiosError) },
  };
});

jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  __esModule: true,
}));

import axios from "axios";
import logger from "../../../utils/logger/fileLogger";
import {
  buildTeamsCard,
  sendTeamsMessage,
  teamsWebhookHint,
  teamsWebhookUrlError,
} from "../teamsNotification.service";

const mockPost = axios.post as jest.MockedFunction<typeof axios.post>;

const URL_OK =
  "https://prod-12.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sig=SECRET";

describe("teamsWebhookUrlError", () => {
  it.each([
    URL_OK,
    "https://default123.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/x/triggers/manual/paths/invoke?sig=s",
    "https://prod-01.usgovtexas.logic.azure.us/workflows/x?sig=s",
  ])("accepts a Workflows URL: %s", (url) => {
    expect(teamsWebhookUrlError(url)).toBeNull();
  });

  it.each([
    ["", "Enter the Teams webhook URL"],
    [null, "Enter the Teams webhook URL"],
    ["not a url", "The Teams webhook URL is not a valid URL"],
  ])("refuses %p", (url, message) => {
    expect(teamsWebhookUrlError(url)).toBe(message);
  });

  it.each([
    "http://prod-12.westus.logic.azure.com/workflows/abc",
    "https://evil.example.com/workflows/abc",
    "https://logic.azure.com.evil.example.com/x",
    "https://evillogic.azure.com/x",
    "https://user:pass@prod-12.westus.logic.azure.com/x",
    "https://prod-12.westus.logic.azure.com:8443/x",
    "https://localhost/x",
    "https://10.0.0.1/x",
    // The retired Office 365 connector webhooks.
    "https://contoso.webhook.office.com/webhookb2/x",
  ])("refuses an address outside the Workflows hosts: %s", (url) => {
    expect(teamsWebhookUrlError(url)).toMatch(/Teams Workflows app/);
  });

  it("refuses a URL that is too long", () => {
    expect(teamsWebhookUrlError(`${URL_OK}&x=${"a".repeat(2100)}`)).toBe(
      "The Teams webhook URL is too long",
    );
  });
});

describe("teamsWebhookHint", () => {
  it("shows only the host, never the signature", () => {
    expect(teamsWebhookHint(URL_OK)).toBe("https://prod-12.westus.logic.azure.com/…");
    expect(teamsWebhookHint("nonsense")).toBe("");
  });
});

const run = (text: string, style: Record<string, unknown> = {}, gap = false) => ({
  type: "RichTextBlock",
  inlines: [{ type: "TextRun", text, ...style }],
  ...(gap ? { spacing: "Medium" } : {}),
});
const cardBytes = (card: unknown) => Buffer.byteLength(JSON.stringify(card), "utf8");
const noWait = () => Promise.resolve();

describe("buildTeamsCard", () => {
  it("posts an Adaptive Card with the title, then one block per line", () => {
    const card = buildTeamsCard({
      title: "Risk added",
      text: "Name: R1\nLevel: High\n\nSent today",
    });
    expect(card.type).toBe("message");
    const attachment = card.attachments[0];
    expect(attachment.contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(attachment.content.type).toBe("AdaptiveCard");
    expect(attachment.content.body).toEqual([
      run("Risk added", { weight: "Bolder", size: "Medium" }),
      run("Name: R1"),
      run("Level: High"),
      run("Sent today", {}, true),
    ]);
  });

  it("never reads record text as markdown, so a link stays plain text", () => {
    const card = buildTeamsCard({ title: "[Click](https://evil.example)", text: "**x** [y](z)" });
    const body = card.attachments[0].content.body as any[];
    // TextRun text is not parsed as markdown, and no TextBlock (which is) is used.
    expect(body.every((block) => block.type === "RichTextBlock")).toBe(true);
    expect(body[1].inlines[0].text).toBe("**x** [y](z)");
  });

  it("gives an empty title a default", () => {
    const card = buildTeamsCard({ title: "  ", text: "x" });
    expect((card.attachments[0].content.body as any[])[0].inlines[0].text).toBe("Notification");
  });

  it.each([
    ["many short lines", Array.from({ length: 5000 }, (_, i) => `Line ${i}`).join("\n")],
    ["one long line of wide characters", "風".repeat(20_000)],
    ["emoji", "🙂".repeat(19_000)],
  ])("keeps the card under Teams' size limit with %s, ending in …", (_name, text) => {
    const card = buildTeamsCard({ title: "T", text });
    expect(cardBytes(card)).toBeLessThanOrEqual(24_000);
    const body = card.attachments[0].content.body as any[];
    expect(body.length).toBeGreaterThan(1);
    expect(body[body.length - 1].inlines[0].text.endsWith("…")).toBe(true);
  });
});

describe("sendTeamsMessage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPost.mockResolvedValue({ status: 202, data: "" } as any);
  });

  it("posts the card to the webhook without following redirects", async () => {
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" })).resolves.toEqual({
      success: true,
    });
    expect(mockPost).toHaveBeenCalledWith(
      URL_OK,
      buildTeamsCard({ title: "T", text: "B" }),
      expect.objectContaining({ maxRedirects: 0, timeout: 10_000 }),
    );
  });

  it("never calls an address outside the Workflows hosts", async () => {
    const result = await sendTeamsMessage("https://10.0.0.1/x", { title: "T", text: "B" });
    expect(result.success).toBe(false);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("reports an HTTP error without retrying or logging the signature", async () => {
    mockPost.mockResolvedValue({ status: 401, data: "" } as any);
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" }, noWait)).resolves.toEqual({
      success: false,
      error: "Teams answered with HTTP 401",
    });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain("SECRET");
  });

  it("tries again when Teams throttles, waiting as long as Retry-After says", async () => {
    const wait = jest.fn(noWait);
    mockPost
      .mockResolvedValueOnce({ status: 429, data: "", headers: { "retry-after": "5" } } as any)
      .mockResolvedValueOnce({ status: 503, data: "", headers: {} } as any)
      .mockResolvedValueOnce({ status: 202, data: "" } as any);
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" }, wait)).resolves.toEqual({
      success: true,
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[5_000], [8_000]]);
  });

  it("gives up after three tries", async () => {
    mockPost.mockResolvedValue({ status: 429, data: "", headers: {} } as any);
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" }, noWait)).resolves.toEqual({
      success: false,
      error: "Teams answered with HTTP 429",
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
  });

  it("tries again when it could not connect, without logging the signature", async () => {
    mockPost.mockRejectedValue(
      Object.assign(new Error(`connect to ${URL_OK}`), {
        isAxiosError: true,
        code: "ECONNREFUSED",
      }),
    );
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" }, noWait)).resolves.toEqual({
      success: false,
      error: "Teams could not be reached",
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
    const logged = JSON.stringify([
      (logger.error as jest.Mock).mock.calls,
      (logger.warn as jest.Mock).mock.calls,
    ]);
    expect(logged).not.toContain("SECRET");
  });

  it("does not retry a timeout, since Teams may have posted already", async () => {
    mockPost.mockRejectedValue(
      Object.assign(new Error("timeout"), { isAxiosError: true, code: "ECONNABORTED" }),
    );
    const result = await sendTeamsMessage(URL_OK, { title: "T", text: "B" }, noWait);
    expect(result.success).toBe(false);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});
