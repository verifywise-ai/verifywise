"""Google Vertex AI provider keys: what a key row may hold and which models it serves.

A Vertex key is a project, a region and a service account key (JSON), or no key
at all, which means the gateway's own Google Cloud identity. LiteLLM's credential
loader also takes file paths and external_account configs, which can run a
program or call any URL, so only values that passed these checks are given to it.

No database or router imports: routers, resolvers and llm_service all use this.
"""

import json
import re
from typing import Optional

import litellm
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key

VERTEX_PROVIDER = "vertex_ai"
# The "type" of a Google service account key, the only kind accepted
SERVICE_ACCOUNT_TYPE = "service_account"
GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token"
MAX_SERVICE_ACCOUNT_LENGTH = 20_000
MAX_LOCATION_LENGTH = 40
CALL_FAILED = "The Vertex AI call failed."

_OPTIONAL_FIELDS = ("project_id", "private_key_id", "client_id")
_PROJECT = re.compile(r"(?:[a-z0-9.-]+:)?[a-z][a-z0-9-]{4,28}[a-z0-9]")
# Becomes part of a hostname
_LOCATION = re.compile(r"[a-z]+(?:-[a-z]+)*[0-9]*")
_MODEL = re.compile(
    r"vertex_ai/(?:gemini-|claude-|text-embedding-|text-multilingual-embedding-)[a-z0-9.@-]+"
)
# Key material this long in an error text is a leak; shorter runs also occur by chance
_LEAK_LENGTH = 16


class VertexConfigError(ValueError):
    """A Vertex setting that cannot be used. The message is safe to show."""


def _parse_service_account(raw) -> dict:
    """The JSON object of a service account key with an email and a private key."""
    if not isinstance(raw, str):
        raise VertexConfigError("The service account key must be text.")
    if len(raw) > MAX_SERVICE_ACCOUNT_LENGTH:
        raise VertexConfigError("The service account key is too long.")
    try:
        account = json.loads(raw)
    except (ValueError, RecursionError):
        account = None
    if not isinstance(account, dict):
        raise VertexConfigError("The service account key must be the JSON key file's content.")
    if account.get("type") != SERVICE_ACCOUNT_TYPE:
        raise VertexConfigError(f"The key must be a service account key (type {SERVICE_ACCOUNT_TYPE}).")
    for field in ("client_email", "private_key"):
        value = account.get(field)
        if not isinstance(value, str) or not value.strip():
            raise VertexConfigError(f"The service account key has no {field}.")
    return account


def _is_rsa_key(pem: str) -> bool:
    try:
        return isinstance(load_pem_private_key(pem.encode(), password=None), RSAPrivateKey)
    except (ValueError, TypeError, UnsupportedAlgorithm):
        return False


def clean_service_account(raw: str) -> str:
    """The key as it is stored: only the known fields, with Google's token address."""
    account = _parse_service_account(raw)
    if not _is_rsa_key(account["private_key"]):
        raise VertexConfigError("The private key in the service account key cannot be read.")
    cleaned = {
        "type": SERVICE_ACCOUNT_TYPE,
        "private_key": account["private_key"],
        "client_email": account["client_email"],
        "token_uri": GOOGLE_TOKEN_URI,
    }
    cleaned.update({f: account[f] for f in _OPTIONAL_FIELDS if isinstance(account.get(f), str)})
    return json.dumps(cleaned)


def service_account_email(stored: str) -> str:
    """The client_email of a stored key. Raises when the value is not a service account key."""
    return _parse_service_account(stored)["client_email"]


def clean_project(raw) -> str:
    if not isinstance(raw, str) or not _PROJECT.fullmatch(raw):
        raise VertexConfigError("Enter a valid Google Cloud project ID.")
    return raw


def clean_location(raw) -> str:
    if not isinstance(raw, str) or len(raw) > MAX_LOCATION_LENGTH or not _LOCATION.fullmatch(raw):
        raise VertexConfigError("Enter a valid Google Cloud region, such as us-central1 or global.")
    return raw


def is_vertex_model(model: str) -> bool:
    """Whether a Vertex endpoint may use this model: Gemini, Claude or Google text embeddings."""
    return isinstance(model, str) and _MODEL.fullmatch(model) is not None


def _catalog_entries(model: str) -> list[dict]:
    """LiteLLM's entries for a Vertex model; it lists some without the provider prefix."""
    names = (model, model.removeprefix(f"{VERTEX_PROVIDER}/"))
    return [litellm.model_cost[name] for name in names if litellm.model_cost.get(name)]


def is_free_model(model: str) -> bool:
    """Whether LiteLLM lists the model with a price of zero, as opposed to no price."""
    prices = [
        entry.get(field) for entry in _catalog_entries(model)
        for field in ("input_cost_per_token", "output_cost_per_token")
    ]
    known = [price for price in prices if price is not None]
    return bool(known) and not any(known)


def region_problem(model: str, location: str) -> Optional[str]:
    """Why the model cannot be called in this region, or None.

    LiteLLM silently sends such a call to another region, so it is refused
    instead.
    """
    for entry in _catalog_entries(model):
        regions = entry.get("supported_regions")
        if regions and location not in regions:
            return f"The model {model} is not offered in the region {location}."
    return None


def resolves_to_vertex(model: str) -> bool:
    """Whether LiteLLM would send this model to Vertex AI.

    A bare "gemini-2.5-flash" does, without any prefix. A name LiteLLM cannot
    place fails before anything is sent, so there the name itself decides.
    """
    try:
        provider = litellm.get_llm_provider(model)[1]
    except Exception:
        provider = model
    return str(provider or "").startswith(VERTEX_PROVIDER)


def safe_error_text(text: str, credentials: Optional[str]) -> str:
    """The error text, or a fixed message when it holds any part of the private key."""
    if not credentials:
        return text
    pem = _parse_service_account(credentials)["private_key"]
    body = "".join(line.strip() for line in pem.splitlines() if "-----" not in line)
    # Line breaks may be real or escaped (JSON, repr)
    flat = re.sub(r"\\+[nr]|\s", "", text)
    leaked = any(
        body[i:i + _LEAK_LENGTH] in flat for i in range(max(1, len(body) - _LEAK_LENGTH + 1))
    )
    return CALL_FAILED if leaked or "PRIVATEKEY" in flat else text
