/**
 * Tests for the one-time token query layer (password reset links).
 *
 * These exercise the real queries against a mocked `sequelize`, asserting the
 * predicates the link lifecycle depends on: a new link cancels every earlier
 * unconsumed one for the same email in the same transaction as its INSERT,
 * and consuming a link stays single-use and unexpired-only.
 */

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

const transaction = { id: "tx" };

jest.mock("../../database/db", () => ({
  __esModule: true,
  sequelize: {
    query: jest.fn(),
    transaction: jest.fn(async (callback: (t: unknown) => Promise<unknown>) =>
      callback(transaction),
    ),
  },
}));

import {
  consumeOneTimeToken,
  revokeUnconsumedOneTimeTokens,
  storeOneTimeToken,
} from "../oneTimeToken.utils";
import { sequelize } from "../../database/db";

const mockQuery = sequelize.query as unknown as jest.Mock<(...args: any[]) => Promise<any>>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock;

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim().toLowerCase();
const sqlOf = (call: number) => normalize(mockQuery.mock.calls[call][0] as string);
const optionsOf = (call: number) => mockQuery.mock.calls[call][1] as any;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue([[], 0]);
  mockTransaction.mockClear();
});

describe("revokeUnconsumedOneTimeTokens", () => {
  it("marks every unconsumed token for the email and purpose consumed", async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 3 }, { id: 4 }], 2]);

    const cancelled = await revokeUnconsumedOneTimeTokens(
      "Ada@Example.com",
      "password_reset",
      transaction as any,
    );

    expect(cancelled).toBe(2);
    const sql = sqlOf(0);
    expect(sql).toContain("update one_time_tokens set consumed_at = now()");
    expect(sql).toContain("lower(email) = lower(:email)");
    expect(sql).toContain("purpose = :purpose");
    expect(sql).toContain("consumed_at is null");
    expect(optionsOf(0)).toEqual({
      replacements: { email: "Ada@Example.com", purpose: "password_reset" },
      transaction,
    });
  });
});

describe("storeOneTimeToken", () => {
  it("with replaceEarlier, cancels earlier unconsumed tokens, then inserts the new hash, in one transaction", async () => {
    const expiresAt = new Date("2030-01-01T00:00:00Z");

    await storeOneTimeToken({
      token: "raw-token",
      email: "ada@example.com",
      purpose: "password_reset",
      expiresAt,
      replaceEarlier: true,
    });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledTimes(2);

    expect(sqlOf(0)).toContain("update one_time_tokens set consumed_at = now()");
    expect(optionsOf(0).replacements).toEqual({
      email: "ada@example.com",
      purpose: "password_reset",
    });
    expect(optionsOf(0).transaction).toBe(transaction);

    expect(sqlOf(1)).toContain("insert into one_time_tokens");
    const insert = optionsOf(1);
    expect(insert.transaction).toBe(transaction);
    expect(insert.replacements.email).toBe("ada@example.com");
    expect(insert.replacements.purpose).toBe("password_reset");
    expect(insert.replacements.expiresAt).toBe(expiresAt);
    // Only the hash is stored, never the raw token.
    expect(insert.replacements.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(insert.replacements.tokenHash).not.toBe("raw-token");
  });

  it("leaves earlier tokens alone without replaceEarlier (the public Forgot password form)", async () => {
    await storeOneTimeToken({
      token: "raw-token",
      email: "ada@example.com",
      purpose: "password_reset",
      expiresAt: new Date("2030-01-01T00:00:00Z"),
    });

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(sqlOf(0)).toContain("insert into one_time_tokens");
  });

  it("does not insert when cancelling the earlier tokens fails", async () => {
    mockQuery.mockRejectedValueOnce(new Error("db down"));

    await expect(
      storeOneTimeToken({
        token: "raw-token",
        email: "ada@example.com",
        purpose: "password_reset",
        expiresAt: new Date(),
        replaceEarlier: true,
      }),
    ).rejects.toThrow("db down");
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe("consumeOneTimeToken", () => {
  it("consumes only an unconsumed, unexpired token of the right purpose", async () => {
    const row = { id: 1, email: "ada@example.com" };
    mockQuery.mockResolvedValueOnce([[row], 1]);

    const consumed = await consumeOneTimeToken("raw-token", "password_reset", transaction as any);

    expect(consumed).toBe(row);
    const sql = sqlOf(0);
    expect(sql).toContain("token_hash = :tokenhash");
    expect(sql).toContain("consumed_at is null");
    expect(sql).toContain("expires_at > now()");
    expect(optionsOf(0).transaction).toBe(transaction);
  });

  it("returns null when no row matches", async () => {
    expect(await consumeOneTimeToken("raw-token", "password_reset")).toBeNull();
  });
});
