"""Texts for the tests of the credential patterns (utils/redaction.py)."""

# Made up, and put together here so that no scanner of secrets takes this file for a leak.
_B62 = "aZ3kQ9xL2mV7pR4tY8wB6nC1dF5gH0jKsW"
_JWT = ".".join(("ey" + "J" + _B62[:20], "ey" + "J" + _B62[4:30], _B62 + "_-" + _B62[:7]))
PREFIXED = {
    "slack bot": "xox" + "b-123456789012-1234567890123-" + _B62[:24],
    "slack user": "xox" + "p-123456789012-1234567890123-" + _B62[:32],
    "slack app": "xox" + "a-2-123456789012-" + _B62[:20],
    "slack refresh": "xox" + "r-123456789012-" + _B62[:20],
    "slack workspace": "xox" + "s-123456789012-" + _B62[:20],
    "slack expiring refresh": "xox" + "e-1-" + _B62,
    "slack expiring": "xox" + "e.xox" + "p-1-" + _B62,
    "slack app level": "xap" + "p-1-A0123456789-1234567890123-" + _B62,
    "gitlab": "glp" + "at-" + _B62[:20],
    "gitlab with checksum": "glp" + "at-" + _B62[:27] + ".01.0a1b2c3d4",
    "stripe live": "sk_" + "live_" + _B62[:24],
    "stripe test": "sk_" + "test_" + _B62[:24],
    "stripe restricted": "rk_" + "live_" + _B62[:24],
    "stripe publishable": "pk_" + "live_" + _B62[:24],
    "stripe webhook": "whs" + "ec_" + _B62[:32],
    "webhook in base64": "whs" + "ec_" + _B62[:20] + "+/" + _B62[:9] + "=",
    "sendgrid": "SG" + "." + _B62[:22] + "." + _B62 + "-_" + _B62[:7],
    "npm": "np" + "m_" + _B62 + "xY",
    "github server": "gh" + "s_" + _B62,
    "github server jwt": "gh" + "s_123456_" + _JWT,
    "github user": "gh" + "u_" + _B62,
    "github refresh": "gh" + "r_" + _B62 + _B62,
    "jwt": _JWT,
    "jwt, encrypted": ".".join(("ey" + "J" + _B62[:20], _B62, _B62[:16], _B62 + _B62, _B62[:22])),
}
ORDINARY = [
    "Upgrade from 1.2.3 to 2.0.0-rc.1, see CHANGELOG.md.",
    "npm_config_registry and npm_package_version are set by npm_lifecycle_event",
    "sk_test_mode_enabled is off; pk_live_checkout_button is shown",
    "whsec_ is how the secret of a webhook begins, glpat- a token of GitLab",
    "using SG.Services.Authentication.TokenProvider;",
    "SG.AuthenticationService.ConfigurationManager.Load()",
    "xoxo-hugs-and-kisses-to-everyone",
    "xapp-symbolic-icons 1.8.2 and xapp-status-applet",
    "The logs_archive, ghu_ and ghs_total are columns",
    "archive.tar.gz, app.module.component.ts, www.docs.example.com",
    "eyJ is how the base64 of a JSON object begins",
    "data.eyJob.results.map(row => row.id)",
    "slack.WebClient(timeout=30).chat_postMessage(channel=channel_id)",
]

# Repeated to a long text, each makes some pattern begin a match again and again.
NEAR_MISSES = [
    "eyJ", "-eyJ", ".eyJ", "eyJ-", " eyJ", "eyJabcdefghijk.", "eyJabcdefghijk.eyJabcdefghijk ", "eyJabcdefghijk..",
    "ghs_1_eyJ", "ghs_1_eyJabcdefghijk.", "ghs_", "xoxe.", "xoxe.xoxb-", "xoxb-", "xoxb-a ", "xapp-1-", "glpat-",
    "glpat-a.", "glpat-abcdefghijklmnop.", "glpat-abcdefghijklmnop.01.", "sk_live_", "sk_live_a", "whsec_", "whsec_a/=",
    "SG.", "SG.abcdefghijklmnopqrstuv.", "SG.SG", "npm_", "npm_a", "a", "a.", "-",
]
