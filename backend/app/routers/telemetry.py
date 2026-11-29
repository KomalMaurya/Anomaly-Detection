"""Historical smart-meter telemetry time-series endpoint with optional downsampling."""

from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import MeterReading, ModelPrediction
from app.schemas import TelemetryPoint, TelemetryResponse
from app.utils import format_timestamp, parse_timestamp, safe_float

router = APIRouter(tags=["telemetry"])

VALID_BUCKETS = {15, 60, 360, 1440}
EPOCH_NAIVE = datetime(1970, 1, 1)


def _parse_optional_dt(value: Optional[str], param_name: str) -> Optional[datetime]:
    if not value:
        return None
    try:
        return parse_timestamp(value)
    except Exception as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid '{param_name}' timestamp: {value}"
        ) from exc


@router.get("/telemetry", response_model=TelemetryResponse)
def get_telemetry(
    start: Optional[str] = Query(default=None, description="Inclusive start timestamp"),
    end: Optional[str] = Query(default=None, description="Inclusive end timestamp"),
    partition: Literal["train", "test", "all"] = Query(default="test"),
    bucket_minutes: int = Query(
        default=15,
        description="Downsampling interval in minutes: 15, 60, 360, or 1440",
    ),
    db: Session = Depends(get_db),
) -> TelemetryResponse:
    """Return timestamped telemetry, predictions, sub-metering, and model flag counts."""
    if bucket_minutes not in VALID_BUCKETS:
        raise HTTPException(
            status_code=422,
            detail=f"bucket_minutes must be one of {sorted(VALID_BUCKETS)}",
        )

    start_dt = _parse_optional_dt(start, "start")
    end_dt = _parse_optional_dt(end, "end")

    stmt = (
        select(
            MeterReading.timestamp,
            MeterReading.partition,
            MeterReading.global_active_power,
            ModelPrediction.lstm_pred_kw,
            ModelPrediction.stat_expected_kw,
            MeterReading.sub_metering_1,
            MeterReading.sub_metering_2,
            MeterReading.sub_metering_3,
            ModelPrediction.models_flagged_count,
        )
        .outerjoin(ModelPrediction, MeterReading.timestamp == ModelPrediction.timestamp)
        .order_by(MeterReading.timestamp.asc())
    )

    if partition != "all":
        stmt = stmt.where(MeterReading.partition == partition)
    if start_dt is not None:
        stmt = stmt.where(MeterReading.timestamp >= start_dt)
    if end_dt is not None:
        stmt = stmt.where(MeterReading.timestamp <= end_dt)

    rows = db.execute(stmt).all()

    if bucket_minutes == 15:
        points = [
            TelemetryPoint(
                timestamp=format_timestamp(r[0]),
                partition=r[1],
                actual_kw=safe_float(r[2]),
                lstm_predicted_kw=safe_float(r[3]),
                stat_expected_kw=safe_float(r[4]),
                sub_metering_1=safe_float(r[5]),
                sub_metering_2=safe_float(r[6]),
                sub_metering_3=safe_float(r[7]),
                models_flagged_count=int(r[8]) if r[8] is not None else None,
            )
            for r in rows
        ]
        return TelemetryResponse(
            partition=partition,
            bucket_minutes=bucket_minutes,
            count=len(points),
            points=points,
        )

    bucket_seconds = bucket_minutes * 60
    points: list[TelemetryPoint] = []
    cur_bucket_id: Optional[int] = None
    cur_partition: str = partition
    sums = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    counts = [0, 0, 0, 0, 0, 0]
    max_flagged: Optional[int] = None

    def _flush(bucket_id: int) -> None:
        bucket_dt = datetime.fromtimestamp(
            bucket_id * bucket_seconds, tz=timezone.utc
        ).replace(tzinfo=None)
        points.append(
            TelemetryPoint(
                timestamp=format_timestamp(bucket_dt),
                partition=cur_partition,
                actual_kw=(sums[0] / counts[0]) if counts[0] else None,
                lstm_predicted_kw=(sums[1] / counts[1]) if counts[1] else None,
                stat_expected_kw=(sums[2] / counts[2]) if counts[2] else None,
                sub_metering_1=(sums[3] / counts[3]) if counts[3] else None,
                sub_metering_2=(sums[4] / counts[4]) if counts[4] else None,
                sub_metering_3=(sums[5] / counts[5]) if counts[5] else None,
                models_flagged_count=max_flagged,
            )
        )

    for r in rows:
        ts: datetime = r[0]
        epoch_sec = int((ts - EPOCH_NAIVE).total_seconds())
        b_id = epoch_sec // bucket_seconds

        if cur_bucket_id is not None and b_id != cur_bucket_id:
            _flush(cur_bucket_id)
            sums = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
            counts = [0, 0, 0, 0, 0, 0]
            max_flagged = None

        cur_bucket_id = b_id
        cur_partition = r[1] if partition == "all" else partition

        vals = (r[2], r[3], r[4], r[5], r[6], r[7])
        for idx, val in enumerate(vals):
            fval = safe_float(val)
            if fval is not None:
                sums[idx] += fval
                counts[idx] += 1

        if r[8] is not None:
            flag_cnt = int(r[8])
            if max_flagged is None or flag_cnt > max_flagged:
                max_flagged = flag_cnt

    if cur_bucket_id is not None:
        _flush(cur_bucket_id)

    return TelemetryResponse(
        partition=partition,
        bucket_minutes=bucket_minutes,
        count=len(points),
        points=points,
    )
