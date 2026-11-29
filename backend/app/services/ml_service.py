"""Singleton ML & XAI service reusing repo modules (context_analysis, shap_explainer, explanation_generator)."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd

# Ensure matplotlib has a writable config dir and TensorFlow logs are quiet
os.environ.setdefault("MPLCONFIGDIR", str(Path(tempfile.gettempdir()) / "matplotlib_cache"))
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

from app.config import settings
from app.schemas import PredictObservationRequest
from app.utils import format_timestamp, parse_timestamp, safe_float, sanitize_for_json

# Ensure repo root is importable for context_analysis, shap_explainer, explanation_generator
_PROJECT_DIR_STR = str(settings.PROJECT_DIR.resolve())
if _PROJECT_DIR_STR not in sys.path:
    sys.path.insert(0, _PROJECT_DIR_STR)

from context_analysis import evaluate_contextual_metrics, load_data_splits  # noqa: E402
from explanation_generator import generate_single_explanation  # noqa: E402
from shap_explainer import IsolationForestSHAPExplainer  # noqa: E402


class MLService:
    """Thread-safe singleton managing classical, deep learning, and XAI artifacts."""

    def __init__(self) -> None:
        self._classical_lock = threading.Lock()
        self._lstm_lock = threading.Lock()

        self._classical_loaded: bool = False
        self._lstm_loaded: bool = False

        self.metadata: Dict[str, Any] = {}
        self.train_df: Optional[pd.DataFrame] = None
        self.baseline_table: Optional[pd.Series] = None
        self.global_train_median: float = 0.0
        self.stat_threshold: float = 3.2496

        self.shap_explainer: Optional[IsolationForestSHAPExplainer] = None
        self.power_scaler: Any = None
        self.lstm_pred_model: Any = None
        self.lstm_ae_model: Any = None

    @property
    def outputs_dir(self) -> Path:
        return settings.OUTPUTS_DIR

    def ensure_classical_loaded(self) -> None:
        """Load Isolation Forest + TreeSHAP, power scaler, metadata, and training split."""
        if self._classical_loaded:
            return
        with self._classical_lock:
            if self._classical_loaded:
                return

            outputs = self.outputs_dir
            meta_path = outputs / "model_metadata.json"
            if meta_path.exists():
                with open(meta_path, "r", encoding="utf-8") as f:
                    self.metadata = json.load(f)

            train_fraction = float(self.metadata.get("train_fraction", settings.TRAIN_FRACTION))
            threshold_quantile = float(self.metadata.get("threshold_quantile", 0.99))

            features_csv = outputs / "household_15min_features.csv"
            train_df, _ = load_data_splits(features_csv, train_fraction=train_fraction)
            self.train_df = train_df

            # Exact Statistical Baseline table & threshold matching household_energy_anomaly_detection.py
            self.baseline_table = train_df.groupby(["hour", "is_weekend"])[
                "Global_active_power"
            ].median()
            self.global_train_median = float(train_df["Global_active_power"].median())
            keys = pd.MultiIndex.from_frame(train_df[["hour", "is_weekend"]])
            expected_vals = self.baseline_table.reindex(keys).to_numpy(dtype=float)
            expected_vals = np.where(np.isfinite(expected_vals), expected_vals, self.global_train_median)
            train_errors = np.abs(train_df["Global_active_power"].to_numpy(dtype=float) - expected_vals)
            self.stat_threshold = float(np.quantile(train_errors, threshold_quantile))

            # Isolation Forest + TreeSHAP
            self.shap_explainer = IsolationForestSHAPExplainer(
                outputs / "isolation_forest_model.joblib"
            )
            self.power_scaler = joblib.load(outputs / "power_scaler.joblib")
            self._classical_loaded = True

    def ensure_lstm_loaded(self) -> None:
        """Lazily load Keras LSTM Prediction and LSTM Autoencoder models."""
        if self._lstm_loaded:
            return
        with self._lstm_lock:
            if self._lstm_loaded:
                return
            self.ensure_classical_loaded()
            import tensorflow as tf

            outputs = self.outputs_dir
            self.lstm_pred_model = tf.keras.models.load_model(
                outputs / "lstm_prediction_model.keras", compile=False
            )
            self.lstm_ae_model = tf.keras.models.load_model(
                outputs / "lstm_autoencoder_model.keras", compile=False
            )
            self._lstm_loaded = True

    def load_all(self) -> None:
        """Eagerly load all classical, XAI, and Keras models."""
        self.ensure_classical_loaded()
        self.ensure_lstm_loaded()

    def model_status(self) -> Dict[str, bool]:
        """Return individual model/artifact load status."""
        return {
            "statistical_baseline": self.baseline_table is not None,
            "isolation_forest": self.shap_explainer is not None,
            "shap_explainer": self.shap_explainer is not None,
            "power_scaler": self.power_scaler is not None,
            "training_context_pool": self.train_df is not None,
            "lstm_prediction": self.lstm_pred_model is not None,
            "lstm_autoencoder": self.lstm_ae_model is not None,
        }

    def all_models_loaded(self) -> bool:
        return all(self.model_status().values())

    def get_thresholds(self) -> Dict[str, Optional[float]]:
        """Return decision thresholds across all 4 models."""
        self.ensure_classical_loaded()
        assert self.shap_explainer is not None
        return sanitize_for_json(
            {
                "statistical_baseline_kw": self.stat_threshold,
                "isolation_forest_score": float(self.shap_explainer.score_threshold),
                "lstm_prediction_scaled": safe_float(
                    self.metadata.get("prediction_threshold_scaled")
                ),
                "lstm_autoencoder_mse": safe_float(
                    self.metadata.get("autoencoder_threshold")
                ),
            }
        )

    def _expected_statistical_kw(self, hour: int, is_weekend: int) -> float:
        assert self.baseline_table is not None
        val = self.baseline_table.get((hour, is_weekend), np.nan)
        if val is None or pd.isna(val) or not np.isfinite(val):
            return self.global_train_median
        return float(val)

    def compute_full_shap_waterfall(
        self, feature_row: Dict[str, Any]
    ) -> Tuple[List[Dict[str, Any]], float]:
        """
        Compute full 16-feature TreeSHAP anomaly attributions for a single observation.
        Returns (sorted_waterfall_list, expected_path_length).
        """
        self.ensure_classical_loaded()
        assert self.shap_explainer is not None

        df_single = pd.DataFrame([feature_row])
        _, shap_anom, _ = self.shap_explainer.explain_instances(df_single)
        attributions = shap_anom[0]

        items: List[Dict[str, Any]] = []
        for idx, feat_name in enumerate(self.shap_explainer.feature_columns):
            items.append(
                {
                    "feature": feat_name,
                    "feature_value": safe_float(feature_row.get(feat_name)),
                    "attribution": safe_float(attributions[idx], default=0.0),
                }
            )
        items.sort(key=lambda item: abs(item["attribution"] or 0.0), reverse=True)
        return items, float(self.shap_explainer.expected_path_length)

    @lru_cache(maxsize=512)
    def compute_cached_shap_for_timestamp(
        self,
        timestamp_key: str,
        feature_tuple: Tuple[Tuple[str, Optional[float]], ...],
    ) -> Tuple[Tuple[Dict[str, Any], ...], float]:
        """LRU-cached TreeSHAP waterfall lookup keyed by timestamp and feature values."""
        row_dict = {k: v for k, v in feature_tuple}
        waterfall, expected_len = self.compute_full_shap_waterfall(row_dict)
        return tuple(waterfall), expected_len

    def compute_global_shap_ranking_for_df(self, df_instances: pd.DataFrame) -> List[Dict[str, Any]]:
        """Compute global mean |SHAP| ranking across all 16 features for a DataFrame."""
        self.ensure_classical_loaded()
        assert self.shap_explainer is not None
        ranking_df = self.shap_explainer.get_feature_contributions_summary(df_instances)
        return sanitize_for_json(ranking_df.to_dict(orient="records"))

    def predict_live(self, req: PredictObservationRequest) -> Dict[str, Any]:
        """
        Execute live multi-model inference + leak-free Historical Twin evaluation + TreeSHAP
        + deterministic explanation synthesis without mutating the training baseline.
        """
        self.ensure_lstm_loaded()
        assert self.shap_explainer is not None
        assert self.train_df is not None
        assert self.power_scaler is not None
        assert self.lstm_pred_model is not None
        assert self.lstm_ae_model is not None

        dt = parse_timestamp(req.timestamp)
        ts_str = format_timestamp(dt)

        hour = req.hour if req.hour is not None else dt.hour
        day_of_week = req.day_of_week if req.day_of_week is not None else dt.weekday()
        is_weekend = req.is_weekend if req.is_weekend is not None else (1 if day_of_week >= 5 else 0)
        month = req.month if req.month is not None else dt.month

        actual_power = float(req.Global_active_power)
        stat_expected_kw = self._expected_statistical_kw(hour, is_weekend)

        # Build 4-step preceding power window [t-4, t-3, t-2, t-1]
        if req.power_history_4 is not None and len(req.power_history_4) == 4:
            hist4 = [float(v) for v in req.power_history_4]
        else:
            p_m1 = (
                float(req.lag_1)
                if req.lag_1 is not None
                else (
                    max(0.0, actual_power - float(req.consumption_change))
                    if req.consumption_change is not None
                    else stat_expected_kw
                )
            )
            p_m4 = float(req.lag_4) if req.lag_4 is not None else stat_expected_kw
            base_mid = float(req.rolling_mean_4) if req.rolling_mean_4 is not None else (p_m4 + p_m1) / 2.0
            hist4 = [p_m4, base_mid, base_mid, p_m1]

        # Derive lag/rolling features if omitted by caller
        lag_1 = float(req.lag_1) if req.lag_1 is not None else hist4[-1]
        lag_4 = float(req.lag_4) if req.lag_4 is not None else hist4[0]
        window_with_current = np.array([hist4[-3], hist4[-2], hist4[-1], actual_power], dtype=float)
        rolling_mean_4 = (
            float(req.rolling_mean_4)
            if req.rolling_mean_4 is not None
            else float(np.mean(window_with_current))
        )
        rolling_std_4 = (
            float(req.rolling_std_4)
            if req.rolling_std_4 is not None
            else float(np.std(window_with_current, ddof=1))
        )
        consumption_change = (
            float(req.consumption_change)
            if req.consumption_change is not None
            else float(actual_power - lag_1)
        )

        obs_dict: Dict[str, Any] = {
            "timestamp": ts_str,
            "Global_active_power": actual_power,
            "Global_reactive_power": float(req.Global_reactive_power),
            "Voltage": float(req.Voltage),
            "Global_intensity": float(req.Global_intensity),
            "Sub_metering_1": float(req.Sub_metering_1),
            "Sub_metering_2": float(req.Sub_metering_2),
            "Sub_metering_3": float(req.Sub_metering_3),
            "hour": int(hour),
            "day_of_week": int(day_of_week),
            "is_weekend": int(is_weekend),
            "month": int(month),
            "lag_1": lag_1,
            "lag_4": lag_4,
            "rolling_mean_4": rolling_mean_4,
            "rolling_std_4": rolling_std_4,
            "consumption_change": consumption_change,
        }
        obs_df = pd.DataFrame([obs_dict])

        # 1. Statistical Baseline
        stat_abs_dev = abs(actual_power - stat_expected_kw)
        stat_score = stat_abs_dev / max(self.stat_threshold, 1e-8)
        stat_flag = bool(stat_abs_dev > self.stat_threshold)

        # 2. Isolation Forest + TreeSHAP
        scaled_x = self.shap_explainer.preprocess_features(obs_df)
        if_score = float(-self.shap_explainer.model.decision_function(scaled_x)[0])
        if_flag = bool(if_score > float(self.shap_explainer.score_threshold))

        _, shap_anom, _ = self.shap_explainer.explain_instances(obs_df)
        row_shap = shap_anom[0]

        # Full 16-feature waterfall sorted by |attribution| descending
        full_waterfall: List[Dict[str, Any]] = []
        for idx, feat_name in enumerate(self.shap_explainer.feature_columns):
            full_waterfall.append(
                {
                    "feature": feat_name,
                    "feature_value": safe_float(obs_dict.get(feat_name)),
                    "attribution": safe_float(row_shap[idx], default=0.0),
                }
            )
        full_waterfall.sort(key=lambda item: abs(item["attribution"] or 0.0), reverse=True)

        # Top 3 positive/largest contributors matching context_aware_xai.py ordering
        feat_order = np.argsort(-row_shap)
        top_shap_features: List[Dict[str, Any]] = []
        for f_idx in feat_order[:3]:
            feat_name = self.shap_explainer.feature_columns[int(f_idx)]
            top_shap_features.append(
                {
                    "feature": feat_name,
                    "feature_value": safe_float(obs_dict.get(feat_name)),
                    "attribution": safe_float(row_shap[int(f_idx)], default=0.0),
                }
            )

        # 3. LSTM Next-Step Prediction
        hist_df = pd.DataFrame({"Global_active_power": hist4})
        seq_scaled = self.power_scaler.transform(hist_df).reshape(1, 4, 1)
        actual_scaled = float(
            self.power_scaler.transform(pd.DataFrame({"Global_active_power": [actual_power]}))[0, 0]
        )

        pred_scaled = float(self.lstm_pred_model.predict(seq_scaled, verbose=0).reshape(-1)[0])
        lstm_pred_kw = float(self.power_scaler.inverse_transform([[pred_scaled]])[0, 0])
        pred_error_scaled = abs(actual_scaled - pred_scaled)
        pred_threshold = float(self.metadata["prediction_threshold_scaled"])
        lstm_pred_score = pred_error_scaled / max(pred_threshold, 1e-8)
        lstm_pred_flag = bool(pred_error_scaled > pred_threshold)

        # 4. LSTM Autoencoder
        ae_reconstructed = self.lstm_ae_model.predict(seq_scaled, verbose=0)
        ae_recon_error = float(np.mean(np.square(seq_scaled - ae_reconstructed)))
        ae_threshold = float(self.metadata["autoencoder_threshold"])
        lstm_ae_score = ae_recon_error / max(ae_threshold, 1e-12)
        lstm_ae_flag = bool(ae_recon_error > ae_threshold)

        model_flags = {
            "Statistical_Baseline": stat_flag,
            "Isolation_Forest": if_flag,
            "LSTM_Prediction": lstm_pred_flag,
            "LSTM_Autoencoder": lstm_ae_flag,
        }
        model_scores = {
            "Statistical_Baseline_Score": stat_score,
            "Isolation_Forest_Score": if_score,
            "LSTM_Prediction_Score": lstm_pred_score,
            "LSTM_Autoencoder_Score": lstm_ae_score,
        }

        # 5. Leak-free Historical Twin evaluation strictly on training partition
        obs_series = pd.Series(obs_dict)
        context_metrics = evaluate_contextual_metrics(
            self.train_df,
            obs_series,
            hour_window=1,
            match_season=True,
        )

        # 6. Synthesize human-readable explanation
        expl = generate_single_explanation(
            timestamp=ts_str,
            actual_power=actual_power,
            context_metrics=context_metrics,
            model_flags=model_flags,
            model_scores=model_scores,
            top_shap_features=top_shap_features,
        )

        # Include context_cohort_size & context_std_kw in returned context_evaluation
        context_eval = dict(expl["context_evaluation"])
        context_eval["context_cohort_size"] = context_metrics.get("context_cohort_size", 0)
        context_eval["context_std_kw"] = context_metrics.get("context_std_kw")

        result = {
            "timestamp": ts_str,
            "actual_power_kw": expl["actual_power_kw"],
            "consensus_level": expl["consensus_level"],
            "num_models_flagged": expl["num_models_flagged"],
            "model_flags": expl["model_flags"],
            "model_scores": expl["model_scores"],
            "model_diagnostics": {
                "statistical_expected_kw": stat_expected_kw,
                "statistical_threshold_kw": self.stat_threshold,
                "isolation_forest_threshold": float(self.shap_explainer.score_threshold),
                "lstm_predicted_kw": lstm_pred_kw,
                "lstm_prediction_error_scaled": pred_error_scaled,
                "lstm_prediction_threshold_scaled": pred_threshold,
                "lstm_ae_reconstruction_error": ae_recon_error,
                "lstm_ae_threshold": ae_threshold,
                "power_history_4_used": hist4,
                "shap_expected_path_length": float(self.shap_explainer.expected_path_length),
            },
            "context_evaluation": context_eval,
            "submetering_supporting_clues": expl["submetering_supporting_clues"],
            "top_shap_features": expl["top_shap_features"],
            "full_shap_waterfall": full_waterfall,
            "human_readable_diagnostic": expl["human_readable_diagnostic"],
        }
        return sanitize_for_json(result)


ml_service = MLService()
