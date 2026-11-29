"""JSON sanitization and timestamp formatting utilities."""

import math
from datetime import datetime
from typing import Any

import numpy as np
import pandas as pd


TIMESTAMP_FMT = "%Y-%m-%d %H:%M:%S"


def format_timestamp(value: datetime | pd.Timestamp | str) -> str:
    """Format a datetime-like object consistently as YYYY-MM-DD HH:MM:SS."""
    if isinstance(value, str):
        dt = pd.to_datetime(value)
        return dt.strftime(TIMESTAMP_FMT)
    return value.strftime(TIMESTAMP_FMT)


def parse_timestamp(value: str) -> datetime:
    """Parse an ISO-8601 or space-delimited timestamp string into a naive UTC/local datetime."""
    dt = pd.to_datetime(value)
    if getattr(dt, "tzinfo", None) is not None:
        dt = dt.tz_localize(None)
    return dt.to_pydatetime()


def safe_float(value: Any, default: float | None = None) -> float | None:
    """Convert numeric values to finite Python float, returning default for NaN/Inf/None."""
    if value is None:
        return default
    try:
        if pd.isna(value):
            return default
    except (TypeError, ValueError):
        pass
    try:
        fval = float(value)
    except (TypeError, ValueError):
        return default
    if math.isnan(fval) or math.isinf(fval):
        return default
    return fval


def sanitize_for_json(obj: Any) -> Any:
    """Recursively replace NaN/Inf/numpy scalars/timestamps with JSON-safe primitives."""
    if obj is None:
        return None
    if isinstance(obj, bool):
        return obj
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        fval = float(obj)
        if math.isnan(fval) or math.isinf(fval):
            return None
        return fval
    if isinstance(obj, (datetime, pd.Timestamp)):
        return format_timestamp(obj)
    if isinstance(obj, dict):
        return {str(k): sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [sanitize_for_json(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [sanitize_for_json(v) for v in obj.tolist()]
    return obj
