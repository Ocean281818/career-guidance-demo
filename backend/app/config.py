from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    app_env: str = os.getenv("APP_ENV", "development")
    app_secret: str = os.getenv("APP_SECRET", "change-me-in-production")
    admin_username: str = os.getenv("ADMIN_USERNAME", "2818185169")
    admin_password: str = os.getenv("ADMIN_PASSWORD", "")
    database_path: str = os.getenv("DATABASE_PATH", "./data/career_demo.sqlite3")
    sub2api_base_url: str = os.getenv("SUB2API_BASE_URL", "https://sub2api.haiiocean.site/v1").rstrip("/")
    sub2api_api_key: str = os.getenv("SUB2API_API_KEY", "")
    sub2api_model: str = os.getenv("SUB2API_MODEL", "")
    cors_origins: tuple[str, ...] = tuple(
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,https://career.haiiocean.site"
        ).split(",") if origin.strip()
    )


settings = Settings()
