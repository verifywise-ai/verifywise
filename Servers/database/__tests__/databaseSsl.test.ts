import fs from "fs";
import os from "os";
import path from "path";
import { databaseSsl } from "../config/databaseSsl";

// Reviewed: the expected result of "require", which does not check the certificate.
// nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
const UNCHECKED = { require: true, rejectUnauthorized: false };

describe("databaseSsl", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "database-ssl-"));
  const caFile = path.join(dir, "ca.pem");

  beforeAll(() => fs.writeFileSync(caFile, "the CA"));
  afterAll(() => fs.rmSync(dir, { recursive: true }));

  it("keeps the older variables when no mode is set", () => {
    expect(databaseSsl({})).toBe(false);
    expect(databaseSsl({ DB_SSL: "false" })).toBe(false);
    expect(databaseSsl({ DB_SSL: "true" })).toEqual(UNCHECKED);
    expect(databaseSsl({ DB_SSL: "true", REJECT_UNAUTHORIZED: "true" })).toEqual({
      require: true,
      rejectUnauthorized: true,
    });
  });

  it("lets the mode win over DB_SSL", () => {
    expect(databaseSsl({ DB_SSL: "true", DB_SSL_MODE: "disable" })).toBe(false);
    expect(databaseSsl({ DB_SSL: "false", DB_SSL_MODE: "require" })).toEqual(UNCHECKED);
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

describe("database config", () => {
  const saved = { ...process.env };
  const load = () => {
    let config: any;
    jest.isolateModules(() => {
      config = require("../config/config");
    });
    return config;
  };

  afterEach(() => {
    process.env = { ...saved };
  });

  it.each(["development", "test", "production"])("applies DB_SSL_MODE in %s", (name) => {
    process.env.DB_SSL_MODE = "require";
    expect(load()[name].dialectOptions.ssl).toEqual(UNCHECKED);
  });

  it("leaves development and test alone when it is not set", () => {
    process.env.DB_SSL_MODE = "";
    process.env.DB_SSL = "true";
    const config = load();
    expect(config.development).not.toHaveProperty("dialectOptions");
    expect(config.test).not.toHaveProperty("dialectOptions");
    expect(config.production.dialectOptions.ssl).toBeTruthy();
  });
});
