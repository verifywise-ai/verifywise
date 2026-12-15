"""
Spend limits router: caps per virtual key, key tag and end user for /v1 calls
(services/spend_limits.py). Reading is open to the organization, like the
budget; writing is for Admins.

Mounted at /internal/spend-limits (behind internal key + tenant middleware).
"""

import logging
import re
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import text

from database.db import get_db
from routers.proxy import GATEWAY_FIELDS
from services import lookup_cache
from utils.auth import get_org_id, get_user_id, require_admin

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/spend-limits", tags=["Spend limits"])

# The tag names a key's metadata may carry (the key form's rule).
TAG_NAME = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


class SpendLimitBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    scope: Literal["key", "tag", "end_user"]
    virtual_key_id: Optional[int] = None
    tag_name: Optional[str] = None
    tag_value: Optional[str] = Field(default=None, max_length=512)
    end_user: Optional[str] = Field(default=None, max_length=256)
    period: Literal["day", "week", "month"] = "month"
    # DECIMAL(12,2): under a cent would round to 0, which the column refuses.
    max_budget_usd: Optional[float] = Field(default=None, ge=0.01, le=9_999_999_999.99)
    max_tokens: Optional[int] = Field(default=None, gt=0, le=10**15)
    tpm_limit: Optional[int] = Field(default=None, gt=0, le=2_000_000_000)
    rpm_limit: Optional[int] = Field(default=None, gt=0, le=2_000_000_000)
    is_active: bool = True

    @field_validator("name", "tag_name", "tag_value", "end_user", mode="before")
    @classmethod
    def _strip(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @model_validator(mode="after")
    def _scope_fields(self):
        if not self.name:
            raise ValueError("Enter a name")
        if self.scope == "key":
            if self.virtual_key_id is None:
                raise ValueError("Choose the virtual key")
            self.tag_name = self.tag_value = self.end_user = None
        elif self.scope == "tag":
            if not self.tag_name or not TAG_NAME.match(self.tag_name) or self.tag_name in GATEWAY_FIELDS:
                raise ValueError(
                    "Enter a tag name of letters, digits, - or _ (up to 64), not a name the gateway uses"
                )
            if not self.tag_value:
                raise ValueError("Enter the tag value")
            self.virtual_key_id = self.end_user = None
        else:
            self.virtual_key_id = self.tag_name = self.tag_value = None
        if all(v is None for v in (self.max_budget_usd, self.max_tokens, self.tpm_limit, self.rpm_limit)):
            raise ValueError("Set at least one limit: budget, tokens, tokens per minute or requests per minute")
        return self


# Usage this period. For a limit on each end user, the highest user's usage
# and how many users have spent this period.
_LIST = text("""
    SELECT l.id, l.name, l.scope, l.virtual_key_id, vk.name AS virtual_key_name,
           l.tag_name, l.tag_value, l.end_user, l.period,
           l.max_budget_usd, l.max_tokens, l.tpm_limit, l.rpm_limit, l.is_active,
           l.created_at, l.updated_at,
           DATE_TRUNC(l.period, NOW()) AS period_start,
           COALESCE(u.spend_usd, 0) AS spend_usd,
           COALESCE(u.tokens, 0) AS tokens,
           COALESCE(u.subjects, 0) AS subjects
    FROM ai_gateway_spend_limits l
    LEFT JOIN ai_gateway_virtual_keys vk ON vk.id = l.virtual_key_id
    LEFT JOIN LATERAL (
        SELECT MAX(spend_usd) AS spend_usd, MAX(tokens) AS tokens, COUNT(*) AS subjects
        FROM ai_gateway_spend_limit_usage
        WHERE limit_id = l.id AND period_start = DATE_TRUNC(l.period, NOW())
    ) u ON TRUE
    WHERE l.organization_id = :org_id
    ORDER BY l.created_at, l.id
""")

_KEY_IN_ORG = text("""
    SELECT 1 FROM ai_gateway_virtual_keys WHERE id = :id AND organization_id = :org_id
""")

_INSERT = text("""
    INSERT INTO ai_gateway_spend_limits
        (organization_id, name, scope, virtual_key_id, tag_name, tag_value, end_user, period,
         max_budget_usd, max_tokens, tpm_limit, rpm_limit, is_active, created_by)
    VALUES
        (:org_id, :name, :scope, :virtual_key_id, :tag_name, :tag_value, :end_user, :period,
         :max_budget_usd, :max_tokens, :tpm_limit, :rpm_limit, :is_active, :created_by)
    RETURNING id
""")

_UPDATE = text("""
    UPDATE ai_gateway_spend_limits
    SET name = :name, scope = :scope, virtual_key_id = :virtual_key_id,
        tag_name = :tag_name, tag_value = :tag_value, end_user = :end_user, period = :period,
        max_budget_usd = :max_budget_usd, max_tokens = :max_tokens,
        tpm_limit = :tpm_limit, rpm_limit = :rpm_limit, is_active = :is_active,
        updated_at = NOW()
    WHERE id = :id AND organization_id = :org_id
    RETURNING id
""")

_TARGET_FIELDS = ("scope", "virtual_key_id", "tag_name", "tag_value", "end_user", "period")

_TARGET = text("""
    SELECT scope, virtual_key_id, tag_name, tag_value, end_user, period
    FROM ai_gateway_spend_limits WHERE id = :id AND organization_id = :org_id
    FOR UPDATE
""")

_CLEAR_USAGE = text("""
    DELETE FROM ai_gateway_spend_limit_usage WHERE limit_id = :id
""")

_DELETE = text("""
    DELETE FROM ai_gateway_spend_limits WHERE id = :id AND organization_id = :org_id RETURNING id
""")

# The tags Admins have set on the organization's keys, for the limit form and
# the spend-by-tag card: text values under a name a limit and the report
# accept (services/spend_limits.tag_text matches only text values), gateway
# fields left out. Values are capped per name, not overall: one tag with a
# value per key (an owner's email) must not push every other name off the list.
_KEY_TAGS = text("""
    SELECT name, value FROM (
        SELECT name, value, ROW_NUMBER() OVER (PARTITION BY name ORDER BY value) AS n
        FROM (
            SELECT DISTINCT t.key AS name, BTRIM(t.value #>> '{}') AS value
            FROM ai_gateway_virtual_keys vk,
                 jsonb_each(
                     CASE WHEN jsonb_typeof(vk.metadata) = 'object' THEN vk.metadata ELSE '{}'::jsonb END
                 ) AS t
            WHERE vk.organization_id = :org_id
              AND jsonb_typeof(t.value) = 'string'
              AND BTRIM(t.value #>> '{}') <> ''
              AND t.key ~ '^[a-zA-Z0-9_-]{1,64}$'
              AND NOT (t.key = ANY(:gateway_fields))
        ) AS tags
    ) AS ranked
    WHERE n <= :values_per_name
    ORDER BY name, value
    LIMIT 5000
""")

# Most values listed for one tag name.
KEY_TAG_VALUES_PER_NAME = 500


def _row(row) -> dict:
    data = dict(row)
    for key in ("max_budget_usd", "spend_usd"):
        if data.get(key) is not None:
            data[key] = float(data[key])
    for key in ("max_tokens", "tokens", "subjects"):
        if data.get(key) is not None:
            data[key] = int(data[key])
    for key in ("created_at", "updated_at", "period_start"):
        if data.get(key) is not None:
            data[key] = data[key].isoformat()
    return data


async def _check_key(db, org_id: int, body: SpendLimitBody) -> None:
    if body.scope != "key":
        return
    found = (await db.execute(_KEY_IN_ORG, {"id": body.virtual_key_id, "org_id": org_id})).fetchone()
    if not found:
        raise HTTPException(status_code=400, detail="Virtual key not found")


def _params(body: SpendLimitBody) -> dict:
    return body.model_dump()


@router.get("")
async def list_spend_limits(request: Request):
    org_id = get_org_id(request)
    async with get_db() as db:
        rows = (await db.execute(_LIST, {"org_id": org_id})).mappings().fetchall()
    return {"data": [_row(r) for r in rows]}


@router.get("/key-tags")
async def list_key_tags(request: Request):
    """Tag names and values set on the organization's virtual keys."""
    org_id = get_org_id(request)
    async with get_db() as db:
        rows = (await db.execute(_KEY_TAGS, {
            "org_id": org_id,
            "gateway_fields": sorted(GATEWAY_FIELDS),
            "values_per_name": KEY_TAG_VALUES_PER_NAME,
        })).mappings().fetchall()
    return {"data": [dict(r) for r in rows]}


@lookup_cache.invalidates
async def _create(org_id: int, user_id: int, body: SpendLimitBody) -> int:
    async with get_db() as db:
        await _check_key(db, org_id, body)
        row = (await db.execute(_INSERT, {
            **_params(body), "org_id": org_id, "created_by": user_id,
        })).mappings().fetchone()
        await db.commit()
    return row["id"]


@lookup_cache.invalidates
async def _update(org_id: int, limit_id: int, body: SpendLimitBody) -> bool:
    async with get_db() as db:
        await _check_key(db, org_id, body)
        before = (await db.execute(_TARGET, {"org_id": org_id, "id": limit_id})).mappings().fetchone()
        if before is None:
            return False
        await db.execute(_UPDATE, {**_params(body), "org_id": org_id, "id": limit_id})
        # Usage counts for what the limit applied to: a limit moved to
        # another key, tag, user or period starts from zero.
        if any(before[field] != getattr(body, field) for field in _TARGET_FIELDS):
            await db.execute(_CLEAR_USAGE, {"id": limit_id})
        await db.commit()
    return True


@lookup_cache.invalidates
async def _delete(org_id: int, limit_id: int) -> bool:
    async with get_db() as db:
        row = (await db.execute(_DELETE, {"org_id": org_id, "id": limit_id})).fetchone()
        await db.commit()
    return row is not None


@router.post("", status_code=201)
async def create_spend_limit(request: Request, body: SpendLimitBody):
    require_admin(request)
    org_id = get_org_id(request)
    limit_id = await _create(org_id, get_user_id(request), body)
    return {"data": {"id": limit_id}}


@router.put("/{limit_id}")
async def update_spend_limit(request: Request, limit_id: int, body: SpendLimitBody):
    require_admin(request)
    if not await _update(get_org_id(request), limit_id, body):
        raise HTTPException(status_code=404, detail="Spend limit not found")
    return {"data": {"id": limit_id}}


@router.delete("/{limit_id}")
async def delete_spend_limit(request: Request, limit_id: int):
    require_admin(request)
    if not await _delete(get_org_id(request), limit_id):
        raise HTTPException(status_code=404, detail="Spend limit not found")
    return {"data": {"id": limit_id}}
