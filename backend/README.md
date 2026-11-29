# Context-Aware Explainable AI — Production Backend

FastAPI + SQLAlchemy 2.0 backend serving smart-meter telemetry, 333 Context-Aware XAI anomaly events, operator triage persistence, model benchmarks, and live multi-model + TreeSHAP inference.

---

## Architecture & Directory Layout

```text
Anomaly-Detection/
├── docker-compose.yml              # TimescaleDB (PostgreSQL 16) service
├── outputs/                        # Precomputed data, models, and XAI artifacts (read-only)
└── backend/
    ├── requirements.txt
    ├── seed.py                     # Idempotent bulk loader & TimescaleDB hypertable setup
    ├── README.md
    ├── app/
    │   ├── config.py               # pydantic-settings configuration
    │   ├── db.py                   # SQLAlchemy 2.0 engine & session management
    │   ├── main.py                 # FastAPI app, CORS, lifespan startup
    │   ├── models.py               # ORM tables: meter_readings, model_predictions, anomaly_events, model_runs
    │   ├── schemas.py              # Pydantic v2 schemas
    │   ├── utils.py                # NaN/Inf JSON sanitization & timestamp helpers
    │   ├── services/
    │   │   └── ml_service.py       # Singleton loader reusing context_analysis, shap_explainer, explanation_generator
    │   └── routers/
    │       ├── overview.py         # GET /api/health, GET /api/overview
    │       ├── telemetry.py        # GET /api/telemetry
    │       ├── anomalies.py        # GET /api/anomalies, GET /api/anomalies/{timestamp}, PATCH /api/anomalies/{timestamp}/review
    │       ├── models_lab.py       # GET /api/models/metrics
    │       └── predict.py          # POST /api/predict
    └── tests/
        └── test_api.py             # pytest + TestClient suite
```

---

## 1. Python Environment Setup

Create and activate a Python 3.12 virtual environment and install dependencies:

```bash
python3.12 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

---

## 2. Database Options

### Option A: Local SQLite (Zero-Config Default)

By default, `DATABASE_URL` points to `sqlite:///./backend/anomaly.db`. No external database service is required.

### Option B: PostgreSQL + TimescaleDB via Docker Compose

Start TimescaleDB from the repository root:

```bash
docker compose up -d
```

Export `DATABASE_URL` to target TimescaleDB:

```bash
export DATABASE_URL="postgresql+psycopg2://postgres:postgres@localhost:5432/anomaly_detection"
```

---

## 3. Seed the Database

Run the idempotent seeder from the repository root. On PostgreSQL, it automatically enables the `timescaledb` extension and converts `meter_readings` into a hypertable. Re-running it is safe and preserves existing operator review annotations (`review_status`, `review_notes`, `reviewed_at`).

```bash
backend/.venv/bin/python backend/seed.py
```

---

## 4. Launch the API Server

Start `uvicorn` from the repository root (or from `backend/`):

```bash
PYTHONPATH=backend backend/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Interactive OpenAPI documentation is available at:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

---

## 5. Key Endpoints

- `GET /api/health` — Database status, model load status, and table row counts.
- `GET /api/overview` — Partition counts, 333 candidate breakdown by 1/2/3/4-model consensus, review status counts, and showcase 4-model events.
- `GET /api/telemetry` — Timestamped actual/predicted power, sub-metering, and model flag counts with optional `start`, `end`, `partition`, and `bucket_minutes` (`15`, `60`, `360`, `1440`).
- `GET /api/anomalies` — Paginated, filterable (`min_consensus`, `model`, `review_status`, `start`, `end`), and sortable anomaly catalog.
- `GET /api/anomalies/{timestamp}` — Full XAI forensic payload with 16-feature TreeSHAP waterfall, Historical Twin cohort metrics, sub-metering breakdown, and `±6 hour` surrounding waveform.
- `PATCH /api/anomalies/{timestamp}/review` — Update operator `review_status` (`unreviewed` | `confirmed_normal` | `flagged_fault`) and `review_notes`.
- `GET /api/models/metrics` — Model flag rates, LSTM MAE/RMSE metrics, saved thresholds, and global mean `|SHAP|` feature importance ranking.
- `POST /api/predict` — Live What-If inference across all 4 detectors, leak-free Historical Twin evaluation, TreeSHAP attribution, and deterministic explanation synthesis.

---

## 6. Run Tests

```bash
PYTHONPATH=backend backend/.venv/bin/pytest backend/tests/test_api.py -v
```
