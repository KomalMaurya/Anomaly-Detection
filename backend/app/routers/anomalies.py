"""Anomaly catalog, forensic XAI inspection, and operator review triage endpoints."""

import math
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import asc, desc, func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import AnomalyEvent, MeterReading, ModelPrediction
from app.schemas import (
    AnomalyEventListItem,
    AnomalyForensicDetailResponse,
    ContextWindowPoint,
    ModelFilterType,
    PaginatedAnomaliesResponse,
    ReviewStatusType,
    ReviewUpdateRequest,
    ShapFeatureItem,
    SortByType,
    SortOrderType,
)
from app.services.ml_service import ml_service
from app.utils import format_timestamp, parse_timestamp, safe_float, sanitize_for_json

router = APIRouter(tags=["anomalies"])

MODEL_FILTER_COLUMNS = {
    "Statistical_Baseline": ModelPrediction.stat_is_anomaly,
    "Isolation_Forest": ModelPrediction.if_is_anomaly,
    "LSTM_Prediction": ModelPrediction.lstm_pred_is_anomaly,
    "LSTM_Autoencoder": ModelPrediction.lstm_ae_is_anomaly,
}

SORT_COLUMNS = {
    "timestamp": AnomalyEvent.timestamp,
    "actual_power_kw": AnomalyEvent.actual_power_kw,
    "context_z_score": AnomalyEvent.context_z_score,
    "num_models_flagged": AnomalyEvent.num_models_flagged,
}


def _serialize_anomaly_item(ev: AnomalyEvent) -> AnomalyEventListItem:
    return AnomalyEventListItem(
        id=int(ev.id),
        timestamp=format_timestamp(ev.timestamp),
        actual_power_kw=safe_float(ev.actual_power_kw, default=0.0) or 0.0,
        consensus_level=ev.consensus_level,
        num_models_flagged=int(ev.num_models_flagged),
        context_cohort_size=int(ev.context_cohort_size),
        context_expected_median_kw=safe_float(ev.context_expected_median_kw),
        context_expected_mean_kw=safe_float(ev.context_expected_mean_kw),
        context_abs_deviation_kw=safe_float(ev.context_abs_deviation_kw),
        context_percentile=safe_float(ev.context_percentile),
        context_z_score=safe_float(ev.context_z_score),
        sub1_wh=safe_float(ev.sub1_wh, default=0.0) or 0.0,
        sub2_wh=safe_float(ev.sub2_wh, default=0.0) or 0.0,
        sub3_wh=safe_float(ev.sub3_wh, default=0.0) or 0.0,
        model_flags=sanitize_for_json(ev.model_flags or {}),
        model_scores=sanitize_for_json(ev.model_scores or {}),
        submetering_clues=sanitize_for_json(ev.submetering_clues or []),
        top_shap_features=[
            ShapFeatureItem(**sanitize_for_json(item))
            for item in (ev.top_shap_features or [])
        ],
        human_readable_diagnostic=ev.human_readable_diagnostic,
        review_status=ev.review_status,
        review_notes=ev.review_notes,
        reviewed_at=format_timestamp(ev.reviewed_at) if ev.reviewed_at else None,
    )


def _meter_reading_to_feature_dict(mr: MeterReading) -> dict:
    return {
        "Global_active_power": safe_float(mr.global_active_power),
        "Global_reactive_power": safe_float(mr.global_reactive_power),
        "Voltage": safe_float(mr.voltage),
        "Global_intensity": safe_float(mr.global_intensity),
        "Sub_metering_1": safe_float(mr.sub_metering_1),
        "Sub_metering_2": safe_float(mr.sub_metering_2),
        "Sub_metering_3": safe_float(mr.sub_metering_3),
        "hour": int(mr.hour),
        "day_of_week": int(mr.day_of_week),
        "is_weekend": int(mr.is_weekend),
        "month": int(mr.month),
        "lag_1": safe_float(mr.lag_1),
        "lag_4": safe_float(mr.lag_4),
        "rolling_mean_4": safe_float(mr.rolling_mean_4),
        "rolling_std_4": safe_float(mr.rolling_std_4),
        "consumption_change": safe_float(mr.consumption_change),
    }


@router.get("/anomalies", response_model=PaginatedAnomaliesResponse)
def list_anomalies(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=500),
    min_consensus: Optional[int] = Query(default=None, ge=1, le=4),
    model: Optional[ModelFilterType] = Query(default=None),
    review_status: Optional[ReviewStatusType] = Query(default=None),
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
    sort_by: SortByType = Query(default="timestamp"),
    order: SortOrderType = Query(default="asc"),
    db: Session = Depends(get_db),
) -> PaginatedAnomaliesResponse:
    """List paginated, filterable, and sortable Context-Aware XAI anomaly events."""
    stmt = select(AnomalyEvent)
    if model is not None:
        stmt = stmt.join(
            ModelPrediction, AnomalyEvent.timestamp == ModelPrediction.timestamp
        ).where(MODEL_FILTER_COLUMNS[model].is_(True))

    if min_consensus is not None:
        stmt = stmt.where(AnomalyEvent.num_models_flagged >= min_consensus)
    if review_status is not None:
        stmt = stmt.where(AnomalyEvent.review_status == review_status)

    if start:
        try:
            start_dt = parse_timestamp(start)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid 'start' timestamp: {start}") from exc
        stmt = stmt.where(AnomalyEvent.timestamp >= start_dt)
    if end:
        try:
            end_dt = parse_timestamp(end)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid 'end' timestamp: {end}") from exc
        stmt = stmt.where(AnomalyEvent.timestamp <= end_dt)

    total = int(
        db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    )

    sort_col = SORT_COLUMNS[sort_by]
    order_expr = asc(sort_col) if order == "asc" else desc(sort_col)
    stmt = stmt.order_by(order_expr, asc(AnomalyEvent.timestamp))
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)

    rows = db.scalars(stmt).all()
    total_pages = max(1, math.ceil(total / page_size))

    return PaginatedAnomaliesResponse(
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        items=[_serialize_anomaly_item(ev) for ev in rows],
    )


@router.get("/anomalies/{timestamp}", response_model=AnomalyForensicDetailResponse)
def get_anomaly_detail(
    timestamp: str,
    db: Session = Depends(get_db),
) -> AnomalyForensicDetailResponse:
    """Return full forensic XAI payload for a single anomaly timestamp."""
    try:
        target_dt = parse_timestamp(timestamp)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid timestamp: {timestamp}") from exc

    ev = db.scalar(select(AnomalyEvent).where(AnomalyEvent.timestamp == target_dt))
    if ev is None:
        raise HTTPException(
            status_code=404,
            detail=f"Anomaly event not found for timestamp {format_timestamp(target_dt)}",
        )

    mr = db.scalar(select(MeterReading).where(MeterReading.timestamp == target_dt))
    mp = db.scalar(select(ModelPrediction).where(ModelPrediction.timestamp == target_dt))

    # Full 16-feature TreeSHAP waterfall (cached by timestamp + features)
    full_waterfall_items: list[ShapFeatureItem] = []
    expected_path_length: Optional[float] = None
    if mr is not None:
        feat_dict = _meter_reading_to_feature_dict(mr)
        feat_tuple = tuple(sorted(feat_dict.items()))
        waterfall_raw, expected_path_length = ml_service.compute_cached_shap_for_timestamp(
            format_timestamp(target_dt), feat_tuple
        )
        full_waterfall_items = [
            ShapFeatureItem(**sanitize_for_json(item)) for item in waterfall_raw
        ]

    # ±6 hour surrounding waveform context
    win_start = target_dt - timedelta(hours=6)
    win_end = target_dt + timedelta(hours=6)
    win_rows = db.execute(
        select(
            MeterReading.timestamp,
            MeterReading.global_active_power,
            ModelPrediction.stat_expected_kw,
            ModelPrediction.lstm_pred_kw,
            ModelPrediction.models_flagged_count,
        )
        .outerjoin(ModelPrediction, MeterReading.timestamp == ModelPrediction.timestamp)
        .where(MeterReading.timestamp >= win_start, MeterReading.timestamp <= win_end)
        .order_by(MeterReading.timestamp.asc())
    ).all()

    surrounding_window = [
        ContextWindowPoint(
            timestamp=format_timestamp(r[0]),
            actual_power_kw=safe_float(r[1]),
            stat_expected_kw=safe_float(r[2]),
            lstm_pred_kw=safe_float(r[3]),
            models_flagged_count=int(r[4]) if r[4] is not None else None,
            is_target=(r[0] == target_dt),
        )
        for r in win_rows
    ]

    model_details = {}
    if mp is not None:
        model_details = sanitize_for_json(
            {
                "Statistical_Baseline": {
                    "expected_kw": safe_float(mp.stat_expected_kw),
                    "score": safe_float(mp.stat_score),
                    "is_anomaly": bool(mp.stat_is_anomaly),
                },
                "Isolation_Forest": {
                    "score": safe_float(mp.if_score),
                    "is_anomaly": bool(mp.if_is_anomaly),
                },
                "LSTM_Prediction": {
                    "predicted_kw": safe_float(mp.lstm_pred_kw),
                    "score": safe_float(mp.lstm_pred_score),
                    "is_anomaly": bool(mp.lstm_pred_is_anomaly),
                },
                "LSTM_Autoencoder": {
                    "reconstruction_error": safe_float(mp.lstm_ae_recon_error),
                    "score": safe_float(mp.lstm_ae_score),
                    "is_anomaly": bool(mp.lstm_ae_is_anomaly),
                },
            }
        )

    context_evaluation = sanitize_for_json(
        {
            "context_cohort_size": int(ev.context_cohort_size),
            "historical_expected_median_kw": safe_float(ev.context_expected_median_kw),
            "historical_expected_mean_kw": safe_float(ev.context_expected_mean_kw),
            "absolute_deviation_kw": safe_float(ev.context_abs_deviation_kw),
            "contextual_percentile": safe_float(ev.context_percentile),
            "contextual_z_score": safe_float(ev.context_z_score),
        }
    )

    return AnomalyForensicDetailResponse(
        id=int(ev.id),
        timestamp=format_timestamp(ev.timestamp),
        actual_power_kw=safe_float(ev.actual_power_kw, default=0.0) or 0.0,
        consensus_level=ev.consensus_level,
        num_models_flagged=int(ev.num_models_flagged),
        model_flags=sanitize_for_json(ev.model_flags or {}),
        model_scores=sanitize_for_json(ev.model_scores or {}),
        model_details=model_details,
        context_evaluation=context_evaluation,
        submetering_breakdown={
            "sub1_kitchen_wh": safe_float(ev.sub1_wh, default=0.0) or 0.0,
            "sub2_laundry_wh": safe_float(ev.sub2_wh, default=0.0) or 0.0,
            "sub3_hvac_water_wh": safe_float(ev.sub3_wh, default=0.0) or 0.0,
        },
        submetering_supporting_clues=sanitize_for_json(ev.submetering_clues or []),
        top_shap_features=[
            ShapFeatureItem(**sanitize_for_json(item))
            for item in (ev.top_shap_features or [])
        ],
        full_shap_waterfall=full_waterfall_items,
        shap_expected_path_length=safe_float(expected_path_length),
        surrounding_window_6h=surrounding_window,
        human_readable_diagnostic=ev.human_readable_diagnostic,
        review_status=ev.review_status,
        review_notes=ev.review_notes,
        reviewed_at=format_timestamp(ev.reviewed_at) if ev.reviewed_at else None,
    )


@router.patch("/anomalies/{timestamp}/review", response_model=AnomalyEventListItem)
def update_anomaly_review(
    timestamp: str,
    payload: ReviewUpdateRequest,
    db: Session = Depends(get_db),
) -> AnomalyEventListItem:
    """Persist operator triage status and review notes for an anomaly event."""
    try:
        target_dt = parse_timestamp(timestamp)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid timestamp: {timestamp}") from exc

    ev = db.scalar(select(AnomalyEvent).where(AnomalyEvent.timestamp == target_dt))
    if ev is None:
        raise HTTPException(
            status_code=404,
            detail=f"Anomaly event not found for timestamp {format_timestamp(target_dt)}",
        )

    ev.review_status = payload.review_status
    if "review_notes" in payload.model_fields_set:
        ev.review_notes = payload.review_notes
    ev.reviewed_at = datetime.now(timezone.utc).replace(tzinfo=None)

    db.add(ev)
    db.commit()
    db.refresh(ev)

    return _serialize_anomaly_item(ev)
