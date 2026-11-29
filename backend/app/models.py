"""SQLAlchemy 2.0 ORM definitions for telemetry, predictions, anomalies, and model runs."""

from datetime import datetime
from typing import Any, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


JSONType = JSON().with_variant(JSONB, "postgresql")


class MeterReading(Base):
    """15-minute smart meter telemetry and engineered temporal/lag features."""

    __tablename__ = "meter_readings"

    timestamp: Mapped[datetime] = mapped_column(DateTime, primary_key=True, index=True)
    partition: Mapped[str] = mapped_column(String(16), index=True, nullable=False)

    global_active_power: Mapped[float] = mapped_column(Float, nullable=False)
    global_reactive_power: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    voltage: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    global_intensity: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sub_metering_1: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sub_metering_2: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sub_metering_3: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    hour: Mapped[int] = mapped_column(Integer, nullable=False)
    day_of_week: Mapped[int] = mapped_column(Integer, nullable=False)
    is_weekend: Mapped[int] = mapped_column(Integer, nullable=False)
    month: Mapped[int] = mapped_column(Integer, nullable=False)
    day: Mapped[int] = mapped_column(Integer, nullable=False)

    lag_1: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lag_4: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lag_96: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rolling_mean_4: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rolling_std_4: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    consumption_change: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    __table_args__ = (
        Index(
            "ix_meter_readings_twin_context",
            "partition",
            "hour",
            "is_weekend",
            "month",
        ),
    )


class ModelPrediction(Base):
    """Per-interval scores, predictions, and flags from all 4 detection models."""

    __tablename__ = "model_predictions"

    timestamp: Mapped[datetime] = mapped_column(
        DateTime,
        ForeignKey("meter_readings.timestamp", ondelete="CASCADE"),
        primary_key=True,
    )

    stat_expected_kw: Mapped[float] = mapped_column(Float, nullable=False)
    stat_score: Mapped[float] = mapped_column(Float, nullable=False)
    stat_is_anomaly: Mapped[bool] = mapped_column(Boolean, nullable=False)

    if_score: Mapped[float] = mapped_column(Float, nullable=False)
    if_is_anomaly: Mapped[bool] = mapped_column(Boolean, nullable=False)

    lstm_pred_kw: Mapped[float] = mapped_column(Float, nullable=False)
    lstm_pred_score: Mapped[float] = mapped_column(Float, nullable=False)
    lstm_pred_is_anomaly: Mapped[bool] = mapped_column(Boolean, nullable=False)

    lstm_ae_recon_error: Mapped[float] = mapped_column(Float, nullable=False)
    lstm_ae_score: Mapped[float] = mapped_column(Float, nullable=False)
    lstm_ae_is_anomaly: Mapped[bool] = mapped_column(Boolean, nullable=False)

    models_flagged_count: Mapped[int] = mapped_column(Integer, index=True, nullable=False)


class AnomalyEvent(Base):
    """333 Context-Aware XAI candidate anomaly records plus operator triage status."""

    __tablename__ = "anomaly_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime, unique=True, index=True, nullable=False
    )

    actual_power_kw: Mapped[float] = mapped_column(Float, nullable=False)
    consensus_level: Mapped[str] = mapped_column(String(128), nullable=False)
    num_models_flagged: Mapped[int] = mapped_column(Integer, index=True, nullable=False)

    context_cohort_size: Mapped[int] = mapped_column(Integer, nullable=False)
    context_expected_median_kw: Mapped[float] = mapped_column(Float, nullable=False)
    context_expected_mean_kw: Mapped[float] = mapped_column(Float, nullable=False)
    context_abs_deviation_kw: Mapped[float] = mapped_column(Float, nullable=False)
    context_percentile: Mapped[float] = mapped_column(Float, nullable=False)
    context_z_score: Mapped[float] = mapped_column(Float, nullable=False)

    sub1_wh: Mapped[float] = mapped_column(Float, nullable=False)
    sub2_wh: Mapped[float] = mapped_column(Float, nullable=False)
    sub3_wh: Mapped[float] = mapped_column(Float, nullable=False)

    model_flags: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    model_scores: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    submetering_clues: Mapped[list[Any]] = mapped_column(JSONType, nullable=False)
    top_shap_features: Mapped[list[Any]] = mapped_column(JSONType, nullable=False)
    human_readable_diagnostic: Mapped[str] = mapped_column(Text, nullable=False)

    review_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="unreviewed",
        server_default="unreviewed",
        index=True,
    )
    review_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class ModelRun(Base):
    """Frozen benchmark metadata, regression metrics, comparisons, and global SHAP."""

    __tablename__ = "model_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    evaluation_metrics_json: Mapped[list[Any]] = mapped_column(JSONType, nullable=False)
    model_comparison_json: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    global_shap_ranking_json: Mapped[list[Any]] = mapped_column(JSONType, nullable=False)
