"""The model inventory entry an experiment or bias audit is linked to."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def model_in_organization(db: AsyncSession, organization_id: int, model_inventory_id: int) -> bool:
    result = await db.execute(
        text("SELECT 1 FROM model_inventories WHERE id = :id AND organization_id = :organization_id"),
        {"id": model_inventory_id, "organization_id": organization_id},
    )
    return result.first() is not None
