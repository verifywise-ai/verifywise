"""SSL options of the PostgreSQL connection, for migrations and the running app.

DB_SSL_MODE uses PostgreSQL's own names:
    disable      no SSL
    require      encrypted, the server's certificate is not checked
    verify-ca    encrypted, the certificate must come from DB_SSL_CA_FILE
    verify-full  as verify-ca, and it must name DB_HOST. Without DB_SSL_CA_FILE
                 the public certificate authorities count.

Unset, the driver decides: it uses SSL when the server offers it. The backend
reads the same two variables (Servers/database/config/databaseSsl.js).
"""

import os
import ssl

MODES = ("disable", "require", "verify-ca", "verify-full")


def database_ssl() -> dict:
    """The driver's connect arguments for SSL; empty leaves its default."""
    mode = os.environ.get("DB_SSL_MODE", "").strip().lower()
    ca_file = os.environ.get("DB_SSL_CA_FILE", "").strip()

    if not mode:
        return {}
    if mode not in MODES:
        raise ValueError(f"DB_SSL_MODE must be one of {', '.join(MODES)}")
    if mode == "disable":
        return {"ssl": False}
    if mode == "require":
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return {"ssl": context}
    if mode == "verify-ca" and not ca_file:
        raise ValueError("DB_SSL_MODE=verify-ca needs DB_SSL_CA_FILE")
    context = ssl.create_default_context(cafile=ca_file or None)
    # The certificate authority is still checked; only the name is not.
    context.check_hostname = mode == "verify-full"
    return {"ssl": context}
