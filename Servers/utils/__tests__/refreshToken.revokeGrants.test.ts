/**
 * A password reset and a removal from an organization end the user's MCP
 * client connections too (oauth_grants), not only their console sessions.
 */
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { sequelize } from "../../database/db";
import { revokeAllUserTokens, revokeUserOrganizationTokens } from "../refreshToken.utils";

const query = sequelize.query as unknown as jest.Mock;
const transaction = {} as never;

beforeEach(() => query.mockReset().mockResolvedValue([[], 0]));

describe("refresh token revocation", () => {
  it("revokes every MCP connection of a user whose password is reset", async () => {
    await revokeAllUserTokens(7, transaction);
    const statements = query.mock.calls.map(([sql]) => sql as string);
    expect(statements.some((sql) => sql.includes("UPDATE refresh_tokens"))).toBe(true);
    const grants = query.mock.calls.find(([sql]) => (sql as string).includes("oauth_grants"));
    expect(grants?.[0]).toMatch(/WHERE user_id = :userId AND revoked_at IS NULL/);
    expect(grants?.[1]).toMatchObject({ replacements: { userId: 7 }, transaction });
  });

  it("revokes only that organization's MCP connections on removal", async () => {
    await revokeUserOrganizationTokens(7, 3, transaction);
    const grants = query.mock.calls.find(([sql]) => (sql as string).includes("oauth_grants"));
    expect(grants?.[0]).toMatch(/user_id = :userId AND organization_id = :organizationId/);
    expect(grants?.[1]).toMatchObject({
      replacements: { userId: 7, organizationId: 3 },
      transaction,
    });
  });
});
