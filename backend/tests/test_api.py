"""Pytest + TestClient suite covering all FastAPI endpoints and persistence."""

from __future__ import annotations

import math
import shutil
import sys
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402
from app.db import build_engine, get_db  # noqa: E402
from app.main import app  # noqa: E402


def _assert_no_nan_or_inf(obj) -> None:
    if isinstance(obj, float):
        assert not math.isnan(obj) and not math.isinf(obj)
    elif isinstance(obj, dict):
        for val in obj.values():
            _assert_no_nan_or_inf(val)
    elif isinstance(obj, list):
        for val in obj:
            _assert_no_nan_or_inf(val)


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    """Provide a TestClient backed by an isolated copy of the seeded SQLite DB."""
    source_db = BACKEND_DIR / "anomaly.db"
    if not source_db.exists():
        pytest.fail(
            f"Seeded database not found at {source_db}. Run 'python backend/seed.py' first."
        )

    tmp_dir = tmp_path_factory.mktemp("api_test_db")
    test_db_path = tmp_dir / "test_anomaly.db"
    shutil.copyfile(source_db, test_db_path)

    test_engine = build_engine(f"sqlite:///{test_db_path}")
    TestingSessionLocal = sessionmaker(
        bind=test_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    # Speed up non-predict tests by loading classical/XAI on startup and LSTM lazily on /predict
    orig_load_flag = settings.LOAD_MODELS_ON_STARTUP
    settings.LOAD_MODELS_ON_STARTUP = False
    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
        settings.LOAD_MODELS_ON_STARTUP = orig_load_flag
        test_engine.dispose()


def test_health_endpoint(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    _assert_no_nan_or_inf(data)
    assert data["status"] == "ok"
    assert data["database_connected"] is True
    assert data["database_dialect"] == "sqlite"
    assert data["row_counts"]["meter_readings"] == 136684
    assert data["row_counts"]["model_predictions"] == 27337
    assert data["row_counts"]["anomaly_events"] == 333
    assert data["row_counts"]["model_runs"] >= 1
    assert data["model_details"]["isolation_forest"] is True
    assert data["model_details"]["shap_explainer"] is True


def test_overview_endpoint(client: TestClient):
    resp = client.get("/api/overview")
    assert resp.status_code == 200
    data = resp.json()
    _assert_no_nan_or_inf(data)

    assert data["total_intervals"] == 136684
    assert data["train_intervals"] == 109347
    assert data["test_intervals"] == 27337
    assert data["candidate_anomaly_count"] == 333
    assert data["consensus_breakdown"] == {"1": 242, "2": 50, "3": 37, "4": 4}
    assert data["model_flag_counts"] == {
        "Statistical_Baseline": 82,
        "Isolation_Forest": 93,
        "LSTM_Prediction": 155,
        "LSTM_Autoencoder": 139,
    }
    showcase_ts = [item["timestamp"] for item in data["showcase_four_model_events"]]
    assert len(showcase_ts) == 4
    assert "2010-04-11 20:45:00" in showcase_ts


def test_telemetry_endpoint_and_downsampling(client: TestClient):
    resp_raw = client.get(
        "/api/telemetry",
        params={
            "partition": "test",
            "start": "2010-04-11 18:00:00",
            "end": "2010-04-11 22:00:00",
            "bucket_minutes": 15,
        },
    )
    assert resp_raw.status_code == 200
    raw_data = resp_raw.json()
    _assert_no_nan_or_inf(raw_data)
    assert raw_data["bucket_minutes"] == 15
    assert raw_data["count"] == 17
    target_pts = [p for p in raw_data["points"] if p["timestamp"] == "2010-04-11 20:45:00"]
    assert len(target_pts) == 1
    assert target_pts[0]["models_flagged_count"] == 4

    resp_hourly = client.get(
        "/api/telemetry",
        params={
            "partition": "test",
            "start": "2010-04-11 18:00:00",
            "end": "2010-04-11 22:00:00",
            "bucket_minutes": 60,
        },
    )
    assert resp_hourly.status_code == 200
    hourly_data = resp_hourly.json()
    _assert_no_nan_or_inf(hourly_data)
    assert hourly_data["count"] == 5
    assert any(p["models_flagged_count"] == 4 for p in hourly_data["points"])

    resp_daily = client.get(
        "/api/telemetry",
        params={"partition": "test", "bucket_minutes": 1440},
    )
    assert resp_daily.status_code == 200
    assert 200 < resp_daily.json()["count"] < 400

    resp_invalid = client.get("/api/telemetry", params={"bucket_minutes": 10})
    assert resp_invalid.status_code == 422


def test_anomalies_pagination_filtering_and_sorting(client: TestClient):
    resp = client.get("/api/anomalies", params={"page": 1, "page_size": 15})
    assert resp.status_code == 200
    data = resp.json()
    _assert_no_nan_or_inf(data)
    assert data["total"] == 333
    assert len(data["items"]) == 15

    resp_4 = client.get("/api/anomalies", params={"min_consensus": 4})
    assert resp_4.status_code == 200
    assert resp_4.json()["total"] == 4

    resp_if = client.get("/api/anomalies", params={"model": "Isolation_Forest"})
    assert resp_if.status_code == 200
    assert resp_if.json()["total"] == 93

    resp_sorted = client.get(
        "/api/anomalies",
        params={"sort_by": "actual_power_kw", "order": "desc", "page_size": 10},
    )
    assert resp_sorted.status_code == 200
    powers = [item["actual_power_kw"] for item in resp_sorted.json()["items"]]
    assert powers == sorted(powers, reverse=True)

    # Verify bootstrap page_size=400 succeeds (used by frontend TelemetryExplorer)
    resp_all = client.get(
        "/api/anomalies",
        params={"page": 1, "page_size": 400, "sort_by": "timestamp", "order": "asc"},
    )
    assert resp_all.status_code == 200
    assert resp_all.json()["total"] == 333
    assert len(resp_all.json()["items"]) == 333


def test_anomaly_forensic_detail_and_review_persistence(client: TestClient):
    ts = "2010-04-11 20:45:00"
    resp = client.get(f"/api/anomalies/{ts}")
    assert resp.status_code == 200
    detail = resp.json()
    _assert_no_nan_or_inf(detail)

    assert detail["timestamp"] == ts
    assert detail["num_models_flagged"] == 4
    assert detail["consensus_level"] == "Four-Model Consensus Candidate Anomaly"
    assert len(detail["full_shap_waterfall"]) == 16
    assert detail["shap_expected_path_length"] is not None
    assert detail["context_evaluation"]["context_cohort_size"] > 0
    assert len(detail["surrounding_window_6h"]) == 49
    assert sum(1 for pt in detail["surrounding_window_6h"] if pt["is_target"]) == 1

    # PATCH review status and verify persistence
    patch_resp = client.patch(
        f"/api/anomalies/{ts}/review",
        json={
            "review_status": "flagged_fault",
            "review_notes": "Confirmed kitchen circuit peak overload during test.",
        },
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["review_status"] == "flagged_fault"
    assert patched["review_notes"] == "Confirmed kitchen circuit peak overload during test."
    assert patched["reviewed_at"] is not None

    # Re-fetch to confirm DB persistence
    refetch = client.get(f"/api/anomalies/{ts}")
    assert refetch.status_code == 200
    assert refetch.json()["review_status"] == "flagged_fault"

    # Filter by review_status
    filtered = client.get("/api/anomalies", params={"review_status": "flagged_fault"})
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1

    # Explicit null clears review_notes
    clear_resp = client.patch(
        f"/api/anomalies/{ts}/review",
        json={"review_status": "unreviewed", "review_notes": None},
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["review_status"] == "unreviewed"
    assert clear_resp.json()["review_notes"] is None

    # 404 check
    missing_resp = client.get("/api/anomalies/2099-01-01 00:00:00")
    assert missing_resp.status_code == 404


def test_models_metrics_endpoint(client: TestClient):
    resp = client.get("/api/models/metrics")
    assert resp.status_code == 200
    data = resp.json()
    _assert_no_nan_or_inf(data)

    assert len(data["evaluation_metrics"]) == 2
    assert len(data["classical_comparison"]) == 2
    assert len(data["deep_learning_comparison"]) == 2
    assert len(data["global_shap_ranking"]) == 16
    importances = [r["mean_abs_shap_attribution"] for r in data["global_shap_ranking"]]
    assert importances == sorted(importances, reverse=True)
    assert "statistical_baseline_kw" in data["thresholds"]
    assert "isolation_forest_score" in data["thresholds"]


def test_live_predict_endpoint_parity_and_no_mutation(client: TestClient):
    # Load the exact 2010-04-11 20:45:00 showcase row + 4-step preceding history
    df = pd.read_csv(settings.OUTPUTS_DIR / "household_15min_features.csv")
    idx = df.index[df["timestamp"] == "2010-04-11 20:45:00"][0]
    row = df.iloc[idx]
    hist4 = df.iloc[idx - 4 : idx]["Global_active_power"].astype(float).tolist()

    payload = {
        "timestamp": str(row["timestamp"]),
        "Global_active_power": float(row["Global_active_power"]),
        "Global_reactive_power": float(row["Global_reactive_power"]),
        "Voltage": float(row["Voltage"]),
        "Global_intensity": float(row["Global_intensity"]),
        "Sub_metering_1": float(row["Sub_metering_1"]),
        "Sub_metering_2": float(row["Sub_metering_2"]),
        "Sub_metering_3": float(row["Sub_metering_3"]),
        "hour": int(row["hour"]),
        "day_of_week": int(row["day_of_week"]),
        "is_weekend": int(row["is_weekend"]),
        "month": int(row["month"]),
        "lag_1": float(row["lag_1"]),
        "lag_4": float(row["lag_4"]),
        "rolling_mean_4": float(row["rolling_mean_4"]),
        "rolling_std_4": float(row["rolling_std_4"]),
        "consumption_change": float(row["consumption_change"]),
        "power_history_4": hist4,
    }

    resp = client.post("/api/predict", json=payload)
    assert resp.status_code == 200
    pred = resp.json()
    _assert_no_nan_or_inf(pred)

    assert pred["num_models_flagged"] == 4
    assert pred["consensus_level"] == "Four-Model Consensus Candidate Anomaly"
    assert all(pred["model_flags"].values())
    assert len(pred["full_shap_waterfall"]) == 16
    assert len(pred["top_shap_features"]) == 3
    assert pred["context_evaluation"]["context_cohort_size"] > 0
    assert "Four-Model Consensus Candidate Anomaly" in pred["human_readable_diagnostic"]

    # Confirm DB row counts remain unchanged
    health_after = client.get("/api/health").json()
    assert health_after["row_counts"]["meter_readings"] == 136684
    assert health_after["row_counts"]["anomaly_events"] == 333


def test_live_predict_minimal_payload_and_error_cases(client: TestClient):
    # Minimal payload omitting optional temporal, lag, and power_history_4 fields
    resp = client.post(
        "/api/predict",
        json={
            "timestamp": "2010-06-15 14:30:00",
            "Global_active_power": 1.25,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    _assert_no_nan_or_inf(data)
    assert len(data["full_shap_waterfall"]) == 16
    assert data["context_evaluation"]["context_cohort_size"] > 0

    # Invalid review status returns 422
    bad_review = client.patch(
        "/api/anomalies/2010-04-11 20:45:00/review",
        json={"review_status": "invalid_status"},
    )
    assert bad_review.status_code == 422

    # Invalid timestamp in /predict returns 400
    bad_predict = client.post(
        "/api/predict",
        json={"timestamp": "not-a-timestamp", "Global_active_power": 1.25},
    )
    assert bad_predict.status_code == 400

