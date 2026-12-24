"""
Where datasets live on disk and which of them an organization may open.
FastAPI-free: the evaluation subprocess imports it.
"""

from pathlib import Path, PurePosixPath

from scripts.migrate_to_shared_schema import get_tenant_hash


def _safe_evalmodule_data_root() -> Path:
    """
    Returns the path to built-in datasets.
    In Docker: /app/datasets
    In development: EvaluationModule/data/datasets (relative to repo root)
    """
    # Check for Docker environment first (datasets copied to /app/datasets)
    docker_datasets = Path("/app/datasets")
    if docker_datasets.exists():
        return docker_datasets

    # Fallback for local development
    root_path = Path(__file__).parent.parent.parent.parent
    evaluation_module_path = root_path / "EvaluationModule"
    return evaluation_module_path / "data" / "datasets"


def _get_uploads_root() -> Path:
    """
    Returns the path to user uploads directory.
    In Docker: /app/data/uploads (mounted as volume for persistence)
    In development: EvaluationModule/data/uploads (relative to repo root)
    """
    # Check for Docker environment first
    docker_uploads = Path("/app/data/uploads")
    if docker_uploads.exists():
        return docker_uploads

    # Fallback for local development
    root_path = Path(__file__).parent.parent.parent.parent
    return root_path / "EvaluationModule" / "data" / "uploads"


def resolve_dataset_path(dataset_path: str, organization_id: int) -> Path:
    """
    A built-in dataset ("chatbot/x.json", older "data/datasets/chatbot/x.json") or one
    of the organization's uploads ("data/uploads/{organization_id}/x.json"). Anything
    else raises ValueError. The file may not exist.
    """
    error = ValueError(f"Invalid dataset path: {dataset_path}")
    rel = PurePosixPath(dataset_path)  # drops "." and empty segments
    parts = rel.parts
    if not parts or rel.is_absolute() or ".." in parts or dataset_path.startswith("\\"):
        raise error
    if parts[:2] == ("data", "uploads"):
        # Uploads from before the shared schema sit under the organization's tenant hash.
        own = (str(organization_id), get_tenant_hash(organization_id))
        if len(parts) < 4 or parts[2] not in own:
            raise error
        base, parts = _get_uploads_root() / parts[2], parts[3:]
    else:
        base = _safe_evalmodule_data_root()
        if parts[:2] == ("data", "datasets"):
            parts = parts[2:]
    base = base.resolve()
    target = base.joinpath(*parts).resolve()
    if not target.is_relative_to(base):
        raise error
    return target
