"""Application configuration loaded from environment variables or defaults."""

from pathlib import Path
from typing import List
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DB_PATH = PROJECT_ROOT / "backend" / "anomaly.db"
DEFAULT_OUTPUTS_DIR = PROJECT_ROOT / "outputs"


class Settings(BaseSettings):
    """Runtime configuration for FastAPI, SQLAlchemy, and ML/XAI artifacts."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / "backend" / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Context-Aware Electricity Anomaly XAI API"
    APP_VERSION: str = "1.0.0"

    DATABASE_URL: str = f"sqlite:///{DEFAULT_DB_PATH}"
    OUTPUTS_DIR: Path = DEFAULT_OUTPUTS_DIR
    PROJECT_DIR: Path = PROJECT_ROOT

    CORS_ORIGINS: List[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    TRAIN_FRACTION: float = 0.8
    LOAD_MODELS_ON_STARTUP: bool = True

    @field_validator("OUTPUTS_DIR", "PROJECT_DIR", mode="before")
    @classmethod
    def _coerce_path(cls, value: object) -> Path:
        return Path(value)

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> List[str]:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        return ["http://localhost:5173"]


settings = Settings()
