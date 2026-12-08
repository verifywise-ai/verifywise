import { validateOidcConfigInput, resolveMappedRole, ROLE_PRECEDENCE } from "../oidcConfig.service";
import { MASKED_SECRET } from "../../utils/ssoConfig.utils";
import { OidcConfigData } from "../../domain.layer/interfaces/i.ssoConfig";

jest.mock("../oidc.service", () => ({
  normalizeIssuerUrl: (raw: string) => {
    const u = new URL(raw);
    if (u.protocol !== "https:") throw new Error("https");
    return u.href;
  },
}));
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

const valid = {
  issuer_url: "https://x.okta.com/oauth2/default",
  client_id: "cid",
  client_secret: "secret",
};

const existing: OidcConfigData = {
  issuer_url: "https://x.okta.com",
  client_id: "old",
  client_secret: "stored-secret",
  default_role: "Editor",
};

describe("validateOidcConfigInput", () => {
  it("fills defaults", () => {
    const r = validateOidcConfigInput(valid);
    expect(r).toEqual({
      ok: true,
      config: expect.objectContaining({
        default_role: "Editor",
        groups_claim: "groups",
        client_secret: "secret",
      }),
    });
  });

  it("rejects non-object bodies", () => {
    expect(validateOidcConfigInput(null).ok).toBe(false);
    expect(validateOidcConfigInput("x").ok).toBe(false);
  });

  it("rejects missing issuer_url or client_id", () => {
    expect(validateOidcConfigInput({ ...valid, issuer_url: "" }).ok).toBe(false);
    expect(validateOidcConfigInput({ ...valid, client_id: "  " }).ok).toBe(false);
    expect(validateOidcConfigInput({ ...valid, issuer_url: 5 }).ok).toBe(false);
  });

  it("requires a secret without existing config", () => {
    expect(validateOidcConfigInput({ ...valid, client_secret: "" }).ok).toBe(false);
    expect(validateOidcConfigInput({ ...valid, client_secret: MASKED_SECRET }).ok).toBe(false);
  });

  it("keeps the stored secret when the mask is sent back", () => {
    const r = validateOidcConfigInput(
      {
        issuer_url: existing.issuer_url,
        client_id: existing.client_id,
        client_secret: MASKED_SECRET,
      },
      existing,
    );
    expect(r.ok && r.config.client_secret).toBe("stored-secret");
  });

  it("refuses the stored secret when the issuer URL changed", () => {
    const r = validateOidcConfigInput(
      {
        ...valid,
        issuer_url: "https://evil.example.com",
        client_id: "old",
        client_secret: MASKED_SECRET,
      },
      existing,
    );
    expect(r).toEqual({
      ok: false,
      message: "Enter the client secret again when you change the issuer URL or client ID",
    });
  });

  it("returns a fixed key with vars for the limit failures", () => {
    expect(validateOidcConfigInput({ ...valid, display_name: "x".repeat(41) })).toEqual({
      ok: false,
      message: "display_name must be at most {max} characters",
      vars: { max: 40 },
    });
    const mappings = Array.from({ length: 51 }, (_, i) => ({ group: `g${i}`, role: "Editor" }));
    expect(validateOidcConfigInput({ ...valid, role_mappings: mappings })).toEqual({
      ok: false,
      message: "role_mappings can have at most {max} entries",
      vars: { max: 50 },
    });
  });

  it("refuses the stored secret when the client ID changed", () => {
    const r = validateOidcConfigInput(
      { issuer_url: existing.issuer_url, client_id: "other", client_secret: MASKED_SECRET },
      existing,
    );
    expect(r.ok).toBe(false);
  });

  it("keeps the stored secret when the issuer differs only by a trailing slash", () => {
    const r = validateOidcConfigInput(
      { issuer_url: "https://x.okta.com/", client_id: "old", client_secret: MASKED_SECRET },
      existing,
    );
    expect(r.ok && r.config.client_secret).toBe("stored-secret");
  });

  it("accepts a new secret with a changed issuer", () => {
    const r = validateOidcConfigInput(
      { issuer_url: "https://new.okta.com", client_id: "old", client_secret: "fresh" },
      existing,
    );
    expect(r.ok && r.config.client_secret).toBe("fresh");
  });

  it("keeps the stored secret when the secret is omitted with existing", () => {
    const r = validateOidcConfigInput(
      { issuer_url: existing.issuer_url, client_id: existing.client_id },
      existing,
    );
    expect(r.ok && r.config.client_secret).toBe("stored-secret");
  });

  it("trims strings", () => {
    const r = validateOidcConfigInput({ ...valid, issuer_url: " https://a.b ", client_id: " c " });
    expect(r.ok && r.config.issuer_url).toBe("https://a.b");
    expect(r.ok && r.config.client_id).toBe("c");
  });

  it("validates role_mappings", () => {
    const bad = (m: unknown) => validateOidcConfigInput({ ...valid, role_mappings: m }).ok;
    expect(bad([{ group: "a", role: "Root" }])).toBe(false);
    expect(bad([{ group: " ", role: "Admin" }])).toBe(false);
    expect(bad("x")).toBe(false);
    expect(bad(Array.from({ length: 51 }, (_, i) => ({ group: `g${i}`, role: "Admin" })))).toBe(
      false,
    );
    expect(bad(Array.from({ length: 50 }, (_, i) => ({ group: `g${i}`, role: "Admin" })))).toBe(
      true,
    );
  });

  it("rejects an invalid default_role", () => {
    expect(validateOidcConfigInput({ ...valid, default_role: "Root" }).ok).toBe(false);
  });

  it("limits display_name to 40 characters", () => {
    expect(validateOidcConfigInput({ ...valid, display_name: "a".repeat(41) }).ok).toBe(false);
    expect(validateOidcConfigInput({ ...valid, display_name: "a".repeat(40) }).ok).toBe(true);
  });

  it("restricts scope characters", () => {
    expect(validateOidcConfigInput({ ...valid, scopes: "openid email profile groups" }).ok).toBe(
      true,
    );
    expect(validateOidcConfigInput({ ...valid, scopes: "openid;drop" }).ok).toBe(false);
    expect(validateOidcConfigInput({ ...valid, scopes: 'a"b' }).ok).toBe(false);
  });
});

describe("resolveMappedRole", () => {
  it("returns the highest-precedence role", () => {
    expect(
      resolveMappedRole(
        ["a", "b"],
        [
          { group: "a", role: "Editor" },
          { group: "b", role: "Admin" },
        ],
      ),
    ).toBe("Admin");
  });
  it("is case-sensitive", () => {
    expect(resolveMappedRole(["A"], [{ group: "a", role: "Admin" }])).toBeNull();
  });
  it("returns null for no groups or no mappings", () => {
    expect(resolveMappedRole([], [{ group: "a", role: "Admin" }])).toBeNull();
    expect(resolveMappedRole(["x"], undefined)).toBeNull();
  });
  it("exposes precedence", () => {
    expect(ROLE_PRECEDENCE).toEqual(["Admin", "Reviewer", "Editor", "Auditor"]);
  });
});
