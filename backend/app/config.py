from __future__ import annotations

import os
import secrets
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    app_env: str = os.getenv("APP_ENV", "development")
    app_secret: str = os.getenv("APP_SECRET") or secrets.token_urlsafe(32)
    admin_username: str = os.getenv("ADMIN_USERNAME", "2818185169")
    admin_password: str = os.getenv("ADMIN_PASSWORD", "")
    database_path: str = os.getenv("DATABASE_PATH", "./data/career_demo.sqlite3")
    sub2api_base_url: str = os.getenv("SUB2API_BASE_URL", "https://sub2api.haiiocean.site/v1").rstrip("/")
    sub2api_api_key: str = os.getenv("SUB2API_API_KEY", "")
    sub2api_model: str = os.getenv("SUB2API_MODEL", "gpt-6.2-sol")
    sub2api_reasoning_effort: str = os.getenv("SUB2API_REASONING_EFFORT", "xhigh")
    sub2api_context_window_tokens: int = int(os.getenv("SUB2API_CONTEXT_WINDOW_TOKENS", "900000"))
    xiaozhaobao_feed_enabled: bool = os.getenv("CAREER_XIAOZHAOBAO_FEED", "1") == "1"
    we_love_interns_enabled: bool = os.getenv("CAREER_WELOVEINTERNS_FEED", "1") == "1"
    zju_feed_enabled: bool = os.getenv("CAREER_ZJU_FEED", "0") == "1"
    pku_feed_enabled: bool = os.getenv("CAREER_PKU_FEED", "0") == "1"
    greenhouse_boards: str = os.getenv("CAREER_GREENHOUSE_BOARDS", "")
    greenhouse_publish_boards: str = os.getenv("CAREER_GREENHOUSE_PUBLISH_BOARDS", "")
    cors_origins: tuple[str, ...] = tuple(
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,https://career.haiiocean.site"
        ).split(",") if origin.strip()
    )


settings = Settings()


def validate_production_settings() -> None:
    if settings.app_env.lower() != "production":
        return
    secret = os.getenv("APP_SECRET", "")
    if len(secret) < 32 or len(set(secret)) < 12 or secret.startswith(("replace", "change-me")):
        raise RuntimeError("Production requires a securely generated APP_SECRET of at least 32 characters")
    if settings.admin_password and (len(settings.admin_password) < 12 or settings.admin_password.startswith("replace-")):
        raise RuntimeError("Set a private ADMIN_PASSWORD of at least 12 characters, or leave it empty to generate one")
