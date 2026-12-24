"""
Which dataset paths an organization may open, through the read endpoint and the
Arena loader. The same cases run through run_evaluation in
test_dataset_loading.py. No database.
"""

from __future__ import annotations

import pytest

from tests.conftest import ALLOWED_DATASET_PATHS, REFUSED_DATASET_PATHS

ORG_HEADERS = {"x-internal-key": "test-internal-key", "x-organization-id": "1", "x-user-id": "5"}


def _read(path: str):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from middlewares.middleware import TenantMiddleware
    from routers import deepeval

    app = FastAPI()
    app.add_middleware(TenantMiddleware)
    app.include_router(deepeval.router, prefix="/deepeval")
    return TestClient(app).get("/deepeval/datasets/read", params={"path": path}, headers=ORG_HEADERS)


@pytest.mark.parametrize("template, prompt", ALLOWED_DATASET_PATHS)
def test_read_returns_own_uploads_and_built_ins(dataset_roots, template: str, prompt: str) -> None:
    path = template.format(**dataset_roots)
    response = _read(path)

    assert response.status_code == 200, response.text
    assert response.json() == {"path": path, "prompts": [{"prompt": prompt}]}


@pytest.mark.parametrize("template", REFUSED_DATASET_PATHS)
def test_read_refuses_every_other_path(dataset_roots, template: str) -> None:
    response = _read(template.format(**dataset_roots))

    assert response.status_code == 400, response.text
    assert response.json() == {"detail": "Invalid dataset path: access denied"}


@pytest.mark.asyncio
@pytest.mark.parametrize("template, prompt", ALLOWED_DATASET_PATHS)
async def test_arena_loads_own_uploads_and_built_ins(
    dataset_roots, template: str, prompt: str
) -> None:
    from controllers.deepeval_arena import load_dataset_prompts

    path = template.format(**dataset_roots)
    assert await load_dataset_prompts(path, 1) == [{"prompt": prompt}]


@pytest.mark.asyncio
@pytest.mark.parametrize("template", REFUSED_DATASET_PATHS)
async def test_arena_loads_nothing_from_other_paths(dataset_roots, template: str) -> None:
    from controllers.deepeval_arena import load_dataset_prompts

    assert await load_dataset_prompts(template.format(**dataset_roots), 1) == []
