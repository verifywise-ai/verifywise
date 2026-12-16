const mockQuery = jest.fn();
jest.mock("../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));

import {
  getSSOCapableOrganizationsQuery,
  getSSOOrganizationProvidersQuery,
} from "./ssoConfig.utils";

// Both lists are served to the login page before sign-in, so they may name
// only organizations that turned SSO on.
describe("public SSO organization lists", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue([[], 0]);
  });

  it("the provider list joins only enabled SSO configurations", async () => {
    await getSSOOrganizationProvidersQuery();

    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toMatch(
      /\bJOIN sso_configurations s ON s\.organization_id = o\.id AND s\.is_enabled = TRUE/,
    );
    expect(sql).not.toMatch(/LEFT JOIN/);
  });

  it("the single-provider list joins only that provider's enabled configuration", async () => {
    await getSSOCapableOrganizationsQuery("AzureAD");

    const [sql, options] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/s\.provider = :provider AND s\.is_enabled = TRUE/);
    expect(sql).not.toMatch(/LEFT JOIN/);
    expect(options.replacements).toEqual({ provider: "AzureAD" });
  });
});
