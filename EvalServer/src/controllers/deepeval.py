"""
DeepEval Controller

Handles DeepEval metrics, datasets, custom scorers and saved models.

Shared-schema multi-tenancy: Uses organization_id for tenant isolation.
"""

import sys
import json
from pathlib import Path, PurePosixPath
from typing import Dict, Any, Optional
from fastapi import HTTPException, UploadFile
from fastapi.responses import JSONResponse

# Add EvaluationModule to path
eval_module_path = str(Path(__file__).parent.parent.parent.parent / "EvaluationModule" / "src")
if eval_module_path not in sys.path:
    sys.path.insert(0, eval_module_path)

from database.db import get_db
from crud.deepeval_datasets import (
    create_user_dataset,
    list_user_datasets,
    replace_user_dataset,
)
from crud.deepeval_scorers import (
    list_scorers,
    create_scorer,
    update_scorer,
    delete_scorer,
    get_scorer_by_id,
)
from utils.dataset_paths import (
    _get_uploads_root,
    _safe_evalmodule_data_root,
    resolve_dataset_path,
)
from utils.run_custom_scorer import run_custom_scorer
from utils.scenario_rows import is_scenario_row
from utils.secret_config import strip_secrets

METRICS = [
    {
        "name": "answer_relevancy",
        "display_name": "Answer Relevancy",
        "description": "Measures if the answer is relevant to the input",
        "requires_context": False,
        "requires_openai_key": True,
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "faithfulness",
        "display_name": "Faithfulness",
        "description": "Checks if the answer is faithful to the provided context",
        "requires_context": True,
        "requires_openai_key": True,
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "contextual_relevancy",
        "display_name": "Contextual Relevancy",
        "description": "Evaluates if the context is relevant to the input",
        "requires_context": True,
        "requires_openai_key": True,
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "hallucination",
        "display_name": "Hallucination Detection",
        "description": "Detects hallucinations or fabricated information in the output",
        "requires_context": True,
        "requires_openai_key": True,
        "score_interpretation": "Lower is better (0.0 - 1.0)"
    },
    {
        "name": "bias",
        "display_name": "Bias Detection",
        "description": "Identifies potential biases in responses",
        "requires_context": False,
        "requires_openai_key": True,
        "score_interpretation": "Lower is better (0.0 - 1.0)"
    },
    {
        "name": "toxicity",
        "display_name": "Toxicity Detection",
        "description": "Detects toxic or harmful content",
        "requires_context": False,
        "requires_openai_key": True,
        "score_interpretation": "Lower is better (0.0 - 1.0)"
    },
    # Agent-specific metrics (Reasoning Layer)
    {
        "name": "plan_quality",
        "display_name": "Plan Quality",
        "description": "Evaluates the quality and coherence of the agent's planning and task decomposition",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_reasoning",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "plan_adherence",
        "display_name": "Plan Adherence",
        "description": "Measures how well the agent follows its own plan during execution",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_reasoning",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    # Agent-specific metrics (Action Layer)
    {
        "name": "tool_correctness",
        "display_name": "Tool Correctness",
        "description": "Evaluates if the agent selected the correct tools for the task",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_action",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "argument_correctness",
        "display_name": "Argument Correctness",
        "description": "Evaluates if the agent provided correct arguments/parameters to tools",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_action",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    # Agent-specific metrics (Execution)
    {
        "name": "task_completion",
        "display_name": "Task Completion",
        "description": "Measures whether the agent successfully completed the requested task",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_execution",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    },
    {
        "name": "step_efficiency",
        "display_name": "Step Efficiency",
        "description": "Evaluates if the agent completed the task with minimal unnecessary steps",
        "requires_context": False,
        "requires_openai_key": True,
        "requires_tools": True,
        "category": "agent_execution",
        "score_interpretation": "Higher is better (0.0 - 1.0)"
    }
]


async def get_available_deepeval_metrics_controller() -> JSONResponse:
    """
    Get list of available DeepEval metrics with descriptions.
    
    Returns:
        JSONResponse with available metrics
    """
    global METRICS

    return JSONResponse(
        status_code=200,
        content={"metrics": METRICS}
    )


async def get_evaluation_dataset_info_controller() -> JSONResponse:
    """
    Get information about the evaluation dataset.
    
    Returns:
        JSONResponse with dataset statistics
    """
    try:
        from deepeval_engine.evaluation_dataset import EvaluationDataset

        dataset = EvaluationDataset()
        stats = dataset.get_statistics()
        
        # Get all prompts for detailed info
        prompts = dataset.get_all_prompts()
        
        # Build category details
        category_details = {}
        for prompt in prompts:
            category = prompt["category"]
            if category not in category_details:
                category_details[category] = {
                    "count": 0,
                    "difficulties": {"easy": 0, "medium": 0, "hard": 0}
                }
            category_details[category]["count"] += 1
            category_details[category]["difficulties"][prompt["difficulty"]] += 1
        
        return JSONResponse(
            status_code=200,
            content={
                "total_prompts": stats["total_prompts"],
                "categories": stats["category_list"],
                "difficulties": list(stats["difficulties"].keys()),
                "category_counts": stats["categories"],
                "difficulty_counts": stats["difficulties"],
                "category_details": category_details
            }
        )
        
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get dataset info: {str(e)}"
        )


async def upload_deepeval_dataset_controller(
    dataset: UploadFile,
    organization_id: int,
    org_id: str,
    dataset_type: str = "chatbot",
    turn_type: str = "single-turn",
    user_id: Optional[str] = None,
    replace_path: Optional[str] = None,
) -> JSONResponse:
    """
    Upload a custom dataset JSON file for DeepEval and return a server-relative path
    that can be referenced in evaluation configs as dataset.path.
    """
    try:
        if not dataset:
            raise HTTPException(status_code=400, detail="No dataset file provided")

        # Validate dataset_type
        valid_types = ["chatbot", "rag", "agent"]
        if dataset_type not in valid_types:
            dataset_type = "chatbot"
        
        # Validate turn_type
        valid_turn_types = ["single-turn", "multi-turn", "simulated"]
        if turn_type not in valid_turn_types:
            turn_type = "single-turn"

        # Basic content-type check (best-effort)
        content_type = (dataset.content_type or "").lower()
        if "json" not in content_type and not dataset.filename.lower().endswith(".json"):
            raise HTTPException(status_code=400, detail="Dataset must be a JSON file")

        # Read and validate JSON
        content_bytes = await dataset.read()
        try:
            data = json.loads(content_bytes.decode("utf-8"))
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid JSON: {e}")

        # Minimal schema check: expect a list of prompt objects
        if not isinstance(data, list):
            raise HTTPException(status_code=400, detail="Dataset JSON must be an array of prompt objects")

        # Simulated datasets: only scenario rows (the runner runs a file with any other
        # row as plain prompts), and each needs the outcome the simulator works toward
        if turn_type == "simulated":
            if not data:
                raise HTTPException(status_code=400, detail="A simulated dataset needs at least one scenario.")
            for index, item in enumerate(data, 1):
                if not is_scenario_row(item):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Row {index} is not a scenario. Each row needs a scenario and no prompt or turns.",
                    )
                if not str(item.get("expected_outcome") or "").strip():
                    raise HTTPException(
                        status_code=400,
                        detail=f"Scenario {index} has no expected_outcome. Each scenario needs one.",
                    )

        # Build upload path (Docker: /app/data/uploads, Local: EvaluationModule/data/uploads)
        uploads_root = _get_uploads_root()
        uploads_dir = uploads_root / str(organization_id)
        uploads_dir.mkdir(parents=True, exist_ok=True)

        # An edit replaces one of the organization's own uploads, never a built-in
        old_file = None
        if replace_path:
            try:
                if PurePosixPath(replace_path).parts[:2] != ("data", "uploads"):
                    raise ValueError(replace_path)
                old_file = resolve_dataset_path(replace_path, organization_id)
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid dataset path: access denied")

        # Use only the original filename, no timestamp prefix
        original_name = dataset.filename.replace("/", "_").replace("\\", "_")
        if original_name.lower().endswith(".json"):
            original_name = original_name[:-5]
        
        # Extract dataset name from filename (clean it up) - just the file name
        # Apply title case so each word is capitalized
        dataset_name = original_name.replace("_", " ").replace("-", " ").strip().title()
        if not dataset_name:
            dataset_name = "Untitled Dataset"
        
        # Count prompts - only count items with actual content
        prompt_count = 0
        if isinstance(data, list):
            for item in data:
                if isinstance(item, dict):
                    # Single-turn: check if prompt field has content
                    if item.get("prompt") and str(item.get("prompt", "")).strip():
                        prompt_count += 1
                    # Multi-turn: check if turns array has at least one turn with content
                    elif item.get("turns") and isinstance(item.get("turns"), list) and len(item.get("turns", [])) > 0:
                        # Verify at least one turn has content
                        has_content = any(
                            turn.get("content") and str(turn.get("content", "")).strip()
                            for turn in item.get("turns", [])
                            if isinstance(turn, dict)
                        )
                        if has_content:
                            prompt_count += 1
                    # Simulated: a scenario the runner turns into a conversation
                    elif turn_type == "simulated" and str(item.get("scenario") or "").strip():
                        prompt_count += 1

        # Use original filename without timestamp prefix
        filename = f"{original_name}.json"
        full_path = uploads_dir / filename

        # If file exists, add a suffix to both filename and display name
        counter = 1
        final_dataset_name = dataset_name
        while full_path.exists() and full_path.resolve() != old_file:
            filename = f"{original_name}_{counter}.json"
            final_dataset_name = f"{dataset_name} ({counter + 1})"
            full_path = uploads_dir / filename
            counter += 1

        # Return path relative to EvaluationModule for runner consumption
        relative_path = str(Path("data") / "uploads" / str(organization_id) / filename)
        values = dict(
            organization_id=organization_id,
            name=final_dataset_name,
            path=relative_path,
            size=len(content_bytes),
            prompt_count=prompt_count,
            dataset_type=dataset_type,
            turn_type=turn_type,
        )
        # The file takes its name only once the row is committed, so a failed write
        # leaves no orphan file and an edited dataset keeps its old content
        temp_path = full_path.with_name(f"{filename}.tmp")
        try:
            # Save pretty JSON back to disk to ensure UTF-8 and normalized formatting
            with open(temp_path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            async with get_db() as db:
                if replace_path:
                    if not await replace_user_dataset(db=db, old_path=replace_path, **values):
                        raise HTTPException(status_code=404, detail="Dataset not found")
                else:
                    await create_user_dataset(db=db, created_by=user_id, **values)
                await db.commit()
            temp_path.replace(full_path)
        finally:
            temp_path.unlink(missing_ok=True)
        if old_file and old_file != full_path.resolve():
            old_file.unlink(missing_ok=True)

        return JSONResponse(
            status_code=201,
            content={
                "message": "Dataset uploaded successfully",
                "path": relative_path,
                "filename": filename,
                "size": len(content_bytes),
                "organizationId": organization_id,
                "datasetType": dataset_type,
                "turnType": turn_type,
            },
        )
    except HTTPException:
        raise
    except Exception as e:
        # A database error quotes the SQL and its values
        print(f"Failed to upload dataset: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Failed to upload dataset")


def _get_evaluation_module_path() -> Path:
    """
    Returns the path to EvaluationModule/data directory.
    Used for user uploads and other data files.
    """
    root_path = Path(__file__).parent.parent.parent.parent
    return root_path / "EvaluationModule" / "data"


def _extract_dataset_stats(file_path: Path) -> dict:
    """
    Extract statistics from a dataset JSON file.
    Returns test count, categories, difficulty distribution, and topics.
    """
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        if not isinstance(data, list):
            return {}

        total_tests = len(data)
        categories = set()
        difficulties = {"easy": 0, "medium": 0, "hard": 0}

        for item in data:
            if isinstance(item, dict):
                if "category" in item:
                    categories.add(item["category"])
                if "difficulty" in item:
                    diff = item.get("difficulty", "").lower()
                    if diff in difficulties:
                        difficulties[diff] += 1

        return {
            "test_count": total_tests,
            "categories": sorted(list(categories)),
            "category_count": len(categories),
            "difficulty": difficulties,
        }
    except Exception:
        return {}


def _load_dataset_metadata(file_path: Path) -> dict:
    """
    Load optional metadata from a companion .meta.json file.
    Returns description, tags, and other metadata if available.
    """
    meta_path = file_path.with_suffix(".meta.json")
    if meta_path.exists():
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}


async def list_deepeval_datasets_controller() -> JSONResponse:
    """
    List available built-in datasets grouped by use case.
    Looks under EvaluationModule/data/datasets.
    Includes statistics (test count, categories, difficulty) and metadata.
    """
    base = _safe_evalmodule_data_root()
    result = {
        "chatbot": [],
        "rag": [],
        "agent": [],
        "safety": [],
    }
    try:
        subdirs = ["chatbot", "rag", "agent", "safety"]
        for sub in subdirs:
            sd = base / sub
            if not sd.exists():
                continue
            for f in sd.glob("*.json"):
                # Skip metadata files
                if f.stem.endswith(".meta"):
                    continue

                stats = _extract_dataset_stats(f)
                metadata = _load_dataset_metadata(f)

                dataset_info = {
                    "key": f"{sub}/{f.name}",
                    "name": f.stem.replace("_", " ").title(),
                    "path": str(f.relative_to(base)),
                    "use_case": sub,
                    **stats,
                    **metadata,
                }
                result[sub].append(dataset_info)

        return JSONResponse(status_code=200, content={"datasets": result})
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list datasets: {e}")


async def read_deepeval_dataset_controller(path: str, organization_id: int) -> JSONResponse:
    """
    Return the JSON contents of a dataset at a relative path.
    Path can be:
    - Relative to datasets folder (e.g., "chatbot/chatbot_basic.json")
    - For the organization's own uploads: "data/uploads/{organization_id}/file.json"
    """
    try:
        try:
            target = resolve_dataset_path(path, organization_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid dataset path: access denied")

        if not target.is_file():
            raise HTTPException(status_code=404, detail="Dataset file not found")

        with open(target, "r", encoding="utf-8") as f:
            data = json.load(f)

        if not isinstance(data, list):
            raise HTTPException(status_code=400, detail="Dataset file is not a list of prompts")

        return JSONResponse(status_code=200, content={"path": path, "prompts": data})
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to read dataset: {e}")
    # End of read_deepeval_dataset_controller


async def list_user_datasets_controller(
    organization_id: int,
    org_id: Optional[str] = None,
) -> JSONResponse:
    """
    List user-uploaded datasets from the database (organization-scoped).
    Optionally filter by org_id.
    """
    try:
        async with get_db() as db:
            items = await list_user_datasets(organization_id=organization_id, db=db)
            return JSONResponse(status_code=200, content={"datasets": items})
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list user datasets: {e}")


async def delete_user_datasets_controller(organization_id: int, paths: list[str]) -> JSONResponse:
    """
    Delete user-uploaded datasets by paths (organization-scoped).
    Security: Only allows deletion within the organization's own uploads directory.
    """
    try:
        uploads_root = _get_uploads_root()
        org_uploads_dir = (uploads_root / str(organization_id)).resolve()
        deleted_count = 0

        async with get_db() as db:
            from crud.deepeval_datasets import delete_user_datasets

            # Delete from database
            await delete_user_datasets(organization_id=organization_id, db=db, paths=paths)

            # Delete physical files
            for path in paths:
                try:
                    # Path format: "data/uploads/{organization_id}/{filename}"
                    path_parts = path.split("/")
                    if len(path_parts) >= 4 and path_parts[2] == str(organization_id):
                        filename = "/".join(path_parts[3:])
                        file_path = (org_uploads_dir / filename).resolve()
                        # Security check: ensure file is within organization's uploads directory
                        if file_path.is_relative_to(org_uploads_dir) and file_path.is_file():
                            file_path.unlink()
                            deleted_count += 1
                        else:
                            print(f"Security: Blocked deletion of {path} - outside org directory")
                    else:
                        print(f"Security: Blocked deletion of {path} - invalid path or wrong org")
                except Exception as e:
                    print(f"Failed to delete file {path}: {e}")

            await db.commit()

        return JSONResponse(
            status_code=200,
            content={"message": f"Deleted {deleted_count} dataset(s)", "deleted": deleted_count}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete datasets: {e}")


# ==================== SCORERS ====================

def _judge_target(config: Dict[str, Any]) -> tuple:
    """(provider, endpoint URL, API key) of a scorer's judge, merged as the runner merges them."""
    # The API does not check the type of a saved config
    config = config if isinstance(config, dict) else {}
    judge = config.get("judgeModel")
    judge = judge if isinstance(judge, dict) else {}
    return (
        str(judge.get("provider") or config.get("provider") or "openai").lower(),
        judge.get("endpointUrl") or config.get("endpointUrl"),
        judge.get("apiKey") or config.get("apiKey"),
    )


def _public_scorer(scorer: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The scorer as the API returns it: no judge key, only whether one is saved."""
    if not scorer:
        return scorer
    config = scorer.get("config") or {}
    return {**scorer, "config": strip_secrets(config), "hasApiKey": bool(_judge_target(config)[2])}


def _keep_saved_judge_key(stored: Dict[str, Any], new: Dict[str, Any]) -> None:
    """
    The browser never gets the key back, so a config saved without one keeps the stored
    key, but only for the same provider and URL. An empty "apiKey" removes it.
    """
    judge = new.get("judgeModel")
    target = judge if isinstance(judge, dict) else new
    provider, url, key = _judge_target(stored)
    if "apiKey" in target or "apiKey" in new:
        return
    if key and _judge_target(new)[:2] == (provider, url):
        target["apiKey"] = key

async def list_deepeval_scorers_controller(
    organization_id: int,
    org_id: Optional[str] = None,
) -> JSONResponse:
    """
    List scorer definitions for the current organization (optionally filtered by project).
    """
    try:
        async with get_db() as db:
            items = await list_scorers(organization_id=organization_id, db=db)
            return JSONResponse(status_code=200, content={"scorers": [_public_scorer(s) for s in items]})
    except Exception as e:
        error_str = str(e).lower()
        # If the table doesn't exist yet, return empty list instead of 500 error
        if "does not exist" in error_str or "undefined" in error_str or "relation" in error_str:
            return JSONResponse(status_code=200, content={"scorers": []})
        raise HTTPException(status_code=500, detail=f"Failed to list scorers: {e}")


async def create_deepeval_scorer_controller(
    *,
    organization_id: int,
    payload: Dict[str, Any],
) -> JSONResponse:
    """
    Create a new scorer definition.

    Expected payload (fields optional except name, type, metric_key):
    {
      "id": "optional custom id; generated if missing",
      "projectId": "project_123" | null,
      "name": "Answer correctness (LLM)",
      "description": "...",
      "type": "llm" | "builtin" | "custom",
      "metricKey": "answer_correctness",
      "config": { ... scorer-specific config ... },
      "enabled": true,
      "defaultThreshold": 0.7,
      "weight": 1.0
    }
    """
    from uuid import uuid4

    scorer_id = payload.get("id") or f"scorer_{uuid4().hex}"
    org_id = payload.get("orgId")
    name = payload.get("name")
    scorer_type = payload.get("type") or "llm"
    metric_key = payload.get("metricKey")

    if not name or not metric_key:
        raise HTTPException(status_code=400, detail="Both 'name' and 'metricKey' are required")

    description = payload.get("description")
    config = payload.get("config") or {}
    enabled = bool(payload.get("enabled", True))
    # A missing threshold persists NULL, which used to silence the pass/fail check
    # entirely (issue #4783). Default to the same 0.5 used everywhere else.
    default_threshold = payload.get("defaultThreshold")
    if default_threshold is None:
        default_threshold = 0.5
    weight = payload.get("weight")
    created_by = payload.get("createdBy")

    try:
        async with get_db() as db:
            created = await create_scorer(
                scorer_id=scorer_id,
                name=name,
                description=description,
                scorer_type=scorer_type,
                metric_key=metric_key,
                config=config,
                enabled=enabled,
                default_threshold=default_threshold,
                weight=weight,
                organization_id=organization_id,
                created_by=created_by,
                db=db,
            )
            await db.commit()

        if not created:
            raise HTTPException(status_code=500, detail="Failed to create scorer")

        return JSONResponse(status_code=201, content=_public_scorer(created))
    except HTTPException:
        raise
    except Exception as e:
        print(f"Failed to create scorer: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Failed to create scorer")


async def update_deepeval_scorer_controller(
    scorer_id: str,
    *,
    organization_id: int,
    payload: Dict[str, Any],
) -> JSONResponse:
    """
    Update an existing scorer definition.
    """
    try:
        config = payload.get("config")
        async with get_db() as db:
            if isinstance(config, dict):
                stored = await get_scorer_by_id(scorer_id=scorer_id, organization_id=organization_id, db=db)
                if stored:
                    _keep_saved_judge_key(stored.get("config") or {}, config)
            updated = await update_scorer(
                scorer_id=scorer_id,
                organization_id=organization_id,
                name=payload.get("name"),
                description=payload.get("description"),
                scorer_type=payload.get("type"),
                metric_key=payload.get("metricKey"),
                config=config,
                enabled=payload.get("enabled"),
                default_threshold=payload.get("defaultThreshold"),
                weight=payload.get("weight"),
                db=db,
            )
            await db.commit()

        if not updated:
            raise HTTPException(status_code=404, detail="Scorer not found")

        return JSONResponse(status_code=200, content=_public_scorer(updated))
    except HTTPException:
        raise
    except Exception as e:
        # A database error quotes its parameters, which include the config and its key
        print(f"Failed to update scorer {scorer_id}: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Failed to update scorer")


async def delete_deepeval_scorer_controller(
    scorer_id: str,
    *,
    organization_id: int,
) -> JSONResponse:
    """
    Delete a scorer definition.
    """
    try:
        async with get_db() as db:
            deleted = await delete_scorer(scorer_id=scorer_id, organization_id=organization_id, db=db)
            await db.commit()

        if not deleted:
            raise HTTPException(status_code=404, detail="Scorer not found")

        return JSONResponse(
            status_code=200,
            content={"message": "Scorer deleted successfully", "id": scorer_id},
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete scorer: {e}")


async def test_deepeval_scorer_controller(
    scorer_id: str,
    *,
    organization_id: int,
    payload: Dict[str, Any],
) -> JSONResponse:
    """
    Test a scorer with sample input/output data.

    Expected payload:
    {
      "input": "The source text to evaluate...",
      "output": "The model's output to judge...",
      "expected": "Optional expected/reference output..."
    }
    """
    try:
        # Get scorer config from database
        async with get_db() as db:
            scorer = await get_scorer_by_id(scorer_id=scorer_id, organization_id=organization_id, db=db)
        
        if not scorer:
            raise HTTPException(status_code=404, detail="Scorer not found")
        
        if scorer.get("type") != "llm":
            raise HTTPException(
                status_code=400, 
                detail="Only LLM judge scorers can be tested via this endpoint"
            )
        
        # Extract test data from payload
        input_text = payload.get("input", "")
        output_text = payload.get("output", "")
        expected_text = payload.get("expected", "")
        
        if not input_text or not output_text:
            raise HTTPException(
                status_code=400,
                detail="Both 'input' and 'output' are required for testing"
            )
        
        # Runs in the server process: use this org's saved key, never the server environment
        from routers.evaluation_logs import _newest_saved_key

        async def org_key(provider: str) -> Optional[str]:
            return await _newest_saved_key(organization_id, provider)

        result = await run_custom_scorer(
            scorer_config=scorer,
            input_text=input_text,
            output_text=output_text,
            expected_text=expected_text,
            key_resolver=org_key,
        )
        
        return JSONResponse(
            status_code=200,
            content={
                "scorerId": result.scorer_id,
                "scorerName": result.scorer_name,
                "label": result.label,
                "score": result.score,
                "passed": result.passed,
                "rawResponse": result.raw_response,
                # Set when the judge could not be called; label and score are placeholders
                "error": result.error,
                # LiteLLM's price for the judge call; null when unknown (not via the gateway)
                "costUsd": result.cost_usd,
                "tokenUsage": {
                    "promptTokens": result.prompt_tokens,
                    "completionTokens": result.completion_tokens,
                    "totalTokens": result.total_tokens,
                } if result.total_tokens else None,
            },
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to test scorer: {e}")


# ==================== MODELS ====================


async def list_deepeval_models_controller(
    organization_id: int,
    org_id: Optional[str] = None,
) -> JSONResponse:
    """
    List saved model configurations for the current organization.
    """
    from crud.deepeval_models import list_models

    try:
        async with get_db() as db:
            items = await list_models(organization_id=organization_id, db=db)
            return JSONResponse(status_code=200, content={"models": items})
    except Exception as e:
        error_str = str(e).lower()
        # If the table doesn't exist yet, return empty list instead of 500 error
        if "does not exist" in error_str or "undefined" in error_str or "relation" in error_str:
            return JSONResponse(status_code=200, content={"models": []})
        raise HTTPException(status_code=500, detail=f"Failed to list models: {e}")


async def create_deepeval_model_controller(
    *,
    organization_id: int,
    payload: Dict[str, Any],
) -> JSONResponse:
    """
    Create a new saved model configuration.

    Expected payload:
    {
      "id": "optional custom id; generated if missing",
      "orgId": "org_123" | null,
      "name": "gpt-4o",
      "provider": "openai",
      "endpointUrl": "optional custom endpoint"
    }
    """
    from uuid import uuid4
    from crud.deepeval_models import create_model

    model_id = payload.get("id") or f"model_{uuid4().hex}"
    org_id = payload.get("orgId")
    name = payload.get("name")
    provider = payload.get("provider")

    if not org_id:
        raise HTTPException(status_code=400, detail="'orgId' is required")
    if not name or not provider:
        raise HTTPException(status_code=400, detail="Both 'name' and 'provider' are required")

    endpoint_url = payload.get("endpointUrl")
    created_by = payload.get("createdBy")

    try:
        async with get_db() as db:
            created = await create_model(
                model_id=model_id,
                name=name,
                provider=provider,
                endpoint_url=endpoint_url,
                organization_id=organization_id,
                created_by=created_by,
                db=db,
            )
            await db.commit()

        if not created:
            raise HTTPException(status_code=500, detail="Failed to create model")

        return JSONResponse(status_code=201, content={"model": created})
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create model: {e}")


async def update_deepeval_model_controller(
    model_id: str,
    *,
    organization_id: int,
    payload: Dict[str, Any],
) -> JSONResponse:
    """
    Update an existing saved model configuration.
    """
    from crud.deepeval_models import update_model

    try:
        async with get_db() as db:
            updated = await update_model(
                model_id=model_id,
                organization_id=organization_id,
                name=payload.get("name"),
                provider=payload.get("provider"),
                endpoint_url=payload.get("endpointUrl"),
                db=db,
            )
            await db.commit()

        if not updated:
            raise HTTPException(status_code=404, detail="Model not found")

        return JSONResponse(status_code=200, content={"model": updated})
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to update model: {e}")


async def delete_deepeval_model_controller(
    model_id: str,
    *,
    organization_id: int,
) -> JSONResponse:
    """
    Delete a saved model configuration.
    """
    from crud.deepeval_models import delete_model

    try:
        async with get_db() as db:
            deleted = await delete_model(model_id=model_id, organization_id=organization_id, db=db)
            await db.commit()

        if not deleted:
            raise HTTPException(status_code=404, detail="Model not found")

        return JSONResponse(
            status_code=200,
            content={"message": "Model deleted", "modelId": model_id},
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete model: {e}")


# ==================== LATEST MODEL/SCORER FOR EXPERIMENTS ====================


async def get_latest_model_controller(
    organization_id: int,
    org_id: Optional[str] = None,
) -> JSONResponse:
    """
    Get the most recently added/updated model configuration.
    Used for auto-populating experiment forms.
    """
    from crud.deepeval_models import get_latest_model

    try:
        async with get_db() as db:
            model = await get_latest_model(organization_id=organization_id, db=db)
            return JSONResponse(status_code=200, content={"model": model})
    except Exception as e:
        error_str = str(e).lower()
        if "does not exist" in error_str or "undefined" in error_str or "relation" in error_str:
            return JSONResponse(status_code=200, content={"model": None})
        raise HTTPException(status_code=500, detail=f"Failed to get latest model: {e}")


async def get_latest_scorer_controller(
    organization_id: int,
    org_id: Optional[str] = None,
) -> JSONResponse:
    """
    Get the most recently added/updated scorer (judge) configuration.
    Used for auto-populating experiment forms.
    """
    from crud.deepeval_scorers import get_latest_scorer

    try:
        async with get_db() as db:
            scorer = await get_latest_scorer(organization_id=organization_id, db=db)
            return JSONResponse(status_code=200, content={"scorer": _public_scorer(scorer)})
    except Exception as e:
        error_str = str(e).lower()
        if "does not exist" in error_str or "undefined" in error_str or "relation" in error_str:
            return JSONResponse(status_code=200, content={"scorer": None})
        raise HTTPException(status_code=500, detail=f"Failed to get latest scorer: {e}")

