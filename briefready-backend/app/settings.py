import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_FRONTEND_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://briefready-frontend-sepia.vercel.app",
)

load_dotenv(BACKEND_ROOT / ".env", override=False)


@dataclass(frozen=True)
class Settings:
    openai_api_key: str | None
    openai_model: str
    frontend_origins: tuple[str, ...]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    configured_origins = os.getenv("FRONTEND_ORIGINS", "")
    frontend_origins = tuple(
        origin.strip().rstrip("/")
        for origin in configured_origins.split(",")
        if origin.strip()
    ) or DEFAULT_FRONTEND_ORIGINS

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    return Settings(
        openai_api_key=api_key or None,
        openai_model=os.getenv("OPENAI_MODEL", "gpt-6-luna").strip() or "gpt-6-luna",
        frontend_origins=frontend_origins,
    )
