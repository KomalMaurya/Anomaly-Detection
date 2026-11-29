"""Model benchmarks, regression metrics, thresholds, and global SHAP importance endpoint."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ModelRun
from app.schemas import ModelMetricsResponse
from app.services.ml_service import ml_service
from app.utils import sanitize_for_json

router = APIRouter(tags=["models"])


@router.get("/models/metrics", response_model=ModelMetricsResponse)
def get_model_metrics(db: Session = Depends(get_db)) -> ModelMetricsResponse:
    """Return model flag rates, LSTM MAE/RMSE metrics, saved thresholds, and global SHAP ranking."""
    run = db.scalar(select(ModelRun).order_by(desc(ModelRun.id)).limit(1))
    if run is None:
        raise HTTPException(
            status_code=404,
            detail="No model run benchmark records found. Run backend/seed.py first.",
        )

    comparison = sanitize_for_json(run.model_comparison_json or {})
    thresholds = ml_service.get_thresholds()

    return ModelMetricsResponse(
        metadata=sanitize_for_json(run.metadata_json or {}),
        evaluation_metrics=sanitize_for_json(run.evaluation_metrics_json or []),
        classical_comparison=comparison.get("classical", []),
        deep_learning_comparison=comparison.get("deep_learning", []),
        global_shap_ranking=sanitize_for_json(run.global_shap_ranking_json or []),
        thresholds=thresholds,
    )
