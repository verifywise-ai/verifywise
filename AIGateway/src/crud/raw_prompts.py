"""Original prompts (ai_gateway_raw_prompts)."""

from typing import Optional

from crud.log_seals import prune_sealed_logs
from crud.purge import retention_cutoff

# A row holds a whole conversation, so one committed delete takes fewer rows
# than for the other logs.
PURGE_BATCH_SIZE = 100


async def purge_raw_prompts(
    org_id: int,
    retention_days: Optional[int],
    max_batches: int,
    deadline: Optional[float] = None,
) -> dict:
    """Delete original prompts older than `retention_days`: whole sealed
    batches only, at most PURGE_BATCH_SIZE rows (fewer when they are large) per
    committed batch, up to max_batches or until `deadline`, and nothing the locked copy does not hold yet (see
    crud.log_seals.prune_sealed_logs). No period keeps the prompts.

    Returns {"deleted": <total>, "capped": <the batch limit or the deadline was
    reached and rows of pruned seals remain>}. A failure after some batches raises
    PartialPurgeError carrying the rows deleted so far.
    """
    if retention_days is None or retention_days <= 0:
        return {"deleted": 0, "capped": False}
    cutoff = retention_cutoff(retention_days)
    if cutoff is None:
        return {"deleted": 0, "capped": False}
    out = await prune_sealed_logs(
        org_id,
        "raw_prompt",
        cutoff,
        max_batches,
        batch_size=PURGE_BATCH_SIZE,
        deadline=deadline,
    )
    return {"deleted": out["deleted"], "capped": out["capped"]}
