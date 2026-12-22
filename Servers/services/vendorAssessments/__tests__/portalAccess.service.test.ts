import { randomBytes } from "node:crypto";

const mockFind = jest.fn();
const mockGetInvitation = jest.fn();
const mockMarkOpened = jest.fn();
const mockStoreCode = jest.fn();
const mockCheckCode = jest.fn();
jest.mock("../../../utils/vendorAssessments/portal.utils", () => ({
  findInvitationByTokenHashQuery: (...args: unknown[]) => mockFind(...args),
  getInvitationQuery: (...args: unknown[]) => mockGetInvitation(...args),
  markInvitationOpenedQuery: (...args: unknown[]) => mockMarkOpened(...args),
  storeCodeQuery: (...args: unknown[]) => mockStoreCode(...args),
  checkCodeQuery: (...args: unknown[]) => mockCheckCode(...args),
}));
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationScope: (_organizationId: number, work: () => unknown) => work(),
}));
const mockEnabled = jest.fn();
jest.mock("../../../middleware/requireExtensionEnabled.middleware", () => ({
  isExtensionEnabledForOrganization: (...args: unknown[]) => mockEnabled(...args),
}));
const mockSendCode = jest.fn();
jest.mock("../email.service", () => ({
  sendCodeEmail: (...args: unknown[]) => mockSendCode(...args),
}));
const mockRecord = jest.fn();
jest.mock("../portalAudit.service", () => ({
  recordVendorEvent: (...args: unknown[]) => mockRecord(...args),
}));

import {
  CODE_MAX_ATTEMPTS,
  CODES_PER_HOUR,
  hashCode,
  maskEmail,
  openInvitation,
  requestCode,
  resolveSession,
  verifyCode,
} from "../portalAccess.service";
import { hashInvitationToken } from "../invitation.service";
import { generateToken, getTokenPayload } from "../../../utils/jwt.utils";

const NOW = new Date("2027-01-10T12:00:00Z");
const TOKEN = randomBytes(32).toString("base64url");
const TOKEN_HASH = hashInvitationToken(TOKEN);
const CONTACT_REF = "8d1f7f0e-6b1c-4c58-9d0e-2f5b9a6f1c11";

const invitation = (overrides: Record<string, unknown> = {}) => ({
  id: 41,
  organization_id: 7,
  status: "sent",
  contact_email: "jo.doe@acme.test",
  contact_ref: CONTACT_REF,
  token_hash: TOKEN_HASH,
  token_expires_at: new Date("2027-02-01T00:00:00Z"),
  token_revoked_at: null,
  ...overrides,
});

beforeAll(() => {
  process.env.JWT_SECRET = "test-secret-for-vendor-portal";
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFind.mockResolvedValue(invitation());
  mockGetInvitation.mockResolvedValue(invitation());
  mockEnabled.mockResolvedValue(true);
  mockMarkOpened.mockResolvedValue(true);
  mockStoreCode.mockResolvedValue(true);
  mockSendCode.mockResolvedValue(undefined);
});

/** Every state in which a link must answer like one that never existed. */
const DEAD_LINKS: Array<[string, () => void]> = [
  ["an unknown token", () => mockFind.mockResolvedValue(null)],
  ["a revoked link", () => mockFind.mockResolvedValue(invitation({ token_revoked_at: NOW }))],
  [
    "an expired link",
    () => mockFind.mockResolvedValue(invitation({ token_expires_at: new Date(NOW.getTime()) })),
  ],
  ["a cancelled assessment", () => mockFind.mockResolvedValue(invitation({ status: "cancelled" }))],
  ["a draft", () => mockFind.mockResolvedValue(invitation({ status: "draft" }))],
  [
    "an assessment without a contact",
    () => mockFind.mockResolvedValue(invitation({ contact_email: null })),
  ],
  ["an organization with the extension off", () => mockEnabled.mockResolvedValue(false)],
];

describe("maskEmail", () => {
  it("shows the first letter and the domain", () => {
    expect(maskEmail("jo.doe@acme.test")).toBe("j***@acme.test");
    expect(maskEmail("a@b.co")).toBe("a***@b.co");
    expect(maskEmail("not-an-address")).toBe("***");
  });
});

describe("openInvitation", () => {
  it("answers the masked address only, and looks the link up by its hash", async () => {
    const opened = await openInvitation(TOKEN, NOW);
    expect(opened).toEqual({ masked_email: "j***@acme.test", code_minutes: 10 });
    expect(mockFind).toHaveBeenCalledWith(TOKEN_HASH);
    expect(JSON.stringify(mockFind.mock.calls)).not.toContain(TOKEN);
  });

  it("writes the ledger entry the first time a link is opened, not on a reload", async () => {
    await openInvitation(TOKEN, NOW);
    expect(mockRecord).toHaveBeenCalledTimes(1);
    mockMarkOpened.mockResolvedValue(false);
    await openInvitation(TOKEN, NOW);
    expect(mockRecord).toHaveBeenCalledTimes(1);
  });

  it.each(DEAD_LINKS)("answers nothing for %s", async (_name, arrange) => {
    arrange();
    expect(await openInvitation(TOKEN, NOW)).toBeNull();
    expect(mockMarkOpened).not.toHaveBeenCalled();
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it.each([[undefined], [null], [42], [""], ["short"], [`${TOKEN}x`], [{ $ne: "" }], [[TOKEN]]])(
    "does not query for a malformed token: %p",
    async (token) => {
      expect(await openInvitation(token, NOW)).toBeNull();
      expect(mockFind).not.toHaveBeenCalled();
    },
  );
});

describe("requestCode", () => {
  it("stores the HMAC of a 6-digit code and emails the code to the invited address", async () => {
    const result = await requestCode(TOKEN, NOW);
    expect(result).toEqual({ status: "sent", masked_email: "j***@acme.test", code_minutes: 10 });

    const sent = mockSendCode.mock.calls[0][0];
    expect(sent).toMatchObject({ organizationId: 7, to: "jo.doe@acme.test", minutes: 10 });
    expect(sent.code).toMatch(/^\d{6}$/);

    const [organizationId, assessmentId, stored] = mockStoreCode.mock.calls[0];
    expect([organizationId, assessmentId]).toEqual([7, 41]);
    expect(stored.codeHash).toBe(hashCode(sent.code, 41, TOKEN_HASH));
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.maxPerHour).toBe(CODES_PER_HOUR);
    expect(stored.expiresAt).toEqual(new Date("2027-01-10T12:10:00Z"));
    // The code itself is never stored, and never in a ledger entry.
    expect(JSON.stringify(mockStoreCode.mock.calls)).not.toContain(sent.code);
    expect(JSON.stringify(mockRecord.mock.calls)).not.toContain(sent.code);
    expect(JSON.stringify(mockRecord.mock.calls)).not.toContain("acme.test");
  });

  it("sends nothing once the invitation's hour is used up", async () => {
    mockStoreCode.mockResolvedValue(false);
    expect(await requestCode(TOKEN, NOW)).toEqual({ status: "too_many" });
    expect(mockSendCode).not.toHaveBeenCalled();
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it.each(DEAD_LINKS)("sends nothing for %s", async (_name, arrange) => {
    arrange();
    expect(await requestCode(TOKEN, NOW)).toEqual({ status: "not_found" });
    expect(mockStoreCode).not.toHaveBeenCalled();
    expect(mockSendCode).not.toHaveBeenCalled();
  });

  it("lets an email failure through after the code was counted", async () => {
    mockSendCode.mockRejectedValue(new Error("provider down"));
    await expect(requestCode(TOKEN, NOW)).rejects.toThrow("provider down");
    expect(mockStoreCode).toHaveBeenCalledTimes(1);
  });
});

describe("hashCode", () => {
  it("depends on the secret, the assessment and the link", () => {
    const base = hashCode("123456", 41, TOKEN_HASH);
    expect(hashCode("123456", 41, TOKEN_HASH)).toBe(base);
    expect(hashCode("123457", 41, TOKEN_HASH)).not.toBe(base);
    expect(hashCode("123456", 42, TOKEN_HASH)).not.toBe(base);
    expect(hashCode("123456", 41, "0".repeat(64))).not.toBe(base);
  });
});

describe("verifyCode", () => {
  /** Runs the comparison the query would run against a stored code. */
  const storedCode = (code: string) =>
    mockCheckCode.mockImplementation(
      async (
        _org: number,
        _id: number,
        _hash: string,
        _max: number,
        matches: (h: string) => boolean,
      ) =>
        matches(hashCode(code, 41, TOKEN_HASH))
          ? { status: "ok" }
          : { status: "wrong", remaining: 4 },
    );

  it("exchanges the right code for a session that names this assessment only", async () => {
    storedCode("482913");
    const result = await verifyCode(TOKEN, " 482913 ", NOW);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.expires_in_seconds).toBe(7200);

    const claims = getTokenPayload(result.session_token);
    expect(claims).toMatchObject({
      type: "vendor_portal",
      assessmentId: 41,
      organizationId: 7,
      contactRef: CONTACT_REF,
      invitation: TOKEN_HASH.slice(0, 16),
    });
    // Nothing a staff route reads, and nothing about the contact.
    for (const claim of ["id", "email", "roleName", "tenantId"]) {
      expect(claims).not.toHaveProperty(claim);
    }
    expect(claims.expire - Date.now()).toBeGreaterThan(7190 * 1000);
    expect(claims.expire - Date.now()).toBeLessThanOrEqual(7200 * 1000);
    expect(mockCheckCode.mock.calls[0].slice(0, 4)).toEqual([7, 41, TOKEN_HASH, CODE_MAX_ATTEMPTS]);
  });

  it("gives no session for a wrong code", async () => {
    storedCode("482913");
    expect(await verifyCode(TOKEN, "482914", NOW)).toEqual({ status: "wrong", remaining: 4 });
  });

  it.each([[undefined], [48291], ["48291"], ["4829130"], ["abcdef"], [{ $gt: "" }], [["482913"]]])(
    "counts a malformed code as a wrong one: %p",
    async (code) => {
      storedCode("482913");
      expect(await verifyCode(TOKEN, code, NOW)).toEqual({ status: "wrong", remaining: 4 });
      expect(mockCheckCode).toHaveBeenCalledTimes(1);
    },
  );

  it("records the lock when the last try is spent", async () => {
    mockCheckCode.mockResolvedValue({ status: "locked" });
    expect(await verifyCode(TOKEN, "000000", NOW)).toEqual({ status: "locked" });
    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(mockRecord.mock.calls[0][2]).toContain("voided");
  });

  it("answers when there is no code to check", async () => {
    mockCheckCode.mockResolvedValue({ status: "no_code" });
    expect(await verifyCode(TOKEN, "482913", NOW)).toEqual({ status: "no_code" });
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it.each(DEAD_LINKS)("checks nothing for %s", async (_name, arrange) => {
    arrange();
    expect(await verifyCode(TOKEN, "482913", NOW)).toEqual({ status: "not_found" });
    expect(mockCheckCode).not.toHaveBeenCalled();
  });
});

describe("resolveSession", () => {
  const signIn = async (): Promise<string> => {
    mockCheckCode.mockResolvedValue({ status: "ok" });
    const result = await verifyCode(TOKEN, "482913");
    if (result.status !== "ok") throw new Error("no session");
    return result.session_token;
  };

  it("answers the assessment, organization and contact of a live session", async () => {
    const session = await resolveSession(await signIn());
    expect(session).toEqual({ assessmentId: 41, organizationId: 7, contactRef: CONTACT_REF });
    expect(mockGetInvitation).toHaveBeenCalledWith(7, 41);
  });

  it.each<[string, () => void]>([
    [
      "the invitation was revoked",
      () => mockGetInvitation.mockResolvedValue(invitation({ token_revoked_at: new Date() })),
    ],
    [
      "the invitation expired",
      () =>
        mockGetInvitation.mockResolvedValue(
          invitation({ token_expires_at: new Date(Date.now() - 1) }),
        ),
    ],
    [
      "the link was resent",
      () => mockGetInvitation.mockResolvedValue(invitation({ token_hash: "f".repeat(64) })),
    ],
    [
      "the link hash was cleaned up",
      () => mockGetInvitation.mockResolvedValue(invitation({ token_hash: null })),
    ],
    [
      "the assessment was cancelled",
      () => mockGetInvitation.mockResolvedValue(invitation({ status: "cancelled" })),
    ],
    ["the assessment is gone", () => mockGetInvitation.mockResolvedValue(null)],
    [
      "the contact changed",
      () => mockGetInvitation.mockResolvedValue(invitation({ contact_ref: "another" })),
    ],
    ["the extension was switched off", () => mockEnabled.mockResolvedValue(false)],
  ])("ends the session when %s", async (_name, arrange) => {
    const token = await signIn();
    arrange();
    expect(await resolveSession(token)).toBeNull();
  });

  it("ends the session after two hours", async () => {
    const token = await signIn();
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000 + 1000);
    mockGetInvitation.mockResolvedValue(
      invitation({ token_expires_at: new Date(later.getTime() + 1e9) }),
    );
    expect(await resolveSession(token, later)).toBeNull();
  });

  it("refuses a staff session token", async () => {
    const staff = generateToken({
      id: 3,
      email: "admin@example.test",
      roleName: "Admin",
      organizationId: 7,
      tenantId: "t",
      assessmentId: 41,
      contactRef: CONTACT_REF,
      invitation: TOKEN_HASH.slice(0, 16),
    });
    expect(await resolveSession(staff)).toBeNull();
    expect(mockGetInvitation).not.toHaveBeenCalled();
  });

  it.each([[undefined], [""], ["not-a-jwt"], [42], [{}]])("refuses %p", async (bearer) => {
    expect(await resolveSession(bearer)).toBeNull();
  });

  it("refuses a token signed with another secret", async () => {
    const token = await signIn();
    process.env.JWT_SECRET = "another-secret";
    try {
      expect(await resolveSession(token)).toBeNull();
    } finally {
      process.env.JWT_SECRET = "test-secret-for-vendor-portal";
    }
  });
});
