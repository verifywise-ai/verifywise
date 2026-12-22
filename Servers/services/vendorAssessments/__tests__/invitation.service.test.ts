import {
  INVITATION_DAYS,
  createInvitation,
  hashInvitationToken,
  invitationState,
  portalLink,
} from "../invitation.service";

describe("invitation links", () => {
  it("creates a 32-byte token and stores only its SHA-256", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const first = createInvitation(now);
    const second = createInvitation(now);
    expect(Buffer.from(first.token, "base64url")).toHaveLength(32);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.tokenHash).toBe(hashInvitationToken(first.token));
    expect(first.tokenHash).not.toContain(first.token);
    expect(first.expiresAt.toISOString()).toBe("2027-01-17T10:00:00.000Z");
    expect(INVITATION_DAYS).toBe(30);
  });

  it("puts the token after #, where a browser never sends it to a server", () => {
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = "https://app.example.com/";
    try {
      expect(portalLink("abc_-123")).toBe("https://app.example.com/vendor-portal#abc_-123");
    } finally {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    }
  });

  it("reads the state of an invitation", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const later = new Date("2026-12-19T10:00:00Z");
    const earlier = new Date("2026-12-17T10:00:00Z");
    const base = { has_token: true, token_expires_at: later, token_revoked_at: null };
    expect(invitationState({ ...base, has_token: false, token_expires_at: null }, now)).toBe(
      "none",
    );
    expect(invitationState(base, now)).toBe("active");
    expect(invitationState({ ...base, token_expires_at: earlier }, now)).toBe("expired");
    expect(invitationState({ ...base, token_expires_at: now }, now)).toBe("expired");
    // Revoked wins over expired: it says what an editor did.
    expect(
      invitationState({ ...base, token_expires_at: earlier, token_revoked_at: earlier }, now),
    ).toBe("revoked");
    // After the daily cleanup forgot the hash, the dates still tell the state.
    const forgotten = { ...base, has_token: false, token_expires_at: earlier };
    expect(invitationState(forgotten, now)).toBe("expired");
    expect(invitationState({ ...forgotten, token_revoked_at: earlier }, now)).toBe("revoked");
  });
});
