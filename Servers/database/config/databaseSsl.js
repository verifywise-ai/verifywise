const fs = require("fs");

/**
 * SSL options of the PostgreSQL connection, for migrations and the running app.
 *
 * DB_SSL_MODE uses PostgreSQL's own names:
 *   disable      no SSL
 *   require      encrypted, the server's certificate is not checked
 *   verify-ca    encrypted, the certificate must come from DB_SSL_CA_FILE
 *   verify-full  as verify-ca, and it must name DB_HOST. Without
 *                DB_SSL_CA_FILE the public certificate authorities count.
 *
 * Unset, the older DB_SSL=true applies, with REJECT_UNAUTHORIZED=true to check
 * the certificate. The AI Gateway and EvalServer read the same two variables
 * (database/db_ssl.py).
 */
const MODES = ["disable", "require", "verify-ca", "verify-full"];

function databaseSsl(env = process.env) {
  const mode = (env.DB_SSL_MODE ?? "").trim().toLowerCase();
  const caFile = (env.DB_SSL_CA_FILE ?? "").trim();

  if (!mode) {
    if (env.DB_SSL !== "true") return false;
    return { require: true, rejectUnauthorized: env.REJECT_UNAUTHORIZED === "true" };
  }
  if (!MODES.includes(mode)) {
    throw new Error(`DB_SSL_MODE must be one of ${MODES.join(", ")}`);
  }
  if (mode === "disable") return false;
  if (mode === "require") {
    // Reviewed: "require" means encrypted without a certificate check, as in
    // PostgreSQL itself. verify-ca and verify-full check it.
    // nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
    return { require: true, rejectUnauthorized: false };
  }
  if (mode === "verify-ca" && !caFile) {
    throw new Error("DB_SSL_MODE=verify-ca needs DB_SSL_CA_FILE");
  }
  return {
    require: true,
    rejectUnauthorized: true,
    ...(caFile ? { ca: fs.readFileSync(caFile, "utf8") } : {}),
    // The certificate authority is still checked; only the name is not.
    ...(mode === "verify-ca" ? { checkServerIdentity: () => undefined } : {}),
  };
}

module.exports = { databaseSsl };
