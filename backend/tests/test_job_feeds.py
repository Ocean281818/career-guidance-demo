from __future__ import annotations

import asyncio
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app import job_feeds, main
from app.config import settings
from app.db import get_db
from app.security import AuthThrottle, issue_token


def _job(identifier, **overrides):
    return {
        "id": identifier,
        "url": f"https://xiaozhaobao.com.cn/job/{identifier}?ref=api&utm_source=api&utm_medium=ai_agent",
        "position": "算法实习生",
        "company": "测试招聘企业",
        "city": "上海",
        "batch": "实习",
        "publish_date": "2027-04-08",
        "deadline": "2027-06-01",
        "has_apply_entry": True,
        "summary": "公开岗位说明，需要 Python。联系 jobs@example.com",
        **overrides,
    }


class JobFeedTests(TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        database = directory / "career.sqlite3"
        self.enterContext(patch("app.db.database_path", return_value=database))
        self.enterContext(patch("app.main.database_path", return_value=database))
        self.enterContext(patch("app.main.settings", replace(
            settings, app_env="development", admin_username="feed-test-admin", admin_password="local-feed-password"
        )))
        self.enterContext(patch("app.job_feeds.settings", replace(settings, xiaozhaobao_feed_enabled=True, greenhouse_boards="")))
        self.enterContext(patch("app.main.auth_throttle", AuthThrottle()))
        self.client = self.enterContext(TestClient(main.app))
        auth = self.client.post("/api/auth/login", json={"username": "feed-test-admin", "password": "local-feed-password"})
        self.admin = {"Authorization": "Bearer " + auth.json()["token"]}
        self.now = int(datetime(2027, 4, 10, tzinfo=timezone.utc).timestamp())

    def refresh(self, handler, force=False):
        async_client = httpx.AsyncClient
        options = {"transport": httpx.MockTransport(handler)}
        with patch("app.job_feeds.httpx.AsyncClient", side_effect=lambda **kw: async_client(**options, **kw)):
            return asyncio.run(job_feeds.refresh_job_feeds(force=force))

    def test_authenticated_lookup_uses_bounded_attributed_cache(self):
        def job_response(request):
            self.assertEqual(request.url.host, "xiaozhaobao.com.cn")
            self.assertEqual(request.url.params.get("size"), "12")
            self.assertIsNone(request.url.params.get("page"))
            return httpx.Response(200, json={"results": [
                _job(1), _job(2), _job(3, city="北京"),
                _job(4, url="https://bad.example/job/4?ref=api"),
                _job(5, position="旧岗位", deadline="2027-04-09"),
            ]})
        with patch("app.job_feeds._timestamp", return_value=self.now):
            state = self.refresh(job_response)
            blocked = self.refresh(lambda _: self.fail("Fresh cache must not trigger a network request"), force=True)
            self.assertEqual(state, blocked)
            fetched = self.client.get("/api/jobs/sources", headers=self.admin)
            self.assertEqual(fetched.status_code, 200, fetched.text)
            self.assertEqual(fetched.json(), state)
        self.assertEqual(state["sources"][0]["status"], "ok")
        self.assertFalse(state["sources"][0]["market_eligible"])
        jobs = {item["id"]: item for item in state["jobs"]}
        self.assertEqual(set(jobs), {"xiaozhaobao:1", "xiaozhaobao:3", "xiaozhaobao:5"})
        self.assertEqual(len(jobs["xiaozhaobao:1"]["references"]), 2)
        self.assertEqual(jobs["xiaozhaobao:1"]["source_url"], _job(1)["url"])
        self.assertEqual(jobs["xiaozhaobao:1"]["status"], "source_listed")
        self.assertEqual(jobs["xiaozhaobao:5"]["status"], "expired")
        self.assertNotIn("jobs@example.com", str(jobs))
        with get_db() as db:
            self.assertIsNone(db.execute("SELECT 1 FROM jobs WHERE company=?", ("测试招聘企业",)).fetchone())
        self.assertEqual(self.client.get("/api/jobs/sources").status_code, 401)

    def test_rate_limit_retains_last_success_and_honors_retry_after(self):
        with patch("app.job_feeds._timestamp", return_value=self.now):
            initial = self.refresh(lambda _: httpx.Response(200, json={"results": [_job(1)]}))
        with patch("app.job_feeds._timestamp", return_value=self.now + job_feeds.CHECK_INTERVAL + 1):
            calls = []
            def limited(request):
                calls.append(request)
                return httpx.Response(429, headers={"Retry-After": "1800"})
            limited_result = self.refresh(limited)
            blocked = self.refresh(lambda _: self.fail("Retry-After must prevent a repeated request"), force=True)
            self.assertEqual(len(calls), 1)
            self.assertEqual(limited_result, blocked)
        self.assertEqual(initial["refreshed_at"], limited_result["refreshed_at"])
        self.assertEqual(initial["jobs"], limited_result["jobs"])
        source = limited_result["sources"][0]
        self.assertEqual(source["status"], "rate_limited")
        self.assertIsNotNone(source["next_retry_at"])

    def test_admin_sync_permission_and_configured_company_board(self):
        with get_db() as db:
            teacher_id = db.execute(
                "INSERT INTO users(username,password_hash,display_name,role) VALUES(?,?,?,?)",
                ("feeds-teacher", "test", "测试教师", "teacher"),
            ).lastrowid
        teacher = {"Authorization": "Bearer " + issue_token(teacher_id, "teacher")}
        self.assertEqual(self.client.post("/api/admin/job-sync", headers=teacher).status_code, 403)
        self.assertEqual(self.client.get("/api/jobs/sources", headers=teacher).status_code, 200)

        configured = replace(settings, xiaozhaobao_feed_enabled=False,
                             greenhouse_boards="valid-board=已授权示例企业,https://invalid.example=示例")
        def company_payload(request):
            self.assertEqual(request.url.host, "boards-api.greenhouse.io")
            self.assertEqual(request.url.path, "/v1/boards/valid-board/jobs")
            self.assertEqual(request.url.params.get("content"), "false")
            return httpx.Response(200, json={"jobs": [{"id": 10, "title": "技术实习", "location": {"name": "北京"}}]})
        with patch("app.job_feeds.settings", configured), patch("app.job_feeds._timestamp", return_value=self.now):
            result = self.refresh(company_payload)
        self.assertEqual(result["sources"][0]["status"], "link_only")
        self.assertEqual(result["jobs"][0]["source_url"], "https://job-boards.greenhouse.io/valid-board/jobs/10")
