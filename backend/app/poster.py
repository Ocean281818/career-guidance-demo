"""Generate and retain a single private illustration for each student."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
import sqlite3
import time
from datetime import datetime, timedelta, timezone
from io import BytesIO

import httpx
from PIL import Image

from .ai import ai_service
from .config import settings
from .db import get_db

logger = logging.getLogger(__name__)

STYLE_PRESETS = {
    "ocean": "bright coastal landscape and a sailboat, pale blue and soft sunlight",
    "city": "modern research district with an airy skyline, blue and lavender",
    "minimal": "minimal still life with translucent geometric objects, white and sky blue",
}
DIRECTION_PRESETS = {
    "自然语言处理": "language and text analysis",
    "推荐系统": "recommendation systems and data networks",
    "前端开发": "web interfaces and responsive design",
    "移动开发": "mobile app development",
    "软件测试": "quality assurance and testing",
    "嵌入式开发": "embedded hardware and software",
    "计算机视觉": "computer vision and digital cameras",
    "大模型应用": "applications of language models",
    "数据分析": "data analysis and data visualization",
    "AI 产品": "AI product design",
    "后端开发": "backend engineering and cloud infrastructure",
    "机器人感知": "robotic sensing and navigation",
}
DEFAULT_DIRECTION = "career exploration and learning"
PROVIDER_URL = "https://sub2api.haiiocean.site/v1"
POSTER_TIMEOUT_SECONDS = 120
# Allow for the gateway's base64 JSON envelope and PNG fallback. The browser only gets a normalized PNG.
MAX_RESPONSE_BYTES = 16 * 1024 * 1024
MAX_SOURCE_BYTES = 8 * 1024 * 1024
MAX_PNG_BYTES = 4 * 1024 * 1024
MIN_EDGE = 512
MAX_EDGE = 4096
MAX_SOURCE_PIXELS = 8 * 1024 * 1024
CHINA_TZ = timezone(timedelta(hours=8))


def init_poster_tables(db: sqlite3.Connection) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS career_posters (
            student_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            direction TEXT NOT NULL, style TEXT NOT NULL, image BLOB NOT NULL
        )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS poster_generations (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            started_at INTEGER NOT NULL, finished INTEGER NOT NULL DEFAULT 0
        )"""
    )


def _layout(reason: str) -> dict[str, str]:
    return {"mode": "layout", "reason": reason}


def _with_image(image: bytes) -> dict[str, str]:
    return {
        "mode": "image",
        "image": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
    }


def _direction(direction: str) -> str:
    return direction if direction in DIRECTION_PRESETS else ""


def _cached_image(db: sqlite3.Connection, student_id: int, direction: str, style: str) -> bytes | None:
    row = db.execute(
        "SELECT image FROM career_posters WHERE student_id=? AND direction=? AND style=?",
        (student_id, direction, style),
    ).fetchone()
    return bytes(row["image"]) if row else None


def saved_poster(student_id: int, direction: str, style: str) -> dict[str, str]:
    with get_db() as db:
        image = _cached_image(db, student_id, _direction(direction), style)
    return _with_image(image) if image is not None else {"mode": "empty"}


def _daily_limit() -> int:
    try:
        return max(0, min(30, int(os.getenv("POSTER_DAILY_LIMIT", "6"))))
    except ValueError:
        return 0


async def _request_illustration(direction: str, style: str, model: str) -> bytes:
    selected_style = STYLE_PRESETS[style]
    selected_direction = DIRECTION_PRESETS.get(direction, DEFAULT_DIRECTION)
    prompt = (
        f"Create an editorial illustration about {selected_direction}. "
        f"Art direction: {selected_style}. "
        "Use crisp natural light and keep the subject centered in the middle horizontal band for a wide banner crop. "
        "Image only. No text, numbers, lettering, logo or watermark."
    )
    async with httpx.AsyncClient(
        base_url=PROVIDER_URL,
        headers={"Authorization": f"Bearer {settings.sub2api_api_key}"},
        follow_redirects=False,
        trust_env=False,
        timeout=httpx.Timeout(POSTER_TIMEOUT_SECONDS, connect=8),
    ) as client:
        async with client.stream(
            "POST",
            "images/generations",
            json={
                "model": model, "prompt": prompt, "size": "1024x1024", "quality": "medium",
                "output_format": "jpeg", "output_compression": 85, "n": 1,
            },
        ) as response:
            response.raise_for_status()
            payload = bytearray()
            async for chunk in response.aiter_bytes():
                if len(payload) + len(chunk) > MAX_RESPONSE_BYTES:
                    raise ValueError("image response exceeds size limit")
                payload.extend(chunk)
    encoded = json.loads(payload)["data"][0]["b64_json"]
    if not isinstance(encoded, str) or len(encoded) > ((MAX_SOURCE_BYTES + 2) // 3) * 4:
        raise ValueError("invalid image field")
    original = base64.b64decode(encoded, validate=True)
    if len(original) > MAX_SOURCE_BYTES:
        raise ValueError("image exceeds size limit")
    with Image.open(BytesIO(original), formats=["JPEG", "PNG"]) as image:
        width, height = image.size
        if (min(width, height) < MIN_EDGE or max(width, height) > MAX_EDGE
                or width * height > MAX_SOURCE_PIXELS or getattr(image, "is_animated", False)):
            raise ValueError("unexpected image dimensions or frames")
        with BytesIO() as clean, image.convert("RGB") as rgb:
            rgb.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            rgb.info.clear()
            rgb.save(clean, format="PNG")
            image_data = clean.getvalue()
    if len(image_data) > MAX_PNG_BYTES:
        raise ValueError("normalized PNG exceeds size limit")
    return image_data


async def generate_poster(student_id: int, direction: str, style: str) -> dict[str, str]:
    direction = _direction(direction)
    if style not in STYLE_PRESETS:
        return _layout("请选择支持的海报风格。")

    with get_db() as db:
        cached = _cached_image(db, student_id, direction, style)
        if cached is not None:
            return _with_image(cached)

    model = os.getenv("SUB2API_IMAGE_MODEL", "gpt-image-2").strip()
    daily_limit = _daily_limit()
    if (
        daily_limit == 0
        or settings.sub2api_base_url != PROVIDER_URL
        or not re.fullmatch(r"gpt-image-[a-zA-Z0-9.-]{1,64}", model)
        or ai_service.current_settings()["mode"] != "live"
    ):
        return _layout("生图暂未启用，可以下载基础海报。")

    now = int(time.time())
    day_start = int(datetime.fromtimestamp(now, CHINA_TZ).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        cached = _cached_image(db, student_id, direction, style)
        if cached is not None:
            return _with_image(cached)
        db.execute("DELETE FROM poster_generations WHERE started_at < ?", (day_start - 86400,))
        if db.execute(
            "SELECT 1 FROM poster_generations WHERE finished=0 AND started_at>=?",
            (now - POSTER_TIMEOUT_SECONDS - 20,),
        ).fetchone():
            return _layout("已有海报在生成，可以稍后重试。")
        today = db.execute(
            "SELECT count(*), count(CASE WHEN student_id=? THEN 1 END) FROM poster_generations WHERE started_at>=?",
            (student_id, day_start),
        ).fetchone()
        if today[0] >= daily_limit:
            return _layout("今日生图额度已用完，可以下载基础海报。")
        if today[1] >= 2 or db.execute(
            "SELECT 1 FROM poster_generations WHERE student_id=? AND started_at>?",
            (student_id, now - 60),
        ).fetchone():
            return _layout("生图次数已达上限，可以稍后重试或下载基础海报。")
        request_id = db.execute(
            "INSERT INTO poster_generations(student_id, started_at) VALUES(?,?)",
            (student_id, now),
        ).lastrowid

    try:
        image = await asyncio.wait_for(_request_illustration(direction, style, model), timeout=POSTER_TIMEOUT_SECONDS)
        with get_db() as db:
            db.execute(
                """INSERT INTO career_posters(student_id, direction, style, image) VALUES(?,?,?,?)
                ON CONFLICT(student_id) DO UPDATE
                SET direction=excluded.direction, style=excluded.style, image=excluded.image""",
                (student_id, direction, style, image),
            )
        return _with_image(image)
    except (httpx.TimeoutException, TimeoutError):
        return _layout("生图等待超时，可以稍后重试。")
    except httpx.HTTPStatusError as problem:
        logger.warning("Poster provider returned HTTP %s", problem.response.status_code)
        return _layout("生图服务暂不可用，可以下载基础海报。")
    except (httpx.RequestError, KeyError, IndexError, TypeError, ValueError,
            Image.DecompressionBombError, OSError) as problem:
        logger.warning("Poster provider request or image validation failed (%s)", type(problem).__name__)
        return _layout("暂未取得可用插画，可以下载基础海报。")
    finally:
        with get_db() as db:
            db.execute("UPDATE poster_generations SET finished=1 WHERE id=?", (request_id,))
