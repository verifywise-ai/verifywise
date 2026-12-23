"""Validation of a Google Vertex AI key: service account JSON, project, region, model.

LiteLLM's own credential loader also accepts file paths and external_account
configs, and the region becomes part of a hostname, so nothing reaches LiteLLM
that did not pass these checks. Errors never quote the input.
"""

import json
import os
import sys

import litellm
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from utils import vertex  # noqa: E402
from utils.vertex import SERVICE_ACCOUNT_TYPE, VertexConfigError  # noqa: E402


def _pem(key, encryption=None) -> str:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        encryption or serialization.NoEncryption(),
    ).decode()


RSA_KEY = rsa.generate_private_key(65537, 3072)
PEM = _pem(RSA_KEY)


def _account(**over) -> dict:
    account = {
        "type": SERVICE_ACCOUNT_TYPE,
        "project_id": "proj-one",
        "private_key_id": "kid",
        "private_key": PEM,
        "client_email": "gw@proj-one.iam.gserviceaccount.com",
        "client_id": "1",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
    account.update(over)
    return account


# ─── Service account key ─────────────────────────────────────────────────────

def test_clean_service_account_keeps_only_the_allowlist():
    raw = json.dumps(_account(
        universe_domain="evil.example",
        auth_uri="https://evil.example/auth",
        client_x509_cert_url="https://evil.example/cert",
        token_uri="https://evil.example/token",
    ))
    assert json.loads(vertex.clean_service_account(raw)) == _account()


def test_clean_service_account_is_stable_and_accepts_surrounding_space():
    once = vertex.clean_service_account("\n " + json.dumps(_account(), indent=2) + "\n")
    assert vertex.clean_service_account(once) == once


def test_clean_service_account_leaves_out_missing_or_odd_optional_fields():
    account = _account(client_id=17, private_key_id=None)
    del account["project_id"]
    del account["token_uri"]
    cleaned = json.loads(vertex.clean_service_account(json.dumps(account)))
    assert set(cleaned) == {"type", "private_key", "client_email", "token_uri"}
    assert cleaned["token_uri"] == "https://oauth2.googleapis.com/token"


@pytest.mark.parametrize("raw", [
    None, 5, "", "   ", "not json", "[]", '"text"', "null", "{", "[" * 5000,
    "/etc/passwd", "~/key.json",
    json.dumps({"type": SERVICE_ACCOUNT_TYPE}),
    json.dumps(_account(type="external_account")),
    json.dumps(_account(type="authorized_user")),
    json.dumps(_account(type="impersonated_service_account")),
    json.dumps(_account(type=None)),
    json.dumps(_account(client_email="")),
    json.dumps(_account(client_email=["a"])),
    json.dumps(_account(client_email="  ")),
    json.dumps(_account(private_key="")),
    json.dumps(_account(private_key=7)),
    json.dumps(_account(private_key="-----BEGIN PRIVATE KEY-----\nMIIsecretsecret\n-----END PRIVATE KEY-----\n")),
    json.dumps(_account(private_key="/etc/ssl/key.pem")),
    json.dumps(_account(private_key="\ud800")),
], ids=lambda raw: repr(raw)[:30])
def test_clean_service_account_refuses(raw):
    with pytest.raises(VertexConfigError):
        vertex.clean_service_account(raw)


def test_clean_service_account_refuses_an_encrypted_or_non_rsa_key():
    for pem in (
        _pem(RSA_KEY, serialization.BestAvailableEncryption(b"pw")),
        _pem(ec.generate_private_key(ec.SECP384R1())),
    ):
        with pytest.raises(VertexConfigError):
            vertex.clean_service_account(json.dumps(_account(private_key=pem)))


def test_clean_service_account_length_limit():
    raw = json.dumps(_account())
    assert vertex.clean_service_account(raw + " " * (20_000 - len(raw)))
    with pytest.raises(VertexConfigError):
        vertex.clean_service_account(raw + " " * (20_001 - len(raw)))


def test_errors_do_not_quote_the_input_or_chain_to_an_error_that_could():
    broken = PEM.replace("MII", "XII", 1)
    for raw in (
        json.dumps(_account(private_key=broken)),
        json.dumps(_account())[:-5],
        json.dumps(_account(type=PEM)),
    ):
        with pytest.raises(VertexConfigError) as exc:
            vertex.clean_service_account(raw)
        assert PEM[60:90] not in str(exc.value)
        assert exc.value.__cause__ is None
        assert exc.value.__context__ is None


def test_service_account_email():
    stored = vertex.clean_service_account(json.dumps(_account()))
    assert vertex.service_account_email(stored) == "gw@proj-one.iam.gserviceaccount.com"
    for bad in ("", "sk-plain", "[]", json.dumps(_account(type="external_account")), json.dumps({"client_email": "x"})):
        with pytest.raises(VertexConfigError):
            vertex.service_account_email(bad)


# ─── Project and region ──────────────────────────────────────────────────────

@pytest.mark.parametrize("project", ["proj-one", "abcdef", "a" + "b" * 29, "example.com:proj-one"])
def test_clean_project_accepts(project):
    assert vertex.clean_project(project) == project


@pytest.mark.parametrize("project", [
    None, 5, "", "short", "a" + "b" * 30, "1project", "Proj-one", "proj-one-", "proj_one",
    "proj-one\n", " proj-one", "proj-one/../x", "proj-one?x=1", "proj-one#",
])
def test_clean_project_refuses(project):
    with pytest.raises(VertexConfigError):
        vertex.clean_project(project)


@pytest.mark.parametrize("region", ["global", "us", "eu", "us-central1", "northamerica-northeast1", "europe-west12"])
def test_clean_location_accepts(region):
    assert vertex.clean_location(region) == region


@pytest.mark.parametrize("region", [
    None, 5, "", "US", "us\n", " us", "us ", "evil.com/", "evil.com", "us-central1.evil.com", "us/", "us#",
    "us@evil", "us:443", "-us", "us-", "us--central1", "us1-central", "1", "a" * 41, "\u00fcs",
])
def test_clean_location_refuses(region):
    with pytest.raises(VertexConfigError):
        vertex.clean_location(region)


# ─── Models ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("model", [
    "vertex_ai/gemini-2.5-flash", "vertex_ai/claude-haiku-4-5@20251001",
    "vertex_ai/text-embedding-005", "vertex_ai/text-multilingual-embedding-002",
])
def test_is_vertex_model_accepts(model):
    assert vertex.is_vertex_model(model) is True


@pytest.mark.parametrize("model", [
    None, 5, "", "gemini-2.5-flash", "gemini/gemini-2.5-flash", "vertex_ai/", "vertex_ai/gemini-",
    "vertex_ai/llama-4", "vertex_ai/meta/llama", "vertex_ai_beta/gemini-2.5-flash",
    "vertex_ai/gemini-2.5-flash\n", "vertex_ai/gemini-2.5-flash/../x", "vertex_ai/gemini-2.5?x",
    "vertex_ai/Gemini-2.5", "vertex_ai/gemini-2.5:predict", "vertex_ai/gemini/123456", "vertex_ai/123456",
])
def test_is_vertex_model_refuses(model):
    assert vertex.is_vertex_model(model) is False


def test_region_problem_reads_litellms_model_list(monkeypatch):
    monkeypatch.setitem(litellm.model_cost, "vertex_ai/gemini-x", {"supported_regions": ["global", "us"]})
    monkeypatch.setitem(litellm.model_cost, "gemini-y", {"supported_regions": ["global"]})
    assert vertex.region_problem("vertex_ai/gemini-x", "us") is None
    problem = vertex.region_problem("vertex_ai/gemini-x", "europe-west1")
    assert "vertex_ai/gemini-x" in problem and "europe-west1" in problem
    # Some Vertex entries are listed without the provider prefix
    assert vertex.region_problem("vertex_ai/gemini-y", "us") is not None
    assert vertex.region_problem("vertex_ai/gemini-2.5-flash", "europe-west1") is None
    assert vertex.region_problem("vertex_ai/gemini-not-listed", "us") is None


@pytest.mark.parametrize("model, expected", [
    ("vertex_ai/gemini-2.5-flash", True),
    ("vertex_ai/anything", True),
    ("vertex_ai_beta/gemini-2.5-flash", True),
    ("gemini-2.5-flash", True),
    ("text-embedding-005", True),
    ("gemini/gemini-2.5-flash", False),
    ("openrouter/google/gemini-2.5-flash", False),
    ("claude-sonnet-4-5", False),
    ("claude-haiku-4-5@20251001", False),  # LiteLLM cannot place it: the name decides
    ("vertex_ai", True),
    ("gpt-4o", False),
])
def test_resolves_to_vertex(model, expected):
    assert vertex.resolves_to_vertex(model) is expected


# ─── Error text ──────────────────────────────────────────────────────────────

def test_error_text_with_key_material_is_replaced():
    stored = vertex.clean_service_account(json.dumps(_account()))
    line = PEM.splitlines()[5]
    for leak in (stored, PEM, PEM.replace("\n", "\\n"), f"bad key {line[10:40]}", f"x{PEM.splitlines()[3]}\\n{line}"):
        assert vertex.safe_error_text(f"Failed: {leak} end", stored) == "The Vertex AI call failed."
    assert vertex.safe_error_text("404 model not found", stored) == "404 model not found"
    assert vertex.safe_error_text("404 model not found", None) == "404 model not found"
