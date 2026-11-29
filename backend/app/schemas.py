"""Pydantic v2 request and response schemas for the API."""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


ReviewStatusType = Literal["unreviewed", "confirmed_normal", "flagged_fault"]
ModelFilterType = Literal[
    "Statistical_Baseline",
    "Isolation_Forest",
    "LSTM_Prediction",
    "LSTM_Autoencoder",
]
SortByType = Literal[
    "timestamp",
    "actual_power_kw",
    "context_z_score",
    "num_models_flagged",
]
SortOrderType = Literal["asc", "desc"]


class HealthResponse(BaseModel):
    status: str
    database_connected: bool
    database_dialect: str
    models_loaded: bool
    model_details: Dict[str, bool]
    row_counts: Dict[str, int]


class ShowcaseEventSummary(BaseModel):
    timestamp: str
    actual_power_kw: float
    consensus_level: str
    num_models_flagged: int
    context_expected_median_kw: Optional[float] = None
    context_z_score: Optional[float] = None
    review_status: str
    top_shap_features: List[Dict[str, Any]]
    human_readable_diagnostic: str


class OverviewResponse(BaseModel):
    total_intervals: int
    train_intervals: int
    test_intervals: int
    candidate_anomaly_count: int
    candidate_rate_percent: float
    consensus_breakdown: Dict[str, int]
    review_status_breakdown: Dict[str, int]
    model_flag_counts: Dict[str, int]
    showcase_four_model_events: List[ShowcaseEventSummary]


class TelemetryPoint(BaseModel):
    timestamp: str
    partition: str
    actual_kw: Optional[float] = None
    lstm_predicted_kw: Optional[float] = None
    stat_expected_kw: Optional[float] = None
    sub_metering_1: Optional[float] = None
    sub_metering_2: Optional[float] = None
    sub_metering_3: Optional[float] = None
    models_flagged_count: Optional[int] = None


class TelemetryResponse(BaseModel):
    partition: str
    bucket_minutes: int
    count: int
    points: List[TelemetryPoint]


class ShapFeatureItem(BaseModel):
    feature: str
    feature_value: Optional[float] = None
    attribution: Optional[float] = None


class AnomalyEventListItem(BaseModel):
    id: int
    timestamp: str
    actual_power_kw: float
    consensus_level: str
    num_models_flagged: int
    context_cohort_size: int
    context_expected_median_kw: Optional[float] = None
    context_expected_mean_kw: Optional[float] = None
    context_abs_deviation_kw: Optional[float] = None
    context_percentile: Optional[float] = None
    context_z_score: Optional[float] = None
    sub1_wh: float
    sub2_wh: float
    sub3_wh: float
    model_flags: Dict[str, bool]
    model_scores: Dict[str, Optional[float]]
    submetering_clues: List[str]
    top_shap_features: List[ShapFeatureItem]
    human_readable_diagnostic: str
    review_status: str
    review_notes: Optional[str] = None
    reviewed_at: Optional[str] = None


class PaginatedAnomaliesResponse(BaseModel):
    total: int
    page: int
    page_size: int
    total_pages: int
    items: List[AnomalyEventListItem]


class ContextWindowPoint(BaseModel):
    timestamp: str
    actual_power_kw: Optional[float] = None
    stat_expected_kw: Optional[float] = None
    lstm_pred_kw: Optional[float] = None
    models_flagged_count: Optional[int] = None
    is_target: bool = False


class AnomalyForensicDetailResponse(BaseModel):
    id: int
    timestamp: str
    actual_power_kw: float
    consensus_level: str
    num_models_flagged: int
    model_flags: Dict[str, bool]
    model_scores: Dict[str, Optional[float]]
    model_details: Dict[str, Any]
    context_evaluation: Dict[str, Any]
    submetering_breakdown: Dict[str, float]
    submetering_supporting_clues: List[str]
    top_shap_features: List[ShapFeatureItem]
    full_shap_waterfall: List[ShapFeatureItem]
    shap_expected_path_length: Optional[float] = None
    surrounding_window_6h: List[ContextWindowPoint]
    human_readable_diagnostic: str
    review_status: str
    review_notes: Optional[str] = None
    reviewed_at: Optional[str] = None


class ReviewUpdateRequest(BaseModel):
    review_status: ReviewStatusType
    review_notes: Optional[str] = Field(default=None, max_length=2000)


class ModelMetricsResponse(BaseModel):
    metadata: Dict[str, Any]
    evaluation_metrics: List[Dict[str, Any]]
    classical_comparison: List[Dict[str, Any]]
    deep_learning_comparison: List[Dict[str, Any]]
    global_shap_ranking: List[Dict[str, Any]]
    thresholds: Dict[str, Optional[float]]


class PredictObservationRequest(BaseModel):
    """15-minute observation for live What-If inference across all 4 models + XAI."""

    model_config = ConfigDict(populate_by_name=True)

    timestamp: str = Field(
        default="2010-04-11 20:45:00",
        description="Timestamp of the 15-minute observation (YYYY-MM-DD HH:MM:SS)",
    )
    Global_active_power: float = Field(..., ge=0.0, description="Total active power (kW)")
    Global_reactive_power: float = Field(default=0.1, ge=0.0)
    Voltage: float = Field(default=240.0, ge=0.0)
    Global_intensity: float = Field(default=4.0, ge=0.0)
    Sub_metering_1: float = Field(default=0.0, ge=0.0, description="Kitchen sub-circuit (Wh)")
    Sub_metering_2: float = Field(default=0.0, ge=0.0, description="Laundry sub-circuit (Wh)")
    Sub_metering_3: float = Field(default=0.0, ge=0.0, description="Water heater / AC (Wh)")

    hour: Optional[int] = Field(default=None, ge=0, le=23)
    day_of_week: Optional[int] = Field(default=None, ge=0, le=6)
    is_weekend: Optional[int] = Field(default=None, ge=0, le=1)
    month: Optional[int] = Field(default=None, ge=1, le=12)

    lag_1: Optional[float] = Field(default=None, ge=0.0)
    lag_4: Optional[float] = Field(default=None, ge=0.0)
    rolling_mean_4: Optional[float] = Field(default=None, ge=0.0)
    rolling_std_4: Optional[float] = Field(default=None, ge=0.0)
    consumption_change: Optional[float] = Field(default=None)

    power_history_4: Optional[List[float]] = Field(
        default=None,
        min_length=4,
        max_length=4,
        description="Optional 4-step preceding active power window (kW) for LSTM Predictor/Autoencoder",
    )


class PredictObservationResponse(BaseModel):
    timestamp: str
    actual_power_kw: float
    consensus_level: str
    num_models_flagged: int
    model_flags: Dict[str, bool]
    model_scores: Dict[str, Optional[float]]
    model_diagnostics: Dict[str, Any]
    context_evaluation: Dict[str, Any]
    submetering_supporting_clues: List[str]
    top_shap_features: List[ShapFeatureItem]
    full_shap_waterfall: List[ShapFeatureItem]
    human_readable_diagnostic: str
