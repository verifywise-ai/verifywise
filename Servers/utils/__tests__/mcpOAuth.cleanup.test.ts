/**
 * The daily MCP sign-in cleanup deletes in an order that lets one run finish
 * the job: tokens, then the connections they kept alive, then clients.
 */
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { sequelize } from "../../database/db";
import { pruneMcpOAuthDataQuery } from "../mcpOAuth.utils";

const query = sequelize.query as unknown as jest.Mock;

describe("pruneMcpOAuthDataQuery", () => {
  beforeEach(() => {
    query
      .mockReset()
      .mockResolvedValueOnce([[{ n: 4 }], null])
      .mockResolvedValueOnce([[{ n: 3 }], null])
      .mockResolvedValueOnce([[{ n: 2 }], null])
      .mockResolvedValueOnce([[{ n: 1 }], null]);
  });

  it("deletes codes, tokens, connections, then clients and counts each", async () => {
    expect(await pruneMcpOAuthDataQuery()).toEqual({
      authorizationCodes: 4,
      refreshTokens: 3,
      grants: 2,
      clients: 1,
    });
    const tables = query.mock.calls.map(([sql]) => (sql as string).match(/DELETE FROM (\w+)/)![1]);
    expect(tables).toEqual([
      "oauth_authorization_codes",
      "oauth_refresh_tokens",
      "oauth_grants",
      "oauth_clients",
    ]);
  });

  it("keeps refresh tokens until they expire, rotated or not", async () => {
    await pruneMcpOAuthDataQuery();
    const tokens = query.mock.calls[1][0] as string;
    expect(tokens).toMatch(/WHERE expires_at < now\(\) RETURNING 1/);
    expect(tokens).not.toMatch(/rotated_at/);
  });

  it("removes only clients that nothing uses and that are over 30 days old", async () => {
    await pruneMcpOAuthDataQuery();
    const clients = query.mock.calls[3][0] as string;
    expect(clients).toMatch(/created_at < now\(\) - interval '30 days'/);
    expect(clients).toMatch(/NOT EXISTS \(SELECT 1 FROM oauth_grants/);
    expect(clients).toMatch(/NOT EXISTS \(SELECT 1 FROM oauth_authorization_codes/);
  });
});
