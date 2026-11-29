"""FastAPI application entrypoint, CORS setup, and lifespan model loader."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import Base, engine
from app.routers import anomalies, models_lab, overview, predict, telemetry
from app.services.ml_service import ml_service


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize DB metadata (if missing) and load ML/XAI artifacts on startup."""
    Base.metadata.create_all(bind=engine)
    if settings.LOAD_MODELS_ON_STARTUP:
        ml_service.load_all()
    else:
        ml_service.ensure_classical_loaded()
    yield


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application."""
    application = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(overview.router, prefix="/api")
    application.include_router(telemetry.router, prefix="/api")
    application.include_router(anomalies.router, prefix="/api")
    application.include_router(models_lab.router, prefix="/api")
    application.include_router(predict.router, prefix="/api")

    return application


app = create_app()
