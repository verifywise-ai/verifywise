"""
Redact credentials from provider error text before it leaves the gateway.

A copy of EvalServer's redact_secrets (EvalServer/src/utils/error_detection.py); the two
services deploy separately. The patterns are the same, the structure is not: here they are
a list of steps (SECRET_STEPS), because the log redaction has to know where a secret was. A
change to a pattern goes into both, and what they replace has to stay the same:
AIGateway/tests/test_redaction.py and EvalServer's tests use the same cases.
"""

import re

# A value after password/secret/api_key/access_token is always redacted. After Bearer/Basic
# or a bare key/token it is redacted only when it looks like a credential, so error text
# such as "Unexpected token: <" or "Missing required key: messages_template" keeps its cause.
_TOKEN = r"[A-Za-z0-9._~+/=-]"
_SCHEME_VALUE = re.compile(r"(?i)\b(bearer|basic)(\s+)(" + _TOKEN + r"{8,})")
# A label starts after a non-alphanumeric character, so "OPENAI_API_KEY=" still matches.
_LABEL_START = r"(?<![A-Za-z0-9])"
_STRONG_LABEL_VALUE = re.compile(
    r"(?i)" + _LABEL_START + r"(password|passwd|secret|client[_-]?secret|api[_-]?key|access[_-]?token|auth[_-]?token)"
    r"([\"']?\s*[:=]\s*[\"']?)([^\s\"',;&]+)"
)
# A key or token query parameter in a URL the error echoes (Gemini sends ?key=...): the
# value is redacted whatever it looks like
_QUERY_SECRET = re.compile(r"(?i)([?&](?:key|api[_-]?key|access[_-]?token|token)=)[^&\s\"'#]+")
# user:password@ in a URL the error echoes (a proxy or api_base URL)
_URL_USERINFO = re.compile(r"(://[^/\s:@]*:)(\S+)(@)(?=[^@\s]*(?:\s|$))")
_WEAK_LABEL_VALUE = re.compile(
    r"(?i)" + _LABEL_START + r"(key|token)([\"']?\s*[:=]\s*[\"']?)(" + _TOKEN + r"{12,})"
)
_PREFIXED_SECRETS = [
    # A JWT: three to five parts, the first of them a JSON object. GitHub's installation
    # tokens can be one behind "ghs_<number>_", so this comes before their own pattern.
    # The lookbehind and the possessive repeats keep the search linear.
    re.compile(
        r"(?<![A-Za-z0-9_-])(?:ghs_[0-9]{1,20}_)?eyJ[A-Za-z0-9_-]{10,}+(?:\.[A-Za-z0-9_-]{10,}+){2,4}"
    ),
    re.compile(r"\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}"),
    re.compile(r"\b(?:hf|gsk|gh[pousr]|github_pat)_[A-Za-z0-9_]{10,}"),
    # Slack: xoxb-, xoxp-, xoxe-, also xoxe.xoxp-, and the app token xapp-1-
    re.compile(r"\b(?:(?:xoxe\.)?xox[abceprs][-_]|xapp-[0-9]-)[A-Za-z0-9_-]{10,}"),
    # GitLab, whose newer tokens end in a dotted version and checksum
    re.compile(r"\bglpat-[A-Za-z0-9_-]{16,}(?:\.[0-9a-z]{2}\.[0-9a-z]{7,})?"),
    # Stripe. sk_test_mode_enabled is a name, not a key.
    re.compile(r"\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}"),
    re.compile(r"\bwhsec_[A-Za-z0-9+/]{16,}={0,2}"),
    # SendGrid: the first part always has 22 characters, which keeps names in code out
    re.compile(r"\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{16,}"),
    re.compile(r"\bnpm_[A-Za-z0-9]{30,}"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{10,}"),
    re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    re.compile(r"\bxai-[A-Za-z0-9]{8,}"),
]

# A shorter key would also match ordinary words in the error text
MIN_LITERAL_KEY_LENGTH = 8


def _looks_like_secret(value: str) -> bool:
    """A credential has a digit, mixed case, base64 padding, or is very long."""
    return (
        len(value) >= 24
        or any(c.isdigit() for c in value)
        or (any(c.isupper() for c in value) and any(c.islower() for c in value))
        or value.endswith("=")
    )


def _value(group: int, only_like_a_secret: bool = False):
    def span(match: "re.Match[str]") -> "tuple[int, int] | None":
        if only_like_a_secret and not _looks_like_secret(match[group]):
            return None
        return match.span(group)

    return span


# In the order they are applied: a pattern, and which part of a match is the secret
# (None: this match is not one).
SECRET_STEPS = [
    (_QUERY_SECRET, lambda match: (match.end(1), match.end())),
    (_URL_USERINFO, _value(2)),
    (_STRONG_LABEL_VALUE, _value(3)),
    (_SCHEME_VALUE, _value(3, only_like_a_secret=True)),
    (_WEAK_LABEL_VALUE, _value(3, only_like_a_secret=True)),
    *((pattern, _value(0)) for pattern in _PREFIXED_SECRETS),
]


def redact_secrets(text: str, known_secret: str = "") -> str:
    """Replace credential-looking values, and known_secret itself, with [redacted]."""
    if len(known_secret) >= MIN_LITERAL_KEY_LENGTH:
        text = text.replace(known_secret, "[redacted]")

    for pattern, secret in SECRET_STEPS:

        def _redacted(match: "re.Match[str]") -> str:
            span = secret(match)
            if span is None:
                return match[0]
            start, end = span[0] - match.start(), span[1] - match.start()
            return f"{match[0][:start]}[redacted]{match[0][end:]}"

        text = pattern.sub(_redacted, text)
    return text
