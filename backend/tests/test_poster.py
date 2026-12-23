from __future__ import annotations

import asyncio
import base64
import json
import unittest
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

import httpx
from PIL import Image

from app import poster
from app.db import get_db, init_db


def sample_png(size: int | tuple[int, int] = 1024) -> bytes:
    with BytesIO() as output:
        Image.new("RGB", (size, size) if isinstance(size, int) else size, "aliceblue").save(output, format="PNG")
        return output.getvalue()


class PosterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch("app.db.database_path", return_value=directory / "poster.sqlite3"))
        self.enterContext(patch.dict("os.environ", {"POSTER_DAILY_LIMIT": "6", "SUB2API_IMAGE_MODEL": "gpt-image-2"}))
        self.enterContext(patch.object(
            poster,
            "settings",
            replace(poster.settings, sub2api_base_url=poster.PROVIDER_URL, sub2api_api_key="mock-poster-token"),
        ))
        self.enterContext(patch.object(poster.ai_service, "current_settings", return_value={"mode": "live"}))
        init_db()
        with get_db() as db:
            poster.init_poster_tables(db)
            db.executemany(
                "INSERT INTO users(id,username,role,display_name,password_hash) VALUES(?,?,'student','测试人物','mock')",
                [(1, "test-student-1"), (2, "test-student-2")],
            )

    async def test_same_style_and_direction_reuse_only_own_image(self):
        generated = sample_png()
        with patch.object(poster, "_request_illustration", new=AsyncMock(return_value=generated)) as send:
            first = await poster.generate_poster(1, "计算机视觉", "ocean")
            self.assertEqual(first["mode"], "image")
            second = await poster.generate_poster(1, "计算机视觉", "ocean")
            self.assertEqual(first, second)
            self.assertEqual(send.await_count, 1)

            # The total budget applies only to new images. Another student cannot use this cache entry.
            with patch.dict("os.environ", {"POSTER_DAILY_LIMIT": "1"}):
                limited = await poster.generate_poster(2, "计算机视觉", "ocean")
                self.assertEqual(limited["mode"], "layout")
                self.assertNotIn("image", limited)
                self.assertEqual(send.await_count, 1)

    async def test_error_retains_fallback_and_releases_generation_slot(self):
        entered = asyncio.Event()
        release = asyncio.Event()

        async def timeout(*args):
            entered.set()
            await release.wait()
            raise TimeoutError

        with patch.object(poster, "_request_illustration", new=AsyncMock(side_effect=timeout)) as send:
            pending = asyncio.create_task(poster.generate_poster(1, "", "minimal"))
            await asyncio.wait_for(entered.wait(), timeout=5)
            busy = await poster.generate_poster(2, "", "city")
            self.assertEqual(busy["mode"], "layout")
            self.assertEqual(send.await_count, 1)
            release.set()
            failure = await pending
            self.assertEqual(failure["mode"], "layout")
            self.assertIn("超时", failure["reason"])

        with patch.object(poster, "_request_illustration", new=AsyncMock(return_value=sample_png())) as send:
            fresh = await poster.generate_poster(2, "", "city")
            self.assertEqual(fresh["mode"], "image")
            self.assertEqual(send.await_count, 1)

    async def test_only_fixed_direction_and_style_leave_server(self):
        original_client = httpx.AsyncClient
        received = []

        def handle(request):
            received.append(request)
            img = sample_png((1536, 1024))
            return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(img).decode()}]})

        with patch.object(poster.httpx, "AsyncClient", side_effect=lambda **kwargs: original_client(
            **kwargs, transport=httpx.MockTransport(handle),
        )):
            result = await poster.generate_poster(1, "学生的自由文本备注", "ocean")
        self.assertEqual(result["mode"], "image")
        self.assertEqual(str(received[0].url), poster.PROVIDER_URL + "/images/generations")
        sent = json.loads(received[0].content)
        self.assertEqual(sent["model"], "gpt-image-2")
        self.assertEqual(sent["size"], "1024x1024")
        self.assertIn(poster.DEFAULT_DIRECTION, sent["prompt"])
        self.assertNotIn("学生的自由文本备注", sent["prompt"])
        self.assertNotIn("student_id", sent)

    async def test_wrong_dimensions_fall_back(self):
        original_client = httpx.AsyncClient
        image = base64.b64encode(sample_png(1)).decode()
        with patch.object(poster.httpx, "AsyncClient", side_effect=lambda **kwargs: original_client(
            **kwargs, transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"data": [{"b64_json": image}]})),
        )):
            response = await poster.generate_poster(1, "", "city")
        self.assertEqual(response["mode"], "layout")
        self.assertNotIn("image", response)
