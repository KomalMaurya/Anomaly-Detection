"""Idempotent database seeder for telemetry, model predictions, XAI anomalies, and model runs.

Usage:
    python backend/seed.py
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

# Ensure backend/ and repo root are importable regardless of cwd
BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
for p in (str(BACKEND_DIR), str(PROJECT_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

os.environ.setdefault("MPLCONFIGDIR", str(Path(tempfile.gettempdir()) / "matplotlib_cache"))

from app.config import settings  # noqa: E402
from app.db import Base, SessionLocal, engine, is_postgres  # noqa: E402
from app.models import AnomalyEvent, MeterReading, ModelPrediction, ModelRun  # noqa: E402
from app.utils import safe_float, sanitize_for_json  # noqa: E402
from shap_explainer import IsolationForestSHAPExplainer  # noqa: E402


CHUNK_SIZE = 5000


def _dialect_insert(table):
    if is_postgres(engine):
        return pg_insert(table)
    return sqlite_insert(table)


def _setup_timescaledb_if_postgres() -> None:
    """Enable TimescaleDB and convert meter_readings to a hypertable when running on Postgres."""
    if not is_postgres(engine):
        return

    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS timescaledb;"))
        is_hyper = conn.execute(
            text(
                "SELECT EXISTS ("
                "  SELECT 1 FROM timescaledb_information.hypertables "
                "  WHERE hypertable_name = 'meter_readings'"
                ");"
            )
        ).scalar()
        if not is_hyper:
            # TimescaleDB prohibits incoming foreign keys referencing a hypertable.
            conn.execute(
                text(
                    "ALTER TABLE model_predictions "
                    "DROP CONSTRAINT IF EXISTS model_predictions_timestamp_fkey;"
                )
            )
            conn.execute(
                text(
                    "SELECT create_hypertable("
                    "  'meter_readings', 'timestamp', "
                    "  if_not_exists => TRUE, migrate_data => TRUE"
                    ");"
                )
            )
            print("  Converted 'meter_readings' into a TimescaleDB hypertable.")


def _bulk_insert_ignore_conflicts(model_cls, records: List[Dict[str, Any]], pk_cols: List[str]) -> int:
    """Insert records in chunks using ON CONFLICT DO NOTHING."""
    if not records:
        return 0
    stmt = _dialect_insert(model_cls).on_conflict_do_nothing(index_elements=pk_cols)
    with engine.begin() as conn:
        for start in range(0, len(records), CHUNK_SIZE):
            chunk = records[start : start + CHUNK_SIZE]
            conn.execute(stmt, chunk)
    return len(records)


def seed_meter_readings(outputs_dir: Path, train_fraction: float) -> pd.DataFrame:
    """Bulk-load household_15min_features.csv into meter_readings."""
    csv_path = outputs_dir / "household_15min_features.csv"
    df = pd.read_csv(csv_path)
    df["timestamp_dt"] = pd.to_datetime(df["timestamp"])
    df = df.sort_values("timestamp_dt").reset_index(drop=True)

    split_idx = int(len(df) * train_fraction)
    df["partition"] = ["train" if i < split_idx else "test" for i in range(len(df))]

    existing_count = SessionLocal().scalar(select(func.count()).select_from(MeterReading)) or 0
    if existing_count >= len(df):
        print(f"  [meter_readings] Already seeded ({existing_count:,} rows). Skipping.")
        return df

    ts_list = df["timestamp_dt"].dt.to_pydatetime()
    partitions = df["partition"].tolist()
    gap = [safe_float(v, 0.0) for v in df["Global_active_power"].tolist()]
    grp = [safe_float(v) for v in df["Global_reactive_power"].tolist()]
    volt = [safe_float(v) for v in df["Voltage"].tolist()]
    gi = [safe_float(v) for v in df["Global_intensity"].tolist()]
    s1 = [safe_float(v) for v in df["Sub_metering_1"].tolist()]
    s2 = [safe_float(v) for v in df["Sub_metering_2"].tolist()]
    s3 = [safe_float(v) for v in df["Sub_metering_3"].tolist()]
    hours = [int(v) for v in df["hour"].tolist()]
    dows = [int(v) for v in df["day_of_week"].tolist()]
    weekends = [int(v) for v in df["is_weekend"].tolist()]
    months = [int(v) for v in df["month"].tolist()]
    days = [int(v) for v in df["day"].tolist()]
    lag1 = [safe_float(v) for v in df["lag_1"].tolist()]
    lag4 = [safe_float(v) for v in df["lag_4"].tolist()]
    lag96 = [safe_float(v) for v in df["lag_96"].tolist()]
    rmean4 = [safe_float(v) for v in df["rolling_mean_4"].tolist()]
    rstd4 = [safe_float(v) for v in df["rolling_std_4"].tolist()]
    cchange = [safe_float(v) for v in df["consumption_change"].tolist()]

    records = [
        {
            "timestamp": ts_list[i],
            "partition": partitions[i],
            "global_active_power": gap[i],
            "global_reactive_power": grp[i],
            "voltage": volt[i],
            "global_intensity": gi[i],
            "sub_metering_1": s1[i],
            "sub_metering_2": s2[i],
            "sub_metering_3": s3[i],
            "hour": hours[i],
            "day_of_week": dows[i],
            "is_weekend": weekends[i],
            "month": months[i],
            "day": days[i],
            "lag_1": lag1[i],
            "lag_4": lag4[i],
            "lag_96": lag96[i],
            "rolling_mean_4": rmean4[i],
            "rolling_std_4": rstd4[i],
            "consumption_change": cchange[i],
        }
        for i in range(len(df))
    ]

    _bulk_insert_ignore_conflicts(MeterReading, records, ["timestamp"])
    print(f"  [meter_readings] Seeded {len(records):,} rows.")
    return df


def seed_model_predictions(outputs_dir: Path) -> None:
    """Merge all 4 test result CSVs and bulk-load into model_predictions."""
    stat_df = pd.read_csv(outputs_dir / "statistical_baseline_results.csv")
    if_df = pd.read_csv(outputs_dir / "isolation_forest_results.csv")
    lp_df = pd.read_csv(outputs_dir / "lstm_prediction_results.csv")
    lae_df = pd.read_csv(outputs_dir / "lstm_autoencoder_results.csv")

    existing_count = SessionLocal().scalar(select(func.count()).select_from(ModelPrediction)) or 0
    if existing_count >= len(stat_df):
        print(f"  [model_predictions] Already seeded ({existing_count:,} rows). Skipping.")
        return

    for frame in (stat_df, if_df, lp_df, lae_df):
        frame["ts_dt"] = pd.to_datetime(frame["timestamp"])

    merged = (
        stat_df[["ts_dt", "expected_consumption", "anomaly_score", "is_anomaly"]]
        .rename(
            columns={
                "expected_consumption": "stat_expected_kw",
                "anomaly_score": "stat_score",
                "is_anomaly": "stat_is_anomaly",
            }
        )
        .merge(
            if_df[["ts_dt", "anomaly_score", "is_anomaly"]].rename(
                columns={"anomaly_score": "if_score", "is_anomaly": "if_is_anomaly"}
            ),
            on="ts_dt",
            how="inner",
        )
        .merge(
            lp_df[["ts_dt", "predicted_consumption_kw", "anomaly_score", "is_anomaly"]].rename(
                columns={
                    "predicted_consumption_kw": "lstm_pred_kw",
                    "anomaly_score": "lstm_pred_score",
                    "is_anomaly": "lstm_pred_is_anomaly",
                }
            ),
            on="ts_dt",
            how="inner",
        )
        .merge(
            lae_df[["ts_dt", "reconstruction_error", "anomaly_score", "is_anomaly"]].rename(
                columns={
                    "reconstruction_error": "lstm_ae_recon_error",
                    "anomaly_score": "lstm_ae_score",
                    "is_anomaly": "lstm_ae_is_anomaly",
                }
            ),
            on="ts_dt",
            how="inner",
        )
        .sort_values("ts_dt")
        .reset_index(drop=True)
    )

    ts_list = merged["ts_dt"].dt.to_pydatetime()
    stat_exp = [safe_float(v, 0.0) for v in merged["stat_expected_kw"].tolist()]
    stat_sc = [safe_float(v, 0.0) for v in merged["stat_score"].tolist()]
    stat_fl = [bool(v) for v in merged["stat_is_anomaly"].tolist()]
    if_sc = [safe_float(v, 0.0) for v in merged["if_score"].tolist()]
    if_fl = [bool(v) for v in merged["if_is_anomaly"].tolist()]
    lp_kw = [safe_float(v, 0.0) for v in merged["lstm_pred_kw"].tolist()]
    lp_sc = [safe_float(v, 0.0) for v in merged["lstm_pred_score"].tolist()]
    lp_fl = [bool(v) for v in merged["lstm_pred_is_anomaly"].tolist()]
    lae_err = [safe_float(v, 0.0) for v in merged["lstm_ae_recon_error"].tolist()]
    lae_sc = [safe_float(v, 0.0) for v in merged["lstm_ae_score"].tolist()]
    lae_fl = [bool(v) for v in merged["lstm_ae_is_anomaly"].tolist()]

    records = [
        {
            "timestamp": ts_list[i],
            "stat_expected_kw": stat_exp[i],
            "stat_score": stat_sc[i],
            "stat_is_anomaly": stat_fl[i],
            "if_score": if_sc[i],
            "if_is_anomaly": if_fl[i],
            "lstm_pred_kw": lp_kw[i],
            "lstm_pred_score": lp_sc[i],
            "lstm_pred_is_anomaly": lp_fl[i],
            "lstm_ae_recon_error": lae_err[i],
            "lstm_ae_score": lae_sc[i],
            "lstm_ae_is_anomaly": lae_fl[i],
            "models_flagged_count": int(stat_fl[i]) + int(if_fl[i]) + int(lp_fl[i]) + int(lae_fl[i]),
        }
        for i in range(len(merged))
    ]

    _bulk_insert_ignore_conflicts(ModelPrediction, records, ["timestamp"])
    print(f"  [model_predictions] Seeded {len(records):,} rows.")


def seed_anomaly_events(outputs_dir: Path) -> List[datetime]:
    """Load contextual_anomalies.csv and explanations.json into anomaly_events."""
    ca_df = pd.read_csv(outputs_dir / "contextual_anomalies.csv")
    with open(outputs_dir / "explanations.json", "r", encoding="utf-8") as f:
        explanations = json.load(f)

    ca_map = {
        pd.to_datetime(row["timestamp"]).to_pydatetime(): row
        for _, row in ca_df.iterrows()
    }

    records: List[Dict[str, Any]] = []
    candidate_dts: List[datetime] = []

    for item in explanations:
        ts_dt = pd.to_datetime(item["timestamp"]).to_pydatetime()
        candidate_dts.append(ts_dt)
        ca_row = ca_map.get(ts_dt, {})
        ctx = item.get("context_evaluation", {})

        records.append(
            {
                "timestamp": ts_dt,
                "actual_power_kw": safe_float(item.get("actual_power_kw"), 0.0),
                "consensus_level": str(item.get("consensus_level", "")),
                "num_models_flagged": int(item.get("num_models_flagged", 0)),
                "context_cohort_size": int(ca_row.get("context_cohort_size", 0)),
                "context_expected_median_kw": safe_float(
                    ctx.get("historical_expected_median_kw"), 0.0
                ),
                "context_expected_mean_kw": safe_float(
                    ctx.get("historical_expected_mean_kw"), 0.0
                ),
                "context_abs_deviation_kw": safe_float(
                    ctx.get("absolute_deviation_kw"), 0.0
                ),
                "context_percentile": safe_float(ctx.get("contextual_percentile"), 50.0),
                "context_z_score": safe_float(ctx.get("contextual_z_score"), 0.0),
                "sub1_wh": safe_float(ca_row.get("sub1_kitchen_wh"), 0.0),
                "sub2_wh": safe_float(ca_row.get("sub2_laundry_wh"), 0.0),
                "sub3_wh": safe_float(ca_row.get("sub3_hvac_water_wh"), 0.0),
                "model_flags": sanitize_for_json(item.get("model_flags", {})),
                "model_scores": sanitize_for_json(item.get("model_scores", {})),
                "submetering_clues": sanitize_for_json(
                    item.get("submetering_supporting_clues", [])
                ),
                "top_shap_features": sanitize_for_json(item.get("top_shap_features", [])),
                "human_readable_diagnostic": str(item.get("human_readable_diagnostic", "")),
                "review_status": "unreviewed",
                "review_notes": None,
                "reviewed_at": None,
            }
        )

    _bulk_insert_ignore_conflicts(AnomalyEvent, records, ["timestamp"])
    print(f"  [anomaly_events] Ensured {len(records):,} candidate anomaly events.")
    return candidate_dts


def seed_model_runs(
    outputs_dir: Path,
    features_df: pd.DataFrame,
    candidate_dts: List[datetime],
) -> None:
    """Seed frozen benchmark metadata, evaluation metrics, comparisons, and global SHAP."""
    with SessionLocal() as db:
        existing = db.scalar(select(func.count()).select_from(ModelRun)) or 0
        if existing > 0:
            print(f"  [model_runs] Already seeded ({existing} run(s)). Skipping.")
            return

        with open(outputs_dir / "model_metadata.json", "r", encoding="utf-8") as f:
            metadata = json.load(f)

        eval_metrics = pd.read_csv(outputs_dir / "model_evaluation_metrics.csv").to_dict(
            orient="records"
        )
        classical_comp = pd.read_csv(outputs_dir / "classical_model_comparison.csv").to_dict(
            orient="records"
        )
        dl_comp = pd.read_csv(outputs_dir / "deep_learning_model_comparison.csv").to_dict(
            orient="records"
        )

        # Compute global mean |SHAP| ranking across the 333 candidate anomalies
        cand_df = features_df[features_df["timestamp_dt"].isin(candidate_dts)].copy()
        explainer = IsolationForestSHAPExplainer(
            outputs_dir / "isolation_forest_model.joblib"
        )
        ranking_df = explainer.get_feature_contributions_summary(cand_df)

        run = ModelRun(
            created_at=datetime.now(timezone.utc).replace(tzinfo=None),
            metadata_json=sanitize_for_json(metadata),
            evaluation_metrics_json=sanitize_for_json(eval_metrics),
            model_comparison_json=sanitize_for_json(
                {
                    "classical": classical_comp,
                    "deep_learning": dl_comp,
                }
            ),
            global_shap_ranking_json=sanitize_for_json(
                ranking_df.to_dict(orient="records")
            ),
        )
        db.add(run)
        db.commit()
        print("  [model_runs] Seeded benchmark metrics & 16-feature global SHAP ranking.")


def main() -> None:
    t0 = time.perf_counter()
    outputs_dir = settings.OUTPUTS_DIR
    print(f"Seeding database: {settings.DATABASE_URL}")
    print(f"Reading artifacts from: {outputs_dir}")

    with open(outputs_dir / "model_metadata.json", "r", encoding="utf-8") as f:
        metadata = json.load(f)
    train_fraction = float(metadata.get("train_fraction", settings.TRAIN_FRACTION))

    Base.metadata.create_all(bind=engine)
    _setup_timescaledb_if_postgres()

    features_df = seed_meter_readings(outputs_dir, train_fraction=train_fraction)
    seed_model_predictions(outputs_dir)
    candidate_dts = seed_anomaly_events(outputs_dir)
    seed_model_runs(outputs_dir, features_df, candidate_dts)

    elapsed = time.perf_counter() - t0
    print(f"Seeding completed in {elapsed:.2f}s.")


if __name__ == "__main__":
    main()
