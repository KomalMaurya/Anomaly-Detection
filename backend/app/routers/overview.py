"""Overview, KPI summary, and healthcheck endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy import case, func, select, text
from sqlalchemy.orm import Session

from app.db import get_db, is_postgres
from app.models import AnomalyEvent, MeterReading, ModelPrediction, ModelRun
from app.schemas import HealthResponse, OverviewResponse, ShowcaseEventSummary
from app.services.ml_service import ml_service
from app.utils import format_timestamp, safe_float, sanitize_for_json

router = APIRouter(tags=["overview"])


@router.get("/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    """Return database connectivity, loaded model status, and table row counts."""
    db_connected = False
    row_counts = {
        "meter_readings": 0,
        "model_predictions": 0,
        "anomaly_events": 0,
        "model_runs": 0,
    }
    try:
        db.execute(text("SELECT 1"))
        db_connected = True
        row_counts["meter_readings"] = int(
            db.scalar(select(func.count()).select_from(MeterReading)) or 0
        )
        row_counts["model_predictions"] = int(
            db.scalar(select(func.count()).select_from(ModelPrediction)) or 0
        )
        row_counts["anomaly_events"] = int(
            db.scalar(select(func.count()).select_from(AnomalyEvent)) or 0
        )
        row_counts["model_runs"] = int(
            db.scalar(select(func.count()).select_from(ModelRun)) or 0
        )
    except Exception:
        db_connected = False

    model_details = ml_service.model_status()
    return HealthResponse(
        status="ok" if db_connected else "degraded",
        database_connected=db_connected,
        database_dialect="postgresql" if is_postgres(db.get_bind()) else "sqlite",
        models_loaded=all(model_details.values()),
        model_details=model_details,
        row_counts=row_counts,
    )


@router.get("/overview", response_model=OverviewResponse)
def get_overview(db: Session = Depends(get_db)) -> OverviewResponse:
    """Return dataset partition counts, consensus breakdown, review triage counts, and 4-model showcase events."""
    total_intervals = int(db.scalar(select(func.count()).select_from(MeterReading)) or 0)
    train_intervals = int(
        db.scalar(
            select(func.count())
            .select_from(MeterReading)
            .where(MeterReading.partition == "train")
        )
        or 0
    )
    test_intervals = int(
        db.scalar(
            select(func.count())
            .select_from(MeterReading)
            .where(MeterReading.partition == "test")
        )
        or 0
    )
    candidate_count = int(db.scalar(select(func.count()).select_from(AnomalyEvent)) or 0)
    candidate_rate = (
        (100.0 * candidate_count / test_intervals) if test_intervals > 0 else 0.0
    )

    consensus_breakdown = {"1": 0, "2": 0, "3": 0, "4": 0}
    cons_rows = db.execute(
        select(AnomalyEvent.num_models_flagged, func.count()).group_by(
            AnomalyEvent.num_models_flagged
        )
    ).all()
    for n_flagged, cnt in cons_rows:
        consensus_breakdown[str(int(n_flagged))] = int(cnt)

    review_breakdown = {"unreviewed": 0, "confirmed_normal": 0, "flagged_fault": 0}
    rev_rows = db.execute(
        select(AnomalyEvent.review_status, func.count()).group_by(
            AnomalyEvent.review_status
        )
    ).all()
    for status_val, cnt in rev_rows:
        review_breakdown[str(status_val)] = int(cnt)

    flag_sums = db.execute(
        select(
            func.sum(case((ModelPrediction.stat_is_anomaly.is_(True), 1), else_=0)),
            func.sum(case((ModelPrediction.if_is_anomaly.is_(True), 1), else_=0)),
            func.sum(case((ModelPrediction.lstm_pred_is_anomaly.is_(True), 1), else_=0)),
            func.sum(case((ModelPrediction.lstm_ae_is_anomaly.is_(True), 1), else_=0)),
        )
    ).one()

    model_flag_counts = {
        "Statistical_Baseline": int(flag_sums[0] or 0),
        "Isolation_Forest": int(flag_sums[1] or 0),
        "LSTM_Prediction": int(flag_sums[2] or 0),
        "LSTM_Autoencoder": int(flag_sums[3] or 0),
    }

    showcase_rows = (
        db.scalars(
            select(AnomalyEvent)
            .where(AnomalyEvent.num_models_flagged == 4)
            .order_by(AnomalyEvent.timestamp.asc())
        )
        .all()
    )
    showcase_events = [
        ShowcaseEventSummary(
            timestamp=format_timestamp(ev.timestamp),
            actual_power_kw=float(ev.actual_power_kw),
            consensus_level=ev.consensus_level,
            num_models_flagged=int(ev.num_models_flagged),
            context_expected_median_kw=safe_float(ev.context_expected_median_kw),
            context_z_score=safe_float(ev.context_z_score),
            review_status=ev.review_status,
            top_shap_features=sanitize_for_json(ev.top_shap_features or []),
            human_readable_diagnostic=ev.human_readable_diagnostic,
        )
        for ev in showcase_rows
    ]

    return OverviewResponse(
        total_intervals=total_intervals,
        train_intervals=train_intervals,
        test_intervals=test_intervals,
        candidate_anomaly_count=candidate_count,
        candidate_rate_percent=round(candidate_rate, 4),
        consensus_breakdown=consensus_breakdown,
        review_status_breakdown=review_breakdown,
        model_flag_counts=model_flag_counts,
        showcase_four_model_events=showcase_events,
    )
