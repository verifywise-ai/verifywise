from pathlib import Path
from typing import Annotated, Literal
import json
import math

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode
import dotenv

from crud.purge import MAX_RETENTION_DAYS

# Load .env from AIGateway root (parent of src/)
env_path = Path(__file__).parent.parent / ".env"
if env_path.exists():
    dotenv.load_dotenv(env_path)


class Settings(BaseSettings):
    ai_gateway_port: int = 8100
    ai_gateway_internal_key: str = ""
    redis_url: str = "redis://localhost:6379/0"
    # What a rate limit check does when Redis cannot answer (RATE_LIMIT_FAIL_MODE):
    # "closed" (default) refuses the request with 503, "open" lets it through
    # uncounted. The Agent Control hook always refuses (deny), whatever this says.
    rate_limit_fail_mode: Literal["open", "closed"] = "closed"
    log_level: str = "INFO"
    encryption_key: str = ""

    # The restricted store of original prompts (services/raw_prompt_crypto.py).
    # RAW_PROMPT_ENCRYPTION_KEY: 32 random bytes in base64, given to the gateway
    # only and never the same as ENCRYPTION_KEY. RAW_PROMPT_PREVIOUS_KEYS: older
    # keys, comma separated, for reading only. A lost key means the prompts
    # written with it are gone. A bad value does not stop the gateway: the store
    # then counts as not configured, and startup logs why.
    raw_prompt_encryption_key: str = Field(default="", repr=False)
    raw_prompt_previous_keys: str = Field(default="", repr=False)

    express_backend_url: str = "http://localhost:3000"

    # Longest wait for an LLM provider (LLM_REQUEST_TIMEOUT_SECONDS). For a
    # non-streamed chat completion or an embeddings call it is the whole call;
    # for a stream, the wait for the response to start and for each next chunk.
    # Keep it below the reverse proxy's read timeout for /v1 (300 s in the
    # bundled nginx), or the proxy gives up first: the client never sees the
    # gateway's 504 and a fallback endpoint has no time left to answer.
    llm_request_timeout_seconds: float = Field(default=240.0, gt=0)

    # Let a Vertex AI provider key without a service account key use the
    # gateway's own Google Cloud identity (VERTEX_SERVER_IDENTITY_ENABLED).
    # With it on, the Admins of every organization on the deployment can call
    # Vertex AI as the gateway, so it is meant for single-organization
    # deployments. Turning it off stops existing keys of that kind.
    vertex_server_identity_enabled: bool = False

    # MCP Gateway
    mcp_tool_cache_ttl_seconds: int = 300
    mcp_session_ttl_seconds: int = 3600
    mcp_circuit_breaker_threshold: int = 5
    mcp_circuit_breaker_timeout_seconds: int = 30
    mcp_approval_expiry_seconds: int = 900
    # MCP proxy masking bounds (env MCP_MASK_MAX_CHARS / MCP_MASK_MAX_LEAVES): arguments
    # longer than this as JSON, or with more string and number values, are refused
    # when a mask rule applies, since the whole text is masked and re-checked.
    mcp_mask_max_chars: int = 200_000
    mcp_mask_max_leaves: int = 1000
    mcp_audit_retention_days: int = 30
    # Shortest Agent Control log retention an organization may set
    # (MCP_AUDIT_RETENTION_MIN_DAYS). Never applied to the default above.
    mcp_audit_retention_min_days: int = 7

    # Load the PII engine (Presidio + spaCy model) in the background at startup
    # so the first PII scan does not wait for it (GUARDRAILS_PRELOAD_PII).
    guardrails_preload_pii: bool = True

    # How long a gateway process may reuse a virtual key, endpoint or guardrail
    # configuration it has read (LOOKUP_CACHE_TTL_SECONDS). A change made
    # through the gateway takes effect at once whatever this is; the period
    # only bounds a change the cache was not told about. 0 turns the cache off.
    lookup_cache_ttl_seconds: float = Field(default=30.0, ge=0)

    # Write spend rows and settle budgets after the response is sent, in
    # batches (SPEND_LOG_ASYNC). false writes them before the response.
    spend_log_async: bool = True

    # A second PostgreSQL database that keeps a copy of every log seal
    # (LOG_SEAL_ANCHOR_DATABASE_URL, e.g. postgresql://user:pw@host:5432/db).
    # Its role should only insert and read log_seal_anchors (set up with
    # scripts/log_seal_anchor.sql), so someone who can change this deployment's
    # database cannot rewrite the logs and their seals unnoticed. Empty: off.
    log_seal_anchor_database_url: str = ""

    # A nightly locked copy of the sealed logs in a bucket the customer owns
    # (Helm logExport). LOG_EXPORT_ENABLED holds the database cleanup of these
    # logs until the copy has the rows (crud/log_export.py), and the status
    # shows LOG_EXPORT_BUCKET_URL. Off: cleanup runs as without the copy.
    log_export_enabled: bool = False
    log_export_bucket_url: str = ""

    # SIEM export of audit events (the backend worker's job, Helm siemExport).
    # The gateway only reports it: GET /log-integrity shows these switches and
    # how far the export has got (crud/siem_export.py). Off: nothing is read.
    siem_export_enabled: bool = False
    siem_export_stdout: bool = True
    siem_export_otlp: bool = False
    siem_export_include_prompts: bool = False
    # Same value as the worker's: a row counts as waiting only once it is older
    # than this, as the worker sends it no sooner.
    siem_export_lag_seconds: int = Field(default=120, ge=0)

    # Per-organization monthly AI spend ceilings set by the deployment, which an
    # organization's own budget cannot raise (services/spend_quota.py).
    # AI_GATEWAY_QUOTA_TIERS: JSON of tier name to monthly ceiling in USD, e.g.
    # {"standard": 500, "enterprise": 5000}. Empty (the default) turns quotas off.
    # NoDecode: read as a string and parsed by _parse_quota_tiers, so an empty
    # value (Compose passes unset variables as "") means "off", not a crash.
    ai_gateway_quota_tiers: Annotated[dict[str, float], NoDecode] = {}
    # AI_GATEWAY_DEFAULT_QUOTA_TIER: the tier of an organization that has none
    # assigned. Empty: such an organization's spend is counted but not capped.
    ai_gateway_default_quota_tier: str = ""

    # OUTBOUND_BLOCK_PRIVATE_NETWORKS=true: custom model servers, MCP servers and
    # their token URLs may only be at public addresses (utils/safe_outbound_url.py).
    # Off by default, as self-hosted deployments have them on their own network.
    outbound_block_private_networks: bool = False

    @field_validator("outbound_block_private_networks", mode="before")
    @classmethod
    def _only_true_blocks(cls, value):
        """Only "true" turns it on, as in the backend, so that one value means
        the same in both. Compose passes an unset variable as ""."""
        return value is True or value == "true"

    @field_validator("log_seal_anchor_database_url", "log_export_bucket_url", mode="before")
    @classmethod
    def _trim_anchor_url(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("raw_prompt_encryption_key", "raw_prompt_previous_keys", mode="before")
    @classmethod
    def _trim_raw_prompt_keys(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("ai_gateway_internal_key", mode="before")
    @classmethod
    def _trim_internal_key(cls, value):
        """Trim the shared key, as the Express backend does, so an .env line
        with a trailing space or newline gives the same key on both sides and
        a whitespace-only key counts as not set."""
        return value.strip() if isinstance(value, str) else value

    @field_validator("rate_limit_fail_mode", mode="before")
    @classmethod
    def _normalize_fail_mode(cls, value):
        """Accept " Open " or "CLOSED", and empty as the default; anything else
        still fails at startup."""
        if isinstance(value, str):
            return value.strip().lower() or "closed"
        return value

    @field_validator("ai_gateway_quota_tiers", mode="before")
    @classmethod
    def _parse_quota_tiers(cls, value):
        """The env value is JSON; empty means no tiers (quotas off)."""
        if not isinstance(value, str):
            return value
        if not value.strip():
            return {}
        try:
            return json.loads(value)
        except json.JSONDecodeError as error:
            raise ValueError(
                f'AI_GATEWAY_QUOTA_TIERS must be JSON such as {{"standard": 500}}: {error}'
            ) from error

    @field_validator("ai_gateway_quota_tiers", mode="after")
    @classmethod
    def _check_quota_tiers(cls, tiers: dict[str, float]) -> dict[str, float]:
        """Every tier needs a name and a positive, finite ceiling: a tier with
        no ceiling would read as "unlimited" where a typo was meant."""
        for name, ceiling in tiers.items():
            if not name.strip():
                raise ValueError("AI_GATEWAY_QUOTA_TIERS has a tier with an empty name")
            if not math.isfinite(ceiling) or ceiling <= 0:
                raise ValueError(
                    f"AI_GATEWAY_QUOTA_TIERS: tier {name!r} needs a positive ceiling in USD"
                )
        return tiers

    @field_validator("ai_gateway_default_quota_tier", mode="before")
    @classmethod
    def _trim_default_tier(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _default_tier_exists(self):
        """A default tier that is not defined would leave every organization
        without a ceiling, the opposite of what setting one asks for."""
        tier = self.ai_gateway_default_quota_tier
        if tier and tier not in self.ai_gateway_quota_tiers:
            raise ValueError(
                f"AI_GATEWAY_DEFAULT_QUOTA_TIER {tier!r} is not in AI_GATEWAY_QUOTA_TIERS"
            )
        return self

    @field_validator("mcp_audit_retention_min_days", mode="after")
    @classmethod
    def _clamp_min_days(cls, value: int) -> int:
        """Keep the floor within the periods an organization can set
        (1 to MAX_RETENTION_DAYS), so a misconfigured floor neither allows
        a period of 0 nor rejects every period."""
        return min(max(value, 1), MAX_RETENTION_DAYS)


settings = Settings()
