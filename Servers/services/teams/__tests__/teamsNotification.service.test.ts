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
      { type: "TextBlock", text: "Risk added", weight: "Bolder", size: "Medium", wrap: true },
      { type: "TextBlock", text: "Name: R1", wrap: true },
      { type: "TextBlock", text: "Level: High", wrap: true },
      { type: "TextBlock", text: "Sent today", wrap: true, spacing: "Medium" },
    ]);
  });

  it("gives an empty title a default and cuts long text", () => {
    const card = buildTeamsCard({ title: "  ", text: "x".repeat(30_000) });
    const [title, text] = card.attachments[0].content.body as any[];
    expect(title.text).toBe("Notification");
    expect(text.text).toHaveLength(20_000);
    expect(text.text.endsWith("…")).toBe(true);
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

  it("reports an HTTP error without logging the signature", async () => {
    mockPost.mockResolvedValue({ status: 401, data: "" } as any);
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" })).resolves.toEqual({
      success: false,
      error: "Teams answered with HTTP 401",
    });
    expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain("SECRET");
  });

  it("reports a network error without throwing or logging the signature", async () => {
    mockPost.mockRejectedValue(
      Object.assign(new Error(`connect to ${URL_OK}`), {
        isAxiosError: true,
        code: "ECONNREFUSED",
      }),
    );
    await expect(sendTeamsMessage(URL_OK, { title: "T", text: "B" })).resolves.toEqual({
      success: false,
      error: "Teams could not be reached",
    });
    expect(JSON.stringify((logger.error as jest.Mock).mock.calls)).not.toContain("SECRET");
  });
});
