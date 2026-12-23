from __future__ import annotations

import asyncio
import json
from dataclasses import replace
from datetime import date, datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs

import httpx
from fastapi.testclient import TestClient

from app import job_feeds, main
from app.config import settings
from app.db import get_db
from app.market import public_market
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


def _board_job(identifier=10, **overrides):
    return {
        "id": identifier,
        "title": "AI 技术实习",
        "location": {"name": "北京"},
        "absolute_url": f"https://job-boards.greenhouse.io/valid-board/jobs/{identifier}",
        "updated_at": "2027-04-09T23:45:00Z",
        "content": "&lt;p&gt;负责招聘样本分析，需要 Python。&lt;/p&gt;&lt;style&gt;隐藏样式&lt;/style&gt;联系 recruiter@example.org",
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
        self.enterContext(patch("app.job_feeds.settings", replace(
            settings, xiaozhaobao_feed_enabled=True, zju_feed_enabled=False, pku_feed_enabled=False,
            we_love_interns_enabled=False,
            greenhouse_boards="", greenhouse_publish_boards=""
        )))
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

    def board_refresh(self, handler, hours=0, *, boards="valid-board=同步测试企业", publish="valid-board"):
        configured = replace(settings, xiaozhaobao_feed_enabled=False,
                             zju_feed_enabled=False, pku_feed_enabled=False, we_love_interns_enabled=False,
                             greenhouse_boards=boards, greenhouse_publish_boards=publish)
        with patch("app.job_feeds.settings", configured), patch("app.job_feeds._timestamp", return_value=self.now + hours * 3600):
            return self.refresh(handler)

    def board_payload(self, request, *, job=None, listing=None, total=None, detail_status=200):
        self.assertEqual(request.url.host, "boards-api.greenhouse.io")
        job = _board_job() if job is None else job
        if request.url.path == "/v1/boards/valid-board/jobs":
            listing = [job] if listing is None else listing
            self.assertEqual(request.url.params.get("content"), "false")
            return httpx.Response(200, json={"jobs": listing, "meta": {"total": len(listing) if total is None else total}})
        self.assertEqual(request.url.path, f"/v1/boards/valid-board/jobs/{job['id']}")
        return httpx.Response(detail_status, json=job)

    def imported_job(self):
        with get_db() as db:
            record = db.execute("SELECT j.* FROM jobs j JOIN job_feed_imports i ON i.job_id=j.id").fetchone()
            return dict(record) if record else None

    def test_authenticated_lookup_uses_bounded_attributed_cache(self):
        def job_response(request):
            self.assertEqual(request.url.host, "xiaozhaobao.com.cn")
            self.assertEqual(request.url.params.get("size"), "50")
            self.assertEqual(request.url.params.get("sort"), "latest")
            self.assertIsNone(request.url.params.get("q"))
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

    def test_single_public_query_caches_up_to_fifty_leads(self):
        requests = []

        def response(request):
            requests.append(request)
            return httpx.Response(200, json={"results": [
                _job(i, position=f"岗位 {i}") for i in range(1, 56)
            ]})

        with patch("app.job_feeds._timestamp", return_value=self.now):
            state = self.refresh(response)
        self.assertEqual(len(requests), 1)
        self.assertEqual(state["sources"][0]["cached_jobs"], 50)
        self.assertEqual(len(state["jobs"]), 50)
        self.assertNotIn("xiaozhaobao:51", {job["id"] for job in state["jobs"]})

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
                             zju_feed_enabled=False, pku_feed_enabled=False, we_love_interns_enabled=False,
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

    def test_campus_feeds_require_opt_in_and_only_cache_attributed_leads(self):
        settings_without_sources = replace(settings, xiaozhaobao_feed_enabled=False,
                                           zju_feed_enabled=False, pku_feed_enabled=False, we_love_interns_enabled=False,
                                           greenhouse_boards="")
        with patch("app.job_feeds.settings", settings_without_sources):
            result = self.refresh(lambda _: self.fail("Disabled sources must not make requests"))
        self.assertEqual(result["jobs"], [])
        ids = {"university", "pku"}
        self.assertEqual({s["id"] for s in result["sources"] if s["mode"] == "link_only"} & ids, ids)

        calls = []
        def campus_payload(request):
            self.assertEqual(request.method, "POST")
            if request.url.host == "www.career.zju.edu.cn":
                self.assertEqual(str(request.url), job_feeds.ZJU_API)
                body = json.loads(request.content)
                self.assertEqual((body["current"], body["size"]), (1, 48))
                calls.append("university")
                row = {"zpxxbh": "1" * 32, "zwmc": "工程师", "dwmc": "示例研究所",
                       "fbsj": "2027-04-10 08:42:09", "zpxlmc": "本科及以上",
                       "gzddmc": "浙江省杭州市", "nrbqmc": "招聘邮箱 contact@example.org"}
                return httpx.Response(200, json={"code": 0, "result": {"records": [row, {**row, "zpxxbh": "bad&url=evil"}]}})
            self.assertEqual(str(request.url), job_feeds.PKU_API)
            params = parse_qs(request.content.decode())
            self.assertEqual((params["pageNo"], params["pageSize"]), (["1"], ["24"]))
            kind = params["positionType"][0]
            calls.append(kind)
            return httpx.Response(200, json={"state": 1, "object": {"list": [
                {"id": kind * 32, "title": "招聘公告 " + kind, "corporationName": "示例企业",
                 "startTime": "2027-04-09 08:30:54", "endTime": "2027-04-09 00:00:00",
                 "url": "https://invalid.example/not-a-job"}
            ]}})
        configured = replace(settings_without_sources, zju_feed_enabled=True, pku_feed_enabled=True)
        with patch("app.job_feeds.settings", configured), patch("app.job_feeds._timestamp", return_value=self.now):
            result = self.refresh(campus_payload)
        self.assertCountEqual(calls, ["university", "1", "2"])
        jobs = {item["id"]: item for item in result["jobs"]}
        self.assertEqual(len(jobs), 3)
        self.assertEqual(jobs["zju:" + "1" * 32]["education"], "本科及以上")
        self.assertEqual(jobs["zju:" + "1" * 32]["published_at"], "2027-04-10")
        self.assertEqual(jobs["zju:" + "1" * 32]["deadline"], "")
        self.assertEqual(jobs["pku:" + "1" * 32]["batch"], "校招")
        self.assertEqual(jobs["pku:" + "2" * 32]["batch"], "实习")
        self.assertEqual(jobs["pku:" + "2" * 32]["status"], "expired")
        self.assertNotIn("invalid.example", str(jobs))
        self.assertNotIn("contact@example.org", str(jobs))
        self.assertTrue(all(not s["market_eligible"] for s in result["sources"] if s["id"] in ids))
        with get_db() as db:
            self.assertFalse(db.execute("SELECT 1 FROM job_feed_imports").fetchone())

    def test_we_love_interns_filters_closed_cards_and_attributes_open_titles(self):
        configured = replace(settings, xiaozhaobao_feed_enabled=False, we_love_interns_enabled=True,
                             zju_feed_enabled=False, pku_feed_enabled=False, greenhouse_boards="")
        body = """
            <span class=tally-open>在招 1 个岗位</span>
            <article class=pos id=K183><h3>RT-Thread &amp; <strong>嵌入式实习</strong></h3>
            <p>正文和联系方式不应展示。contact@example.org</p></article>
            <article class=pos id=BJ18><h3>已满职位</h3><span class="pos-flag pos-flag-full">已满</span></article>
            <article class=pos id=K180><h3>示例岗位（暂停招聘）</h3></article>
            <article class=pos id=bad><h3>错误编号</h3></article>
        """
        def position_index(request):
            self.assertEqual(request.method, "GET")
            self.assertEqual(str(request.url), job_feeds.we_love_interns.INDEX_URL)
            return httpx.Response(200, text=body)

        with patch("app.job_feeds.settings", configured):
            with patch("app.job_feeds._timestamp", return_value=self.now):
                result = self.refresh(position_index)
            with patch("app.job_feeds._timestamp", return_value=self.now + job_feeds.CHECK_INTERVAL + 1):
                unavailable = self.refresh(lambda _: httpx.Response(200, text="<title>error page</title>"))
        self.assertEqual(len(result["jobs"]), 1)
        listing = result["jobs"][0]
        self.assertEqual(listing["id"], "weloveinterns:K183")
        self.assertEqual(listing["title"], "RT-Thread & 嵌入式实习")
        self.assertEqual(listing["source_url"], "https://weloveinterns.org/positions/#K183")
        self.assertEqual(listing["summary"], "")
        self.assertEqual(listing["published_at"], "")
        source = next(s for s in result["sources"] if s["id"] == "weloveinterns")
        self.assertEqual(source["license_name"], "CC BY-SA 4.0")
        self.assertEqual(source["license_url"], "https://creativecommons.org/licenses/by-sa/4.0/")
        self.assertEqual(source["status"], "ok")
        self.assertFalse(source["market_eligible"])
        self.assertEqual(unavailable["jobs"], result["jobs"])
        self.assertEqual(next(s for s in unavailable["sources"] if s["id"] == "weloveinterns")["status"], "unavailable")

    def test_only_two_explicit_permissions_publish_and_do_not_invent_publication_date(self):
        def listing_only(request):
            self.assertTrue(request.url.path.endswith("/jobs"))
            return self.board_payload(request)

        links = self.board_refresh(lambda _: self.fail("Publish permission alone cannot enable a source"), boards="")
        self.assertEqual(links["jobs"], [])
        cached = self.board_refresh(listing_only, publish="another-board")
        self.assertEqual(len(cached["jobs"]), 1)
        self.assertFalse(next(s for s in cached["sources"] if s["id"].startswith("greenhouse"))["market_eligible"])
        self.assertIsNone(self.imported_job())
        result = self.board_refresh(self.board_payload, hours=6)
        self.assertTrue(next(s for s in result["sources"] if s["id"].startswith("greenhouse"))["market_eligible"])
        job = self.imported_job()
        self.assertEqual(job["data_kind"], "public")
        self.assertEqual(job["source_date"], "")
        self.assertEqual(job["verification_status"], "unverified")
        self.assertEqual(job["description"], "负责招聘样本分析，需要 Python。\n联系 [联系方式]")
        self.assertNotIn("description", result["jobs"][0])

    def test_incremental_update_reuses_origin_link_and_preserves_references_and_archive(self):
        details = _board_job(first_published="2027-04-06T23:30:00Z")
        with get_db() as db:
            admin_id = db.execute("SELECT id FROM users WHERE role='admin'").fetchone()[0]
            existing_id = db.execute(
                """INSERT INTO jobs(title,company,description,source_url,created_by,data_kind,archived,analysis_json)
                   VALUES(?,?,?,?,?,'public',1,'{"required_skills":["SQL"]}')""",
                ("旧岗位", "同步测试企业", "手工登记的岗位内容。", details["absolute_url"], admin_id),
            ).lastrowid
            student_id = db.execute(
                "INSERT INTO users(username,password_hash,display_name,role) VALUES('feeds-linked','test','学生','student')"
            ).lastrowid
            db.execute("INSERT INTO targets VALUES(?,?)", (student_id, existing_id))
            db.execute("INSERT INTO bookmarks VALUES(?,?)", (student_id, existing_id))
            db.execute("INSERT INTO resumes(student_id,job_id,title) VALUES(?,?,'岗位简历')", (student_id, existing_id))

        self.board_refresh(lambda request: self.board_payload(request, job=details))
        imported = self.imported_job()
        self.assertEqual(imported["id"], existing_id)
        self.assertEqual(imported["source_date"], "2027-04-07")
        self.assertEqual(imported["archived"], 1)
        self.assertEqual(imported["analysis_json"], "{}")
        with get_db() as db:
            db.execute("UPDATE jobs SET analysis_json=?,verification_status='open',verified_at='2027-04-10' WHERE id=?",
                       ('{"required_skills":["Python"]}', existing_id))
        checked = self.imported_job()
        self.board_refresh(lambda request: self.board_payload(request, job={**details, "updated_at": "2027-04-10T11:00:00Z"}), hours=6)
        self.assertEqual(self.imported_job(), checked)

        details["title"] = "岗位标题已更新 · 实习"
        self.board_refresh(lambda request: self.board_payload(request, job=details), hours=12)
        rewritten = self.imported_job()
        self.assertEqual(rewritten["id"], existing_id)
        self.assertEqual(rewritten["revision"], checked["revision"] + 1)
        self.assertEqual(rewritten["verification_status"], "unverified")
        self.assertEqual(rewritten["verified_at"], "")
        self.assertEqual(rewritten["archived"], 1)
        self.assertEqual(rewritten["analysis_json"], "{}")
        with get_db() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM jobs WHERE source_url=?", (details["absolute_url"],)).fetchone()[0], 1)
            for table, field in (("targets", "job"), ("bookmarks", "job"), ("resumes", "job_id")):
                self.assertEqual(db.execute(f"SELECT {field} FROM {table}").fetchone()[0], existing_id)

    def test_only_confirmed_detail_close_blocks_recommendations_and_market_without_deleting(self):
        job = _board_job(first_published="2027-04-09")
        self.board_refresh(lambda request: self.board_payload(request, job=job))
        job_id = self.imported_job()["id"]
        with get_db() as db:
            teacher_id = db.execute(
                "INSERT INTO users(username,password_hash,display_name,role) VALUES('feeds-mentor','test','教师','teacher')"
            ).lastrowid
            student_id = db.execute(
                "INSERT INTO users(username,password_hash,display_name,role) VALUES('feeds-candidate','test','学生','student')"
            ).lastrowid
            db.execute("UPDATE jobs SET analysis_json=?,verification_status='open',verified_at='2027-04-10' WHERE id=?",
                       ('{"required_skills":["Python"]}', job_id))
            db.execute("INSERT INTO student_profiles(user_id, skills_json, extra_json) VALUES(?,?,?)",
                       (student_id, '[{"name":"Python","level":4}]', '{"discoverable":true}'))
            db.execute("INSERT INTO nominations(teacher_id,student_id,job_id) VALUES(?,?,?)", (teacher_id, student_id, job_id))
            resume_id = db.execute("INSERT INTO resumes(student_id,job_id,title) VALUES(?,?,'已授权简历')", (student_id, job_id)).lastrowid
            db.execute("INSERT INTO resume_shares(resume_id,teacher_id,job_id,resume_version) VALUES(?,?,?,1)",
                       (resume_id, teacher_id, job_id))

        teacher = {"Authorization": "Bearer " + issue_token(teacher_id, "teacher")}
        student = {"Authorization": "Bearer " + issue_token(student_id, "student")}
        recommendation = f"/api/teacher/recommendations?job_id={job_id}"
        self.assertEqual(len(self.client.get(recommendation, headers=teacher).json()), 1)
        self.assertEqual(len(self.client.get("/api/invitations", headers=student).json()), 1)

        self.board_refresh(lambda _: httpx.Response(503), hours=6)
        self.board_refresh(lambda r: self.board_payload(r, job=job, listing=[], total=1) if r.url.path.endswith("/jobs")
                           else self.fail("A truncated board index cannot trigger closure probes"), hours=12)
        self.board_refresh(lambda r: self.board_payload(r, job=job, listing=[], detail_status=503), hours=18)
        self.assertEqual(self.imported_job()["source_closed"], 0)
        self.board_refresh(lambda r: self.board_payload(r, job=job, listing=[]), hours=24)
        self.assertEqual(self.imported_job()["source_closed"], 0)
        self.board_refresh(lambda r: self.board_payload(r, job=job, listing=[], detail_status=410), hours=30)
        self.assertEqual(self.imported_job()["source_closed"], 1)
        self.assertEqual(self.imported_job()["verification_status"], "open")
        self.assertEqual(self.client.get(recommendation, headers=teacher).json(), [])
        self.assertEqual(self.client.get("/api/invitations", headers=student).json(), [])
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher,
                                         json={"job_id": job_id, "resume_ids": [resume_id]}).status_code, 403)
        with get_db() as db:
            self.assertEqual(db.execute("SELECT job_id FROM resumes WHERE id=?", (resume_id,)).fetchone()[0], job_id)
            sample = public_market(db, today=date(2027, 4, 10))
            self.assertNotIn("同步测试企业招聘官网", [source["name"] for source in sample["sources"]])

        self.board_refresh(lambda r: self.board_payload(r, job=job), hours=36)
        self.assertEqual(self.imported_job()["id"], job_id)
        self.assertEqual(self.imported_job()["source_closed"], 0)
        self.assertEqual(self.imported_job()["verification_status"], "open")
        self.assertEqual(len(self.client.get(recommendation, headers=teacher).json()), 1)
        with get_db() as db:
            sample = public_market(db, today=date(2027, 4, 10))
            self.assertIn("同步测试企业招聘官网", [source["name"] for source in sample["sources"]])
