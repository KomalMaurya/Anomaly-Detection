export type ReviewStatusType = 'unreviewed' | 'confirmed_normal' | 'flagged_fault';

export type ModelFilterType =
  | 'Statistical_Baseline'
  | 'Isolation_Forest'
  | 'LSTM_Prediction'
  | 'LSTM_Autoencoder';

export type SortByType =
  | 'timestamp'
  | 'actual_power_kw'
  | 'context_z_score'
  | 'num_models_flagged';

export type SortOrderType = 'asc' | 'desc';

export interface HealthResponse {
  status: string;
  database_connected: boolean;
  database_dialect: string;
  models_loaded: boolean;
  model_details: Record<string, boolean>;
  row_counts: Record<string, number>;
}

export interface ShapFeatureItem {
  feature: string;
  feature_value: number | null;
  attribution: number | null;
}

export interface ShowcaseEventSummary {
  timestamp: string;
  actual_power_kw: number;
  consensus_level: string;
  num_models_flagged: number;
  context_expected_median_kw: number | null;
  context_z_score: number | null;
  review_status: ReviewStatusType | string;
  top_shap_features: ShapFeatureItem[];
  human_readable_diagnostic: string;
}

export interface OverviewResponse {
  total_intervals: number;
  train_intervals: number;
  test_intervals: number;
  candidate_anomaly_count: number;
  candidate_rate_percent: number;
  consensus_breakdown: Record<string, number>;
  review_status_breakdown: Record<string, number>;
  model_flag_counts: Record<string, number>;
  showcase_four_model_events: ShowcaseEventSummary[];
}

export interface TelemetryPoint {
  timestamp: string;
  partition: string;
  actual_kw: number | null;
  lstm_predicted_kw: number | null;
  stat_expected_kw: number | null;
  sub_metering_1?: number | null;
  sub_metering_2?: number | null;
  sub_metering_3?: number | null;
  models_flagged_count: number | null;
}

export interface TelemetryResponse {
  partition: string;
  bucket_minutes: number;
  count: number;
  points: TelemetryPoint[];
}

export interface AnomalyEventListItem {
  id: number;
  timestamp: string;
  actual_power_kw: number;
  consensus_level: string;
  num_models_flagged: number;
  context_cohort_size: number;
  context_expected_median_kw: number | null;
  context_expected_mean_kw: number | null;
  context_abs_deviation_kw: number | null;
  context_percentile: number | null;
  context_z_score: number | null;
  sub1_wh: number;
  sub2_wh: number;
  sub3_wh: number;
  model_flags: Record<string, boolean>;
  model_scores: Record<string, number | null>;
  submetering_clues: string[];
  top_shap_features: ShapFeatureItem[];
  human_readable_diagnostic: string;
  review_status: ReviewStatusType;
  review_notes: string | null;
  reviewed_at: string | null;
}

export interface PaginatedAnomaliesResponse {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: AnomalyEventListItem[];
}

export interface ContextWindowPoint {
  timestamp: string;
  actual_power_kw: number | null;
  stat_expected_kw: number | null;
  lstm_pred_kw: number | null;
  models_flagged_count: number | null;
  is_target: boolean;
}

export interface AnomalyForensicDetailResponse {
  id: number;
  timestamp: string;
  actual_power_kw: number;
  consensus_level: string;
  num_models_flagged: number;
  model_flags: Record<string, boolean>;
  model_scores: Record<string, number | null>;
  model_details: Record<string, unknown>;
  context_evaluation: {
    historical_expected_median_kw?: number | null;
    historical_expected_mean_kw?: number | null;
    absolute_deviation_kw?: number | null;
    contextual_percentile?: number | null;
    contextual_z_score?: number | null;
    context_cohort_size?: number | null;
    [key: string]: unknown;
  };
  submetering_breakdown: Record<string, number>;
  submetering_supporting_clues: string[];
  top_shap_features: ShapFeatureItem[];
  full_shap_waterfall: ShapFeatureItem[];
  shap_expected_path_length: number | null;
  surrounding_window_6h: ContextWindowPoint[];
  human_readable_diagnostic: string;
  review_status: ReviewStatusType;
  review_notes: string | null;
  reviewed_at: string | null;
}

export interface ReviewUpdateRequest {
  review_status: ReviewStatusType;
  review_notes?: string | null;
}

export interface ModelMetricsResponse {
  metadata: Record<string, unknown>;
  evaluation_metrics: Array<{
    model: string;
    metric_scope: string;
    MAE_kW: number;
    RMSE_kW: number;
  }>;
  classical_comparison: Array<{
    method: string;
    test_rows: number;
    flagged_rows: number;
    flagged_percent: number;
  }>;
  deep_learning_comparison: Array<{
    model: string;
    test_rows: number;
    flagged_rows: number;
    flagged_percent: number;
  }>;
  global_shap_ranking: Array<{
    feature: string;
    mean_abs_shap_attribution: number;
  }>;
  thresholds: Record<string, number | null>;
}

export interface PredictObservationRequest {
  timestamp: string;
  Global_active_power: number;
  Global_reactive_power: number;
  Voltage: number;
  Global_intensity: number;
  Sub_metering_1: number;
  Sub_metering_2: number;
  Sub_metering_3: number;
  hour?: number;
  day_of_week?: number;
  is_weekend?: number;
  month?: number;
  lag_1?: number;
  lag_4?: number;
  rolling_mean_4?: number;
  rolling_std_4?: number;
  consumption_change?: number;
  power_history_4?: number[];
}

export interface PredictObservationResponse {
  timestamp: string;
  actual_power_kw: number;
  consensus_level: string;
  num_models_flagged: number;
  model_flags: Record<string, boolean>;
  model_scores: Record<string, number | null>;
  model_diagnostics: Record<string, unknown>;
  context_evaluation: Record<string, unknown>;
  submetering_supporting_clues: string[];
  top_shap_features: ShapFeatureItem[];
  full_shap_waterfall: ShapFeatureItem[];
  human_readable_diagnostic: string;
}

export type DataSourceMode = 'live' | 'snapshot';
