"""Ask Google whether a Vertex AI key works, by exchanging it for a token."""

import asyncio
import json
import logging
from typing import Optional

import google.auth
from google.auth.exceptions import RefreshError
from google.auth.transport.requests import Request
from google.oauth2 import service_account

logger = logging.getLogger("uvicorn")

SCOPES = ["https://www.googleapis.com/auth/cloud-platform"]
# The whole check, and each HTTP request in it: a thread cannot be stopped, so
# its requests must end on their own soon after the caller has its answer.
CHECK_TIMEOUT_SECONDS = 10.0
REQUEST_TIMEOUT_SECONDS = 5.0

ACCEPTED_MESSAGE = (
    "Google accepted the key. Access to the project and models is checked on the first request."
)
UNREACHABLE_MESSAGE = "Could not reach Google. The key was not checked."
NO_IDENTITY_MESSAGE = "The gateway has no Google Cloud identity."
REJECTED_MESSAGE = "Invalid API key — authentication failed"


class _BoundedRequest(Request):
    """google-auth's transport, whose own default is 120 seconds a request."""

    def __call__(self, url, method="GET", body=None, headers=None, timeout=None, **kwargs):
        timeout = min(timeout or REQUEST_TIMEOUT_SECONDS, REQUEST_TIMEOUT_SECONDS)
        return super().__call__(url, method=method, body=body, headers=headers, timeout=timeout, **kwargs)


def _load(stored: Optional[str]):
    """Google credentials for a stored key, or for the gateway itself when there is none."""
    if stored is None:
        return google.auth.default(scopes=SCOPES, request=_BoundedRequest())[0]
    return service_account.Credentials.from_service_account_info(json.loads(stored), scopes=SCOPES)


def _google_refused(error: Exception) -> bool:
    """True when Google itself turned the key down: an OAuth error it will not
    change its mind about. An outage or a proxy's error page is not that."""
    if not isinstance(error, RefreshError) or error.retryable:
        return False
    return any(isinstance(arg, dict) and "error" in arg for arg in error.args)


async def check_credentials(stored: Optional[str]) -> dict:
    """{"valid", "message"} for a cleaned service account key, or for the
    gateway's own identity when `stored` is None. Never raises."""
    credentials = None
    try:
        async with asyncio.timeout(CHECK_TIMEOUT_SECONDS):
            credentials = await asyncio.to_thread(_load, stored)
            await asyncio.to_thread(credentials.refresh, _BoundedRequest())
        return {"valid": True, "message": ACCEPTED_MESSAGE}
    except Exception as error:
        # The type only: the text can quote what Google or a proxy answered
        logger.warning("Vertex AI key check failed: %s", type(error).__name__)
        if stored is None:
            # None found, or a host whose metadata server has no service account for us
            missing = credentials is None or (isinstance(error, RefreshError) and not error.retryable)
            if missing:
                return {"valid": False, "message": NO_IDENTITY_MESSAGE}
        elif _google_refused(error) or (credentials is None and not isinstance(error, TimeoutError)):
            return {"valid": False, "message": REJECTED_MESSAGE}
        return {"valid": True, "message": UNREACHABLE_MESSAGE}
