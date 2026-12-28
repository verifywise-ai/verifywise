/**
 * The "Send Teams message" action records each post in the organization's
 * audit ledger: the webhook host and the subject, never the URL's path or
 * signature, nor the message body.
 */
jest.mock("../../teams/teamsNotification.service", () => {
  const actual = jest.requireActual("../../teams/teamsNotification.service");
  return { ...actual, sendTeamsMessage: jest.fn() };
});

jest.mock("../../../utils/automation/teamsActionParams.utils", () => ({
  teamsWebhookUrlOf: jest.fn(),
}));

jest.mock("../../../utils/notificationAudit.utils", () => {
  const actual = jest.requireActual("../../../utils/notificationAudit.utils");
  return { ...actual, recordNotificationSent: jest.fn().mockResolvedValue(undefined) };
});

import sendTeamsMessage from "../actions/sendTeamsMessage";
import { sendTeamsMessage as postTeamsMessage } from "../../teams/teamsNotification.service";
import { teamsWebhookUrlOf } from "../../../utils/automation/teamsActionParams.utils";
import { recordNotificationSent } from "../../../utils/notificationAudit.utils";

const mockPost = postTeamsMessage as jest.MockedFunction<typeof postTeamsMessage>;
const mockUrlOf = teamsWebhookUrlOf as jest.MockedFunction<typeof teamsWebhookUrlOf>;
const mockRecord = recordNotificationSent as jest.MockedFunction<typeof recordNotificationSent>;

const WEBHOOK_URL =
  "https://prod-12.westus.logic.azure.com:443/workflows/abc123/triggers/manual/paths/invoke?api-version=2016-06-01&sig=SECRETSIG";

const DATA = { organizationId: 5, subject: "Risk raised", body: "Body text that stays private" };

describe("sendTeamsMessage action audit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUrlOf.mockReturnValue(WEBHOOK_URL);
  });

  it("records a sent Teams message", async () => {
    mockPost.mockResolvedValue({ success: true });

    const result = await sendTeamsMessage(DATA);

    expect(result).toEqual({ success: true });
    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 5,
        channel: "teams",
        recipient: "Teams workflow (https://prod-12.westus.logic.azure.com/…)",
        subject: "Risk raised",
        ok: true,
      }),
    );
  });

  it("records a failed Teams message with its error", async () => {
    mockPost.mockResolvedValue({ success: false, error: "Teams answered with HTTP 400" });

    const result = await sendTeamsMessage(DATA);

    expect(result).toEqual({ success: false, error: "Teams answered with HTTP 400" });
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "teams",
        ok: false,
        error: "Teams answered with HTTP 400",
      }),
    );
  });

  it("never records the webhook URL, its query string or the body", async () => {
    mockPost.mockResolvedValue({ success: false, error: "Teams could not be reached" });

    await sendTeamsMessage(DATA);

    const recorded = JSON.stringify(mockRecord.mock.calls);
    expect(recorded).not.toContain("/workflows/");
    expect(recorded).not.toContain("sig=");
    expect(recorded).not.toContain("SECRETSIG");
    expect(recorded).not.toContain("api-version");
    expect(recorded).not.toContain("Body text");
  });

  it("records a failed message and rethrows the same error when the post throws", async () => {
    const boom = new Error(`connect failed ${WEBHOOK_URL}`);
    mockPost.mockRejectedValue(boom);

    await expect(sendTeamsMessage(DATA)).rejects.toBe(boom);

    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 5,
        channel: "teams",
        subject: "Risk raised",
        ok: false,
        error: "connect failed [url]",
      }),
    );
    expect(JSON.stringify(mockRecord.mock.calls)).not.toContain("SECRETSIG");
  });
});
