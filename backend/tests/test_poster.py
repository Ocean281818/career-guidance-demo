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
from fastapi.testclient import TestClient

from app import main, poster
from app.db import get_db, init_db
from app.security import issue_token


def sample_png(size: int | tuple[int, int] = 1024, format: str = "PNG") -> bytes:
    with BytesIO() as output:
        Image.new("RGB", (size, size) if isinstance(size, int) else size, "aliceblue").save(output, format=format)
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
            self.assertEqual(poster.saved_poster(1, "计算机视觉", "ocean"), first)
            self.assertEqual(poster.saved_poster(1, "计算机视觉", "city"), {"mode": "empty"})
            self.assertEqual(poster.saved_poster(2, "计算机视觉", "ocean"), {"mode": "empty"})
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
            img = sample_png((2048, 1365), "JPEG")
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
        self.assertEqual(sent["output_format"], "jpeg")
        normalized = base64.b64decode(result["image"].partition(",")[2])
        with Image.open(BytesIO(normalized)) as image:
            self.assertEqual((image.format, image.size), ("PNG", (1024, 683)))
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

    async def test_large_gateway_envelope_still_accepts_a_bounded_image(self):
        original_client = httpx.AsyncClient
        image = base64.b64encode(sample_png()).decode()
        # Some compatible gateways include large metadata alongside the image.
        payload = {"data": [{"b64_json": image}], "gateway_metadata": "x" * (5 * 1024 * 1024)}
        with patch.object(poster.httpx, "AsyncClient", side_effect=lambda **kwargs: original_client(
            **kwargs, transport=httpx.MockTransport(lambda _: httpx.Response(200, json=payload)),
        )):
            response = await poster.generate_poster(1, "", "ocean")
        self.assertEqual(response["mode"], "image")

    async def test_saved_endpoint_uses_only_authenticated_students_cache(self):
        with get_db() as db:
            db.execute("INSERT INTO career_posters VALUES(1, '', 'ocean', ?)", (sample_png(),))
        one = {"Authorization": "Bearer " + issue_token(1, "student")}
        two = {"Authorization": "Bearer " + issue_token(2, "student")}
        client = TestClient(main.app)
        self.assertEqual(client.get("/api/profile/poster").status_code, 401)
        own = client.get("/api/profile/poster?style=ocean", headers=one)
        self.assertEqual(own.json()["mode"], "image")
        self.assertEqual(client.get("/api/profile/poster?style=ocean", headers=two).json(), {"mode": "empty"})
        self.assertEqual(client.get("/api/profile/poster?style=city", headers=one).json(), {"mode": "empty"})
