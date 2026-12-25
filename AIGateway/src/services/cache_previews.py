"""Clears the prompt previews an organization's cached answers were stored with,
after it switched the store of original prompts on.

It runs in a task of its own, in small transactions: a large cache must not hold
up the switch, nor the requests that use the cache. If the store is switched off
again meanwhile, it may finish. Entries it does not reach, because the gateway
crashed or stopped or an entry stayed locked, keep their preview until they
expire. New entries get none (crud.cache.store_cached_response)."""

import asyncio
import logging

from crud.cache import clear_prompt_previews, has_prompt_previews
from utils.pg_text import error_name

logger = logging.getLogger(__name__)

BATCH_SIZE = 1000
MAX_PASSES = 10
# Between two passes: for locks to go, and for an insert that was running when
# the store was switched on.
PAUSE_SECONDS = 2

_tasks: set[asyncio.Task] = set()


def start(organization_id: int) -> None:
    task = asyncio.create_task(_clear(organization_id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def stop() -> None:
    """At shutdown."""
    tasks = list(_tasks)
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def _clear(organization_id: int) -> None:
    for number in range(MAX_PASSES):
        if number:
            await asyncio.sleep(PAUSE_SECONDS)
        try:
            found = await _pass(organization_id)
            # A pass leaves out locked entries. The first one never ends it: an
            # insert from before the switch may not have been committed.
            if number and not found and not await has_prompt_previews(organization_id):
                return
        except Exception as e:
            logger.warning(
                "Clearing cached prompt previews failed for organization %s: %s", organization_id, error_name(e)
            )
    logger.warning(
        "Some cached prompt previews of organization %s may be left until their entries expire", organization_id
    )


async def _pass(organization_id: int) -> int:
    after, found = 0, 0
    while True:
        last, cleared = await clear_prompt_previews(organization_id, after, BATCH_SIZE)
        found += cleared
        if cleared < BATCH_SIZE:
            return found
        after = last
