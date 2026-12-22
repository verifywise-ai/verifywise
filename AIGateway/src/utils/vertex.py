"""Google Vertex AI provider keys: what a key row may hold and which models it serves.

A Vertex key is a project, a region and a service account key (JSON), or no key
at all, which means the gateway's own Google Cloud identity. LiteLLM's credential
loader also takes file paths and external_account configs, which can run a
program or call any URL, so only values that passed these checks are given to it.

No database or router imports: routers, resolvers and llm_service all use this.
"""

import json
import re
from typing import Iterator, Optional

import litellm
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from fastapi import HTTPException

VERTEX_PROVIDER = "vertex_ai"
# The "type" of a Google service account key, the only kind accepted
SERVICE_ACCOUNT_TYPE = "service_account"
GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token"
MAX_SERVICE_ACCOUNT_LENGTH = 20_000
MAX_LOCATION_LENGTH = 40
CALL_FAILED = "The Vertex AI call failed."
STORAGE_LINK_REFUSED = "Cloud Storage links (gs://) are not allowed on Google Vertex AI endpoints."
FILE_ID_REFUSED = "Encoded file IDs are not allowed on Google Vertex AI endpoints."
TOKENS_REFUSED = "Google Vertex AI embedding models take text, not token IDs."
# Each input is a call of its own on the models that take one input per call
MAX_SINGLE_INPUTS = 100
TOO_MANY_INPUTS = f"Send at most {MAX_SINGLE_INPUTS} texts per request to this model."

_OPTIONAL_FIELDS = ("project_id", "private_key_id", "client_id")
_PROJECT = re.compile(r"(?:[a-z0-9.-]+:)?[a-z][a-z0-9-]{4,28}[a-z0-9]")
# Becomes part of a hostname
_LOCATION = re.compile(r"[a-z]+(?:-[a-z]+)*[0-9]*")
_MODEL = re.compile(
    r"vertex_ai/(?:gemini-|claude-|text-embedding-|text-multilingual-embedding-)[a-z0-9.@-]+"
)
# Key material this long in an error text is a leak; shorter runs also occur by chance
_LEAK_LENGTH = 16
# Message fields whose text goes to the model as text, never as a file to open
_TEXT_FIELDS = frozenset({"content", "text", "thinking", "reasoning_content", "refusal"})


class VertexConfigError(ValueError):
    """A Vertex setting that cannot be used. The message is safe to show."""


class VertexRequestError(HTTPException):
    """A caller's request that must not go to Vertex AI: a 400, not a failed
    provider call, so there is no fallback. The message is safe to show."""

    def __init__(self, detail: str):
        super().__init__(status_code=400, detail=detail)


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


def _has_storage_link(value: str) -> bool:
    """LiteLLM looks for "gs://" anywhere in a media address, not only at its start."""
    lowered = value.lower()
    return "gs://" in lowered or lowered.strip().startswith("gs:")


def _is_encoded_file_id(value: str) -> bool:
    """Whether LiteLLM would decode this file ID, which can hold any address, a gs:// link included."""
    # Loads LiteLLM's proxy package, as LiteLLM itself does on the first chat call
    from litellm.proxy.openai_files_endpoints.common_utils import (
        is_base64_encoded_unified_file_id,
        is_model_embedded_id,
    )

    return bool(is_base64_encoded_unified_file_id(value) or is_model_embedded_id(value))


def _strings(value) -> Iterator[tuple[Optional[str], str]]:
    """Every string in a JSON value with its field name (None for a list item)."""
    pending = [(None, value)]
    while pending:
        field, item = pending.pop()
        if isinstance(item, str):
            yield field, item
        elif isinstance(item, dict):
            source = item.get("source")
            if item.get("type") == "document" and isinstance(source, dict) and source.get("type") == "text":
                # A document given as plain text
                item = {**item, "source": {k: v for k, v in source.items() if k != "data"}}
            # A tool call's arguments are the model's own output, sent back as data
            pending.extend((key, inner) for key, inner in item.items() if key != "arguments")
        elif isinstance(item, (list, tuple)):
            pending.extend((None, inner) for inner in item)


def check_messages(messages) -> None:
    """Refuse chat messages that make Google open a Cloud Storage object.

    Google opens a gs:// link with the project's own access, not the caller's.
    Every field is checked, not only the ones LiteLLM reads links from today.
    Text may mention a link.
    """
    for field, value in _strings(messages):
        if field in _TEXT_FIELDS:
            continue
        if _has_storage_link(value):
            raise VertexRequestError(STORAGE_LINK_REFUSED)
        if field == "file_id" and _is_encoded_file_id(value):
            raise VertexRequestError(FILE_ID_REFUSED)


def takes_one_embedding_input(model: str) -> bool:
    """Whether a Vertex embedding call must hold one input.

    Google takes one text per call for gemini-embedding-001, and answers a
    gemini-embedding-2 call with one vector however many inputs it holds.
    """
    return model.startswith(f"{VERTEX_PROVIDER}/gemini-embedding")


def check_embedding_input(model: str, value) -> None:
    """Refuse embedding input that Vertex AI must not or cannot take.

    A Cloud Storage object is not opened, as in check_messages; here LiteLLM
    also turns a text that starts with gs:// into a file. Token IDs reach
    Google as numbers where it expects text.
    """
    for field, item in _strings(value):
        if field is None or field in _TEXT_FIELDS:
            refused = item.lstrip()[:5].lower() == "gs://"
        else:
            refused = _has_storage_link(item)
        if refused:
            raise VertexRequestError(STORAGE_LINK_REFUSED)
    if isinstance(value, list):
        if any(isinstance(item, (int, list)) for item in value):
            raise VertexRequestError(TOKENS_REFUSED)
        if len(value) > MAX_SINGLE_INPUTS and takes_one_embedding_input(model):
            raise VertexRequestError(TOO_MANY_INPUTS)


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
