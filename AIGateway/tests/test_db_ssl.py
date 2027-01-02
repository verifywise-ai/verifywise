"""SSL of the database connection (DB_SSL_MODE, DB_SSL_CA_FILE) and its URL.

Self-contained: nothing connects.
"""

import os
import ssl
import sys

import pytest
from sqlalchemy.engine import make_url

for _name in ("DB_USER", "DB_PASSWORD", "DB_HOST", "DB_NAME"):
    os.environ.setdefault(_name, "test")
os.environ.setdefault("DB_PORT", "5432")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from database.config import Settings  # noqa: E402
from database.db_ssl import database_ssl  # noqa: E402


@pytest.fixture(autouse=True)
def no_ssl_settings(monkeypatch):
    monkeypatch.delenv("DB_SSL_MODE", raising=False)
    monkeypatch.delenv("DB_SSL_CA_FILE", raising=False)


def test_unset_leaves_the_drivers_default():
    assert database_ssl() == {}


def test_disable(monkeypatch):
    monkeypatch.setenv("DB_SSL_MODE", "disable")
    assert database_ssl() == {"ssl": False}


def test_require_encrypts_without_checking(monkeypatch):
    monkeypatch.setenv("DB_SSL_MODE", "require")
    context = database_ssl()["ssl"]
    assert (context.verify_mode, context.check_hostname) == (ssl.CERT_NONE, False)


def test_verify_full_checks_the_certificate_and_the_name(monkeypatch):
    monkeypatch.setenv("DB_SSL_MODE", "Verify-Full")
    context = database_ssl()["ssl"]
    assert (context.verify_mode, context.check_hostname) == (ssl.CERT_REQUIRED, True)


def test_verify_ca_does_not_check_the_name(monkeypatch):
    import certifi

    monkeypatch.setenv("DB_SSL_MODE", "verify-ca")
    monkeypatch.setenv("DB_SSL_CA_FILE", certifi.where())
    context = database_ssl()["ssl"]
    assert (context.verify_mode, context.check_hostname) == (ssl.CERT_REQUIRED, False)


@pytest.mark.parametrize("mode, message", [("on", "must be one of"), ("verify-ca", "DB_SSL_CA_FILE")])
def test_what_cannot_be_applied_is_refused(monkeypatch, mode, message):
    monkeypatch.setenv("DB_SSL_MODE", mode)
    with pytest.raises(ValueError, match=message):
        database_ssl()


def test_a_password_with_url_characters_survives(monkeypatch):
    monkeypatch.setenv("DB_PASSWORD", "p@ss/w%rd:1")
    assert make_url(Settings().sqlalchemy_database_url).password == "p@ss/w%rd:1"
