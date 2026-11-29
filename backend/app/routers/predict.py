"""Live What-If multi-model + Historical Twin + TreeSHAP inference endpoint."""

from fastapi import APIRouter, HTTPException

from app.schemas import PredictObservationRequest, PredictObservationResponse
from app.services.ml_service import ml_service
from app.utils import parse_timestamp

router = APIRouter(tags=["predict"])


@router.post("/predict", response_model=PredictObservationResponse)
def predict_observation(
    payload: PredictObservationRequest,
) -> PredictObservationResponse:
    """Run all 4 anomaly detectors, leak-free Historical Twin analysis, and TreeSHAP live."""
    try:
        parse_timestamp(payload.timestamp)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid 'timestamp' value: {payload.timestamp}",
        ) from exc
    result = ml_service.predict_live(payload)
    return PredictObservationResponse(**result)
