import type {
  AnomalyEventListItem,
  AnomalyForensicDetailResponse,
  DataSourceMode,
  HealthResponse,
  ModelFilterType,
  ModelMetricsResponse,
  OverviewResponse,
  PaginatedAnomaliesResponse,
  PredictObservationRequest,
  PredictObservationResponse,
  ReviewStatusType,
  ReviewUpdateRequest,
  SortByType,
  SortOrderType,
  TelemetryResponse,
} from '../types/api';

interface FallbackBundle {
  anomalies: AnomalyEventListItem[];
  telemetry_6h: Array<{
    timestamp: string;
    actual_kw: number;
    lstm_predicted_kw: number;
    stat_expected_kw: number;
    models_flagged_count: number;
  }>;
  telemetry_showcase: Array<{
    timestamp: string;
    actual_kw: number;
    lstm_predicted_kw: number;
    stat_expected_kw: number;
    models_flagged_count: number;
  }>;
  metadata: Record<string, unknown>;
}

const REVIEW_STORAGE_KEY = 'gridpulse_offline_reviews_v1';

const GLOBAL_SHAP_RANKING = [
  { feature: 'Sub_metering_2', mean_abs_shap_attribution: 0.7644 },
  { feature: 'rolling_std_4', mean_abs_shap_attribution: 0.6584 },
  { feature: 'Global_intensity', mean_abs_shap_attribution: 0.56 },
  { feature: 'Sub_metering_1', mean_abs_shap_attribution: 0.5239 },
  { feature: 'Global_active_power', mean_abs_shap_attribution: 0.4961 },
  { feature: 'consumption_change', mean_abs_shap_attribution: 0.4252 },
  { feature: 'lag_1', mean_abs_shap_attribution: 0.3401 },
  { feature: 'rolling_mean_4', mean_abs_shap_attribution: 0.3135 },
  { feature: 'lag_4', mean_abs_shap_attribution: 0.2638 },
  { feature: 'is_weekend', mean_abs_shap_attribution: 0.2219 },
  { feature: 'Global_reactive_power', mean_abs_shap_attribution: 0.1951 },
  { feature: 'Sub_metering_3', mean_abs_shap_attribution: 0.1405 },
  { feature: 'Voltage', mean_abs_shap_attribution: 0.1115 },
  { feature: 'day_of_week', mean_abs_shap_attribution: 0.1089 },
  { feature: 'hour', mean_abs_shap_attribution: 0.0729 },
  { feature: 'month', mean_abs_shap_attribution: 0.0676 },
];

let fallbackCache: FallbackBundle | null = null;
let currentMode: DataSourceMode = 'live';
const modeListeners = new Set<(mode: DataSourceMode) => void>();

export function subscribeDataMode(cb: (mode: DataSourceMode) => void): () => void {
  modeListeners.add(cb);
  cb(currentMode);
  return () => modeListeners.delete(cb);
}

function setDataMode(mode: DataSourceMode) {
  if (currentMode !== mode) {
    currentMode = mode;
    modeListeners.forEach((fn) => fn(mode));
  }
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 4000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`HTTP ${res.status}: ${detail}`);
    }
    const data = (await res.json()) as T;
    setDataMode('live');
    return data;
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadFallback(): Promise<FallbackBundle> {
  if (fallbackCache) return fallbackCache;
  const res = await fetch('/fallback-data.json');
  if (!res.ok) throw new Error('Unable to load local fallback-data.json');
  const bundle = (await res.json()) as FallbackBundle;
  // Overlay any locally persisted reviews
  const saved = getOfflineReviews();
  bundle.anomalies = bundle.anomalies.map((a) => {
    const ov = saved[a.timestamp];
    return ov ? { ...a, ...ov } : a;
  });
  fallbackCache = bundle;
  return bundle;
}

function getOfflineReviews(): Record<
  string,
  { review_status: ReviewStatusType; review_notes: string | null; reviewed_at: string }
> {
  try {
    const raw = localStorage.getItem(REVIEW_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveOfflineReview(
  timestamp: string,
  review_status: ReviewStatusType,
  review_notes: string | null
) {
  const existing = getOfflineReviews();
  const entry = {
    review_status,
    review_notes,
    reviewed_at: new Date().toISOString(),
  };
  existing[timestamp] = entry;
  try {
    localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore storage quota errors
  }
  if (fallbackCache) {
    fallbackCache.anomalies = fallbackCache.anomalies.map((a) =>
      a.timestamp === timestamp ? { ...a, ...entry } : a
    );
  }
  return entry;
}

export async function getHealth(): Promise<HealthResponse> {
  try {
    return await fetchJson<HealthResponse>('/api/health', undefined, 2000);
  } catch {
    setDataMode('snapshot');
    return {
      status: 'offline_snapshot',
      database_connected: false,
      database_dialect: 'local outputs/ snapshot',
      models_loaded: false,
      model_details: {
        statistical_baseline: false,
        isolation_forest: false,
        lstm_prediction: false,
        lstm_autoencoder: false,
      },
      row_counts: {
        meter_readings: 136684,
        model_predictions: 27337,
        anomaly_events: 333,
      },
    };
  }
}

export async function getOverview(): Promise<OverviewResponse> {
  try {
    return await fetchJson<OverviewResponse>('/api/overview');
  } catch {
    setDataMode('snapshot');
    const fb = await loadFallback();
    const consensus: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0 };
    const reviews: Record<string, number> = {
      unreviewed: 0,
      confirmed_normal: 0,
      flagged_fault: 0,
    };
    const modelFlags: Record<string, number> = {
      Statistical_Baseline: 0,
      Isolation_Forest: 0,
      LSTM_Prediction: 0,
      LSTM_Autoencoder: 0,
    };

    for (const a of fb.anomalies) {
      const k = String(a.num_models_flagged);
      consensus[k] = (consensus[k] ?? 0) + 1;
      reviews[a.review_status] = (reviews[a.review_status] ?? 0) + 1;
      for (const m of Object.keys(modelFlags)) {
        if (a.model_flags[m]) modelFlags[m] += 1;
      }
    }

    const showcase = fb.anomalies
      .filter((a) => a.num_models_flagged === 4)
      .map((a) => ({
        timestamp: a.timestamp,
        actual_power_kw: a.actual_power_kw,
        consensus_level: a.consensus_level,
        num_models_flagged: a.num_models_flagged,
        context_expected_median_kw: a.context_expected_median_kw,
        context_z_score: a.context_z_score,
        review_status: a.review_status,
        top_shap_features: a.top_shap_features,
        human_readable_diagnostic: a.human_readable_diagnostic,
      }));

    return {
      total_intervals: 136684,
      train_intervals: 109347,
      test_intervals: 27337,
      candidate_anomaly_count: fb.anomalies.length,
      candidate_rate_percent: Number(((fb.anomalies.length / 27337) * 100).toFixed(3)),
      consensus_breakdown: consensus,
      review_status_breakdown: reviews,
      model_flag_counts: modelFlags,
      showcase_four_model_events: showcase,
    };
  }
}

export async function getTelemetry(params: {
  start?: string;
  end?: string;
  partition?: string;
  bucket_minutes?: number;
}): Promise<TelemetryResponse> {
  const qs = new URLSearchParams();
  if (params.start) qs.set('start', params.start);
  if (params.end) qs.set('end', params.end);
  if (params.partition) qs.set('partition', params.partition);
  if (params.bucket_minutes) qs.set('bucket_minutes', String(params.bucket_minutes));

  try {
    return await fetchJson<TelemetryResponse>(`/api/telemetry?${qs.toString()}`, undefined, 8000);
  } catch {
    setDataMode('snapshot');
    const fb = await loadFallback();
    const useShowcase =
      params.bucket_minutes === 15 ||
      (params.start && params.start >= '2010-04-09' && params.end && params.end <= '2010-04-15');
    const source = useShowcase ? fb.telemetry_showcase : fb.telemetry_6h;
    const filtered = source.filter((p) => {
      if (params.start && p.timestamp < params.start) return false;
      if (params.end && p.timestamp > params.end) return false;
      return true;
    });
    return {
      partition: params.partition ?? 'test',
      bucket_minutes: useShowcase ? 15 : 360,
      count: filtered.length,
      points: filtered.map((p) => ({
        ...p,
        partition: 'test',
      })),
    };
  }
}

export async function getAnomalies(params: {
  page?: number;
  page_size?: number;
  min_consensus?: number;
  model?: ModelFilterType | '';
  review_status?: ReviewStatusType | '';
  start?: string;
  end?: string;
  sort_by?: SortByType;
  order?: SortOrderType;
}): Promise<PaginatedAnomaliesResponse> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.page_size) qs.set('page_size', String(params.page_size));
  if (params.min_consensus) qs.set('min_consensus', String(params.min_consensus));
  if (params.model) qs.set('model', params.model);
  if (params.review_status) qs.set('review_status', params.review_status);
  if (params.start) qs.set('start', params.start);
  if (params.end) qs.set('end', params.end);
  if (params.sort_by) qs.set('sort_by', params.sort_by);
  if (params.order) qs.set('order', params.order);

  try {
    return await fetchJson<PaginatedAnomaliesResponse>(`/api/anomalies?${qs.toString()}`);
  } catch {
    setDataMode('snapshot');
    const fb = await loadFallback();
    let list = [...fb.anomalies];

    if (params.min_consensus) {
      list = list.filter((a) => a.num_models_flagged >= params.min_consensus!);
    }
    if (params.model) {
      list = list.filter((a) => Boolean(a.model_flags[params.model!]));
    }
    if (params.review_status) {
      list = list.filter((a) => a.review_status === params.review_status);
    }
    if (params.start) {
      list = list.filter((a) => a.timestamp >= params.start!);
    }
    if (params.end) {
      list = list.filter((a) => a.timestamp <= params.end!);
    }

    const sortBy = params.sort_by ?? 'timestamp';
    const mult = (params.order ?? 'desc') === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortBy === 'timestamp') return a.timestamp.localeCompare(b.timestamp) * mult;
      const av = Number(a[sortBy] ?? 0);
      const bv = Number(b[sortBy] ?? 0);
      return (av - bv) * mult;
    });

    const page = params.page ?? 1;
    const pageSize = params.page_size ?? 20;
    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const startIdx = (page - 1) * pageSize;

    return {
      total,
      page,
      page_size: pageSize,
      total_pages: totalPages,
      items: list.slice(startIdx, startIdx + pageSize),
    };
  }
}

export async function getAnomalyDetail(timestamp: string): Promise<AnomalyForensicDetailResponse> {
  try {
    return await fetchJson<AnomalyForensicDetailResponse>(
      `/api/anomalies/${encodeURIComponent(timestamp)}`,
      undefined,
      8000
    );
  } catch {
    setDataMode('snapshot');
    const fb = await loadFallback();
    const item = fb.anomalies.find((a) => a.timestamp === timestamp);
    if (!item) throw new Error(`Anomaly not found for ${timestamp}`);

    // Surrounding window from showcase if available, else local synthetic neighborhood around item
    const matchingShowcase = fb.telemetry_showcase.filter((p) => {
      const diff = Math.abs(new Date(p.timestamp.replace(' ', 'T')).getTime() - new Date(timestamp.replace(' ', 'T')).getTime());
      return diff <= 6 * 3600 * 1000;
    });

    const surrounding = matchingShowcase.map((p) => ({
      timestamp: p.timestamp,
      actual_power_kw: p.actual_kw,
      stat_expected_kw: p.stat_expected_kw,
      lstm_pred_kw: p.lstm_predicted_kw,
      models_flagged_count: p.models_flagged_count,
      is_target: p.timestamp === timestamp,
    }));

    return {
      id: item.id,
      timestamp: item.timestamp,
      actual_power_kw: item.actual_power_kw,
      consensus_level: item.consensus_level,
      num_models_flagged: item.num_models_flagged,
      model_flags: item.model_flags,
      model_scores: item.model_scores,
      model_details: { mode: 'snapshot' },
      context_evaluation: {
        historical_expected_median_kw: item.context_expected_median_kw,
        historical_expected_mean_kw: item.context_expected_mean_kw,
        absolute_deviation_kw: item.context_abs_deviation_kw,
        contextual_percentile: item.context_percentile,
        contextual_z_score: item.context_z_score,
        context_cohort_size: item.context_cohort_size,
      },
      submetering_breakdown: {
        sub1_kitchen_wh: item.sub1_wh,
        sub2_laundry_wh: item.sub2_wh,
        sub3_hvac_water_wh: item.sub3_wh,
      },
      submetering_supporting_clues: item.submetering_clues,
      top_shap_features: item.top_shap_features,
      full_shap_waterfall: item.top_shap_features,
      shap_expected_path_length: 11.9495,
      surrounding_window_6h: surrounding,
      human_readable_diagnostic: item.human_readable_diagnostic,
      review_status: item.review_status,
      review_notes: item.review_notes,
      reviewed_at: item.reviewed_at,
    };
  }
}

export async function updateAnomalyReview(
  timestamp: string,
  payload: ReviewUpdateRequest
): Promise<{ review_status: ReviewStatusType; review_notes: string | null; reviewed_at: string | null }> {
  try {
    return await fetchJson(`/api/anomalies/${encodeURIComponent(timestamp)}/review`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  } catch {
    setDataMode('snapshot');
    return saveOfflineReview(timestamp, payload.review_status, payload.review_notes ?? null);
  }
}

export async function getModelMetrics(): Promise<ModelMetricsResponse> {
  try {
    return await fetchJson<ModelMetricsResponse>('/api/models/metrics');
  } catch {
    setDataMode('snapshot');
    const fb = await loadFallback();
    return {
      metadata: fb.metadata,
      evaluation_metrics: [
        {
          model: 'LSTM prediction',
          metric_scope: 'Next-step prediction on test set',
          MAE_kW: 0.299672,
          RMSE_kW: 0.47367,
        },
        {
          model: 'LSTM autoencoder',
          metric_scope: 'Reconstruction of ending reading in each test window',
          MAE_kW: 0.002561,
          RMSE_kW: 0.004308,
        },
      ],
      classical_comparison: [
        { method: 'Statistical baseline', test_rows: 27337, flagged_rows: 82, flagged_percent: 0.3 },
        { method: 'Isolation Forest', test_rows: 27337, flagged_rows: 93, flagged_percent: 0.34 },
      ],
      deep_learning_comparison: [
        { model: 'LSTM prediction', test_rows: 27337, flagged_rows: 155, flagged_percent: 0.567 },
        { model: 'LSTM autoencoder', test_rows: 27337, flagged_rows: 139, flagged_percent: 0.508 },
      ],
      global_shap_ranking: GLOBAL_SHAP_RANKING,
      thresholds: {
        statistical_baseline_kw: 3.2496,
        isolation_forest_score: 0.0,
        lstm_prediction_scaled: Number(fb.metadata.prediction_threshold_scaled ?? 0.241285),
        lstm_autoencoder_mse: Number(fb.metadata.autoencoder_threshold ?? 9.7448e-6),
      },
    };
  }
}

export async function runLivePrediction(
  payload: PredictObservationRequest
): Promise<PredictObservationResponse> {
  return await fetchJson<PredictObservationResponse>(
    '/api/predict',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    15000
  );
}
