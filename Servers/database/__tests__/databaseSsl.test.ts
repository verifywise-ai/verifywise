import fs from "fs";
import os from "os";
import path from "path";
import { databaseSsl } from "../config/databaseSsl";

describe("databaseSsl", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "database-ssl-"));
  const caFile = path.join(dir, "ca.pem");

  beforeAll(() => fs.writeFileSync(caFile, "the CA"));
  afterAll(() => fs.rmSync(dir, { recursive: true }));

  it("keeps the older variables when no mode is set", () => {
    expect(databaseSsl({})).toBe(false);
    expect(databaseSsl({ DB_SSL: "false" })).toBe(false);
    expect(databaseSsl({ DB_SSL: "true" })).toEqual({ require: true, rejectUnauthorized: false });
    expect(databaseSsl({ DB_SSL: "true", REJECT_UNAUTHORIZED: "true" })).toEqual({
      require: true,
      rejectUnauthorized: true,
    });
  });

  it("lets the mode win over DB_SSL", () => {
    expect(databaseSsl({ DB_SSL: "true", DB_SSL_MODE: "disable" })).toBe(false);
    expect(databaseSsl({ DB_SSL: "false", DB_SSL_MODE: "require" })).toEqual({
      require: true,
      rejectUnauthorized: false,
    });
  });

  it("verify-ca checks the certificate authority and not the name", () => {
    const ssl = databaseSsl({ DB_SSL_MODE: "verify-ca", DB_SSL_CA_FILE: caFile });
    expect(ssl).toMatchObject({ rejectUnauthorized: true, ca: "the CA" });
    expect(ssl && ssl.checkServerIdentity?.()).toBeUndefined();
    expect(ssl).toHaveProperty("checkServerIdentity");
  });

  it("verify-full leaves the name check on, with or without a CA file", () => {
    expect(databaseSsl({ DB_SSL_MODE: "Verify-Full", DB_SSL_CA_FILE: caFile })).toEqual({
      require: true,
      rejectUnauthorized: true,
      ca: "the CA",
    });
    expect(databaseSsl({ DB_SSL_MODE: "verify-full" })).toEqual({
      require: true,
      rejectUnauthorized: true,
    });
  });

  it("refuses what it cannot apply instead of connecting with less", () => {
    expect(() => databaseSsl({ DB_SSL_MODE: "on" })).toThrow("DB_SSL_MODE must be one of");
    expect(() => databaseSsl({ DB_SSL_MODE: "verify-ca" })).toThrow("DB_SSL_CA_FILE");
    expect(() =>
      databaseSsl({ DB_SSL_MODE: "verify-full", DB_SSL_CA_FILE: path.join(dir, "missing.pem") }),
    ).toThrow("ENOENT");
  });
});
