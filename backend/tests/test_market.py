from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import job_feeds, main
from app.config import settings
from app.db import get_db
from app.market import CHINA, public_market
from app.security import issue_token


class MarketSampleTests(TestCase):
    def setUp(self):
        database = Path(self.enterContext(TemporaryDirectory())) / "market.sqlite3"
        self.enterContext(patch("app.db.database_path", return_value=database))
        self.enterContext(patch("app.main.database_path", return_value=database))
        self.feed_settings = replace(
            settings, xiaozhaobao_feed_enabled=True, we_love_interns_enabled=True,
            zju_feed_enabled=True, greenhouse_boards="",
        )
        self.enterContext(patch("app.job_feeds.settings", self.feed_settings))
        self.client = self.enterContext(TestClient(main.app))
        self.now = datetime.now(CHINA)
        self.today = self.now.date()
        self.date = self.today.isoformat()
        with get_db() as db:
            db.execute("DELETE FROM jobs")
            self.student = db.execute(
                "INSERT INTO users(username, password_hash, role, display_name) VALUES(?,?,?,?)",
                ("market-student", "unused", "student", "匿名测试学生"),
            ).lastrowid
        self.headers = {"Authorization": "Bearer " + issue_token(self.student, "student")}

    def lead(self, number, **overrides):
        return {
            "id": f"xiaozhaobao:{number}",
            "title": f"招聘公告 {number}",
            "company": "测试企业",
            "source_name": "校招宝",
            "source_url": f"https://xiaozhaobao.com.cn/job/{number}?ref=api",
            "location": "上海市，杭州",
            "summary": "负责数据分析，使用 Python 和 Excel。",
            "published_at": self.date,
            "deadline": (self.today + timedelta(days=1)).isoformat(),
            "salary": "6000-8000元/月·13薪",
            "batch": "2027届",
            "observed": int(self.now.timestamp()),
            **overrides,
        }

    def cache(self, source, jobs):
        with get_db() as db:
            db.execute("INSERT INTO job_feed_cache(source, jobs_json) VALUES(?,?)", (source, json.dumps(jobs)))

    def market(self, **filters):
        response = self.client.get("/api/market", params=filters, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_current_public_samples_fill_the_dashboard_without_manual_verification(self):
        self.cache("xiaozhaobao", [self.lead(i) for i in range(1, 7)])
        data = self.market()
        self.assertEqual(data["sample_count"], 6)
        self.assertEqual(data["synced_count"], 6)
        self.assertEqual(data["categories"], {"internship": 0, "graduate": 6})
        self.assertEqual(data["cities"], [{"name": "上海", "count": 6}, {"name": "杭州", "count": 6}])
        self.assertIn({"name": "Python", "count": 6}, data["skill_mentions"])
        self.assertEqual(data["skills"], [])
        self.assertEqual(data["salaries"], [
            {"unit": "月薪", "count": 6, "median_low": 6000, "median_high": 8000},
        ])
        self.assertEqual(data["salary_disclosure_rate"], 100)
        self.assertEqual(data["sources"][0]["example_url"], "https://xiaozhaobao.com.cn/job/1?ref=api")
        self.assertIsNone(data["sources"][0]["last_verified_on"])
        self.assertEqual(sum(week["count"] for week in data["weeks"]), 6)
        self.assertEqual(data["supply_demand_status"], "insufficient_data")
        shanghai = self.market(days=7, city="上海", recruitment="graduate")
        self.assertEqual(shanghai["sample_count"], 6)
        self.assertEqual(set(shanghai["city_options"]), {"上海", "杭州"})
        self.assertEqual(self.market(city="杭州")["sample_count"], 6)
        self.assertEqual(self.market(city="北京")["sample_count"], 0)
        self.assertEqual(self.market(scope="verified")["sample_count"], 0)
        self.assertEqual(self.client.get("/api/market").status_code, 401)

    def test_expired_old_and_unapproved_samples_cannot_enter_the_current_window(self):
        now = int(self.now.timestamp())
        self.cache("xiaozhaobao", [
            self.lead(1, title="实习岗位", batch="实习"),
            self.lead(2, deadline=(self.today - timedelta(days=1)).isoformat()),
            self.lead(3, observed=now - job_feeds.CACHE_LIFETIME - 1),
            self.lead(4, published_at=(self.today + timedelta(days=1)).isoformat()),
            self.lead(5, published_at=(self.today - timedelta(days=35)).isoformat()),
        ])
        self.cache("university", [self.lead(6, title="校招来源未获市场展示许可")])
        self.cache("weloveinterns", [
            self.lead(7, title="嵌入式开发", company="", location="", published_at="", batch="开源实习", deadline="",
                      source_url="https://weloveinterns.org/positions/#K12"),
            self.lead(8, title="开源项目实习", company="", location="", published_at="", batch="开源实习", deadline="",
                      source_url="https://weloveinterns.org/positions/#K13"),
        ])
        internship = self.market(recruitment="internship")
        self.assertEqual(internship["sample_count"], 1)
        self.assertEqual(internship["undated_sources"], [{
            "name": "甲辰计划 · We Love Interns", "count": 2, "example_url": "https://weloveinterns.org/positions/#K12",
        }])
        self.assertEqual(self.market(days=90)["sample_count"], 2)
        self.assertEqual(self.market(recruitment="graduate")["sample_count"], 0)
        self.assertEqual(self.market(recruitment="graduate")["undated_sources"], [])
        with patch("app.job_feeds.settings", replace(self.feed_settings, xiaozhaobao_feed_enabled=False)):
            self.assertEqual(self.market()["sample_count"], 0)

    def test_public_duplicate_keeps_verified_evidence_and_excludes_pending_and_private_jobs(self):
        with get_db() as db:
            for number, kind, status, verified_at in (
                (1, "public", "open", self.date),
                (2, "public", "unverified", ""),
                (3, "user", "open", self.date),
                (4, "demo_template", "open", self.date),
            ):
                db.execute(
                    """INSERT INTO jobs (title, company, description, location, source_name, source_url,
                                         source_date, analysis_json, created_by, data_kind, verification_status, verified_at)
                       VALUES (?, '测试企业', '样本描述', '上海', '校招原站', ?, ?, ?, ?, ?, ?, ?)""",
                    (f"招聘公告 {number}", f"https://xiaozhaobao.com.cn/job/{number}?utm_campaign=test",
                     self.date, '{"required_skills":["Python"]}', self.student, kind, status, verified_at),
                )

        self.cache("xiaozhaobao", [self.lead(1), self.lead(5)])
        data = self.market()
        self.assertEqual(data["sample_count"], 2)
        self.assertEqual(data["synced_count"], 1)
        self.assertEqual(data["unverified_count"], 1)
        self.assertEqual(data["skills"], [{"name": "python", "count": 1, "rate": 100}])
        self.assertEqual({row["basis"] for row in data["sources"]}, {"verified", "synced"})
        with get_db() as db:
            # Class guidance continues to use only manually verified job requirements.
            self.assertEqual(public_market(db)["sample_count"], 1)
