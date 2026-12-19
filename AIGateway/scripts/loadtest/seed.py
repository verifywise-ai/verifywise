"""Create (or remove) the rows a load test needs in the gateway's database.

Reads the gateway's own DB_* environment. `create` adds a custom-server key
pointing at the fake upstream, an endpoint and a virtual key under one
organization, and prints the virtual key. `remove` deletes them and the spend
rows the test wrote. Every row is named `loadtest-*`, so nothing else matches.

    python seed.py create --org-id 1 --upstream http://127.0.0.1:9100/v1
    python seed.py remove --org-id 1

Never point this at a production database: the virtual key it creates has no
rate limit and no budget.
"""

import argparse
import asyncio
import hashlib
import os
import secrets

import asyncpg

NAME = "loadtest-endpoint"
MODEL = "loadtest-model"


async def _connect() -> asyncpg.Connection:
    return await asyncpg.connect(
        host=os.environ["DB_HOST"], port=int(os.environ.get("DB_PORT", "5432")),
        user=os.environ["DB_USER"], password=os.environ["DB_PASSWORD"],
        database=os.environ["DB_NAME"], server_settings={"search_path": "verifywise"},
    )


async def remove(conn: asyncpg.Connection, org_id: int) -> None:
    endpoints = await conn.fetch(
        "SELECT id FROM ai_gateway_endpoints WHERE organization_id = $1 AND slug = $2", org_id, NAME,
    )
    ids = [row["id"] for row in endpoints]
    # Sealed spend logs are deleted only with a reason (migration a0022); the
    # removal is recorded so the log seals still verify.
    async with conn.transaction():
        await conn.execute("SELECT set_config('verifywise.gateway_log_delete', 'loadtest', true)")
        spend = await conn.execute(
            "DELETE FROM ai_gateway_spend_logs WHERE organization_id = $1 AND endpoint_id = ANY($2::int[])", org_id, ids,
        )
    await conn.execute(
        "DELETE FROM ai_gateway_virtual_keys WHERE organization_id = $1 AND name = $2", org_id, "loadtest-key",
    )
    await conn.execute(
        "DELETE FROM ai_gateway_endpoints WHERE organization_id = $1 AND slug = $2", org_id, NAME,
    )
    await conn.execute(
        "DELETE FROM ai_gateway_api_keys WHERE organization_id = $1 AND key_name = $2", org_id, "loadtest-upstream",
    )
    print(f"Removed load-test rows for organization {org_id} ({spend.split()[-1]} spend rows)")


async def create(conn: asyncpg.Connection, org_id: int, upstream: str) -> None:
    await remove(conn, org_id)
    async with conn.transaction():
        key_id = await conn.fetchval(
            """INSERT INTO ai_gateway_api_keys (organization_id, key_name, provider, encrypted_key, api_base)
               VALUES ($1, 'loadtest-upstream', 'custom_openai', NULL, $2) RETURNING id""",
            org_id, upstream.rstrip("/"),
        )
        endpoint_id = await conn.fetchval(
            """INSERT INTO ai_gateway_endpoints (organization_id, display_name, slug, provider, model, api_key_id)
               VALUES ($1, 'Load test', $2, 'custom_openai', $3, $4) RETURNING id""",
            org_id, NAME, MODEL, key_id,
        )
        plain = "sk-vw-" + secrets.token_hex(24)
        await conn.execute(
            """INSERT INTO ai_gateway_virtual_keys
                   (organization_id, key_hash, key_prefix, name, allowed_endpoint_ids, is_active)
               VALUES ($1, $2, $3, 'loadtest-key', $4, true)""",
            org_id, hashlib.sha256(plain.encode()).hexdigest(), plain[:12], [endpoint_id],
        )
    print(f"endpoint: {NAME}")
    print(f"virtual key: {plain}")


async def main() -> None:
    parser = argparse.ArgumentParser(description="Seed or clean load-test rows.")
    parser.add_argument("action", choices=["create", "remove"])
    parser.add_argument("--org-id", type=int, required=True)
    parser.add_argument("--upstream", default="http://127.0.0.1:9100/v1")
    args = parser.parse_args()
    conn = await _connect()
    try:
        if args.action == "create":
            await create(conn, args.org_id, args.upstream)
        else:
            await remove(conn, args.org_id)
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
