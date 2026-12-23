"""Verify per-class sharing and the teaching model's aggregate-only input."""
from __future__ import annotations

import json
import unittest
from datetime import datetime
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app import main
from app.config import settings
from app.db import get_db
from app.market import CHINA
from app.security import AuthThrottle


class ExtendedClassroomTests(unittest.TestCase):
    def setUp(self):
        database = Path(self.enterContext(TemporaryDirectory())) / "class.sqlite3"
        self.enterContext(patch("app.db.database_path", return_value=database))
        self.enterContext(patch("app.main.settings", replace(settings, admin_username="fixture-admin", admin_password="fixture-password")))
        self.enterContext(patch("app.main.auth_throttle", AuthThrottle()))
        self.client = self.enterContext(TestClient(main.app))
        self.admin = self.auth(self.client.post("/api/auth/login", json={
            "username": "fixture-admin", "password": "fixture-password",
        }).json())

    @staticmethod
    def auth(account):
        return {"Authorization": "Bearer " + account["token"]}

    def user(self, role, n):
        code = self.client.post("/api/admin/invites/generate", headers=self.admin,
                                json={"count": 1, "role": role}).json()["codes"][0]
        account = self.client.post("/api/auth/register", json={
            "username": f"{role}-{n}", "display_name": f"测试成员{n}",
            "password": "fixture-password", "invite_code": code,
        }).json()
        return account["user"]["id"], self.auth(account)

    def enroll(self, teacher, student):
        code = self.client.post("/api/classes", headers=teacher, json={"name": "测试课程"}).json()["code"]
        self.client.post("/api/classes/join", headers=student, json={"name": code}).raise_for_status()
        return self.client.get("/api/classes", headers=teacher).json()[0]["id"], code

    def test_permission_stays_with_the_authorized_class_and_leave_revokes(self):
        _, teacher = self.user("teacher", 1)
        _, outsider = self.user("teacher", 2)
        student_id, student = self.user("student", 3)
        class_id, code = self.enroll(teacher, student)
        second, _ = self.enroll(outsider, student)
        url = f"/api/classes/{class_id}/students/{student_id}/profile"
        sharing = f"/api/classes/{class_id}/profile-sharing"
        self.client.put("/api/profile", headers=student, json={
            "phone": "13800000000", "email": "hidden@example.com",
            "projects": [{"name": "未授权项目", "detail": "项目私密原文"}],
            "skills": [{"name": "Python", "level": 2}],
        }).raise_for_status()
        self.client.post("/api/assess", headers=student, json={"topic": "Python", "answers": [1, 0, 2, 0]}).raise_for_status()
        self.assertEqual(self.client.get(url, headers=teacher).status_code, 404)
        self.assertEqual(self.client.put(sharing, headers=student, json={
            "enabled": True, "project_summary": "微信: student_id",
        }).status_code, 422)
        self.client.put(sharing, headers=student, json={"enabled": True, "project_summary": "测试公开摘要"}).raise_for_status()
        self.assertEqual(self.client.get(url, headers=outsider).status_code, 404)
        self.assertEqual(self.client.get(f"/api/classes/{second}/students/{student_id}/profile", headers=outsider).status_code, 404)
        self.assertEqual(self.client.get(url, headers=student).status_code, 403)
        self.assertEqual(self.client.get(url, headers=self.admin).status_code, 403)
        profile = self.client.get(url, headers=teacher).json()
        self.assertEqual(profile["project_summary"], "测试公开摘要")
        self.assertEqual(profile["assessments"][0]["score"], 4)
        for value in ("hidden@example.com", "13800000000", "项目私密原文", "未授权项目"):
            self.assertNotIn(value, str(profile))
        self.assertNotIn("answers", profile["assessments"][0])
        self.client.put(sharing, headers=student, json={"enabled": False}).raise_for_status()
        self.assertEqual(self.client.get(url, headers=teacher).status_code, 404)
        self.client.put(sharing, headers=student, json={"enabled": True}).raise_for_status()
        self.client.delete(f"/api/classes/{class_id}", headers=student).raise_for_status()
        self.assertEqual(self.client.get(url, headers=teacher).status_code, 404)
        self.client.post("/api/classes/join", headers=student, json={"name": code}).raise_for_status()
        self.assertEqual(self.client.get(url, headers=teacher).status_code, 404)

    def test_teaching_model_has_class_aggregates_and_public_skill_counts(self):
        _, teacher = self.user("teacher", 1)
        _, student = self.user("student", 2)
        class_id, _ = self.enroll(teacher, student)
        self.client.put("/api/profile", headers=student, json={
            "skills": [{"name": "Python", "level": 1}], "projects": [{"name": "隐私项目", "detail": "不公开"}],
        }).raise_for_status()
        self.client.put("/api/target/1", headers=student).raise_for_status()
        with patch.object(main.ai_service, "complete", new_callable=AsyncMock,
                          return_value='{"advice":"先完成分组短测。"}') as infer:
            answer = self.client.post(f"/api/classes/{class_id}/advice", headers=teacher)
        self.assertEqual(answer.json()["advice"], "先完成分组短测。")
        prompt = infer.await_args.args[1]
        for value in ("隐私项目", "测试成员2", "project_summary", "student_id", "answers"):
            self.assertNotIn(value, prompt)
        self.assertIn('"below":1', prompt)
        self.assertIn('"unknown":1', prompt)

    def test_learning_skills_are_opt_in_and_scoped_to_class(self):
        _, teacher = self.user("teacher", 31)
        _, outsider = self.user("teacher", 32)
        student_id, student = self.user("student", 33)
        _, classmate = self.user("student", 34)
        class_id, code = self.enroll(teacher, student)
        other_id, _ = self.enroll(outsider, student)
        path = f"/api/classes/{class_id}"
        self.client.post("/api/classes/join", headers=classmate, json={"name": code}).raise_for_status()

        catalog = self.client.get("/api/classes/learning-skills/catalog", headers=student)
        self.assertEqual(catalog.status_code, 200)
        self.assertEqual(catalog.json()["limit"], 6)
        self.assertEqual(self.client.get(path, headers=teacher).json()["learning_interests"]["respondents"], 0)
        self.assertEqual(self.client.put(path + "/learning-skills", headers=teacher, json={"skills": ["Python"]}).status_code, 403)
        self.assertEqual(self.client.put(path + "/learning-skills", headers=student, json={"skills": ["kept-private@example.com"]}).status_code, 422)
        self.assertEqual(self.client.put(path + "/learning-skills", headers=student, json={"skills": ["Python"] * 7}).status_code, 422)
        selected = self.client.put(path + "/learning-skills", headers=student, json={"skills": ["Python", "Python", "团队协作"]})
        self.assertEqual(selected.json()["skills"], ["Python", "团队协作"])
        self.client.put(path + "/learning-skills", headers=classmate, json={"skills": ["Python"]}).raise_for_status()
        self.assertEqual(self.client.get(path, headers=outsider).status_code, 404)
        self.assertEqual(self.client.get(f"/api/classes/{other_id}", headers=outsider).json()["learning_interests"]["respondents"], 0)
        stats = self.client.get(path, headers=teacher).json()
        self.assertEqual(stats["learning_interests"], {
            "respondents": 2, "skills": [{"name": "Python", "count": 2}, {"name": "团队协作", "count": 1}],
        })
        self.assertTrue(all("learning_skills" not in row and "learning_interests" not in row for row in stats["students"]))
        self.assertEqual(self.client.get(f"{path}/students/{student_id}/profile", headers=teacher).status_code, 404)
        mine = {row["id"]: row for row in self.client.get("/api/classes", headers=student).json()}
        self.assertEqual(mine[class_id]["learning_skills"], ["Python", "团队协作"])
        self.assertEqual(mine[other_id]["learning_skills"], [])

        self.client.put(path + "/learning-skills", headers=student, json={"skills": []}).raise_for_status()
        self.assertEqual(self.client.get(path, headers=teacher).json()["learning_interests"], {
            "respondents": 1, "skills": [{"name": "Python", "count": 1}],
        })
        self.client.delete(path, headers=classmate).raise_for_status()
        self.assertEqual(self.client.get(path, headers=teacher).json()["learning_interests"]["respondents"], 0)
        self.assertEqual(self.client.put(path + "/learning-skills", headers=classmate, json={"skills": ["Python"]}).status_code, 404)
        self.client.post("/api/classes/join", headers=classmate, json={"name": code}).raise_for_status()
        self.assertEqual(self.client.get(path, headers=teacher).json()["learning_interests"]["respondents"], 0)

    def test_class_market_separates_verified_skills_and_public_mentions(self):
        _, teacher = self.user("teacher", 41)
        _, outsider = self.user("teacher", 42)
        student_id, student = self.user("student", 43)
        class_id, _ = self.enroll(teacher, student)
        path = f"/api/classes/{class_id}"
        self.client.put(path + "/learning-skills", headers=student, json={"skills": ["Python", "SQL"]}).raise_for_status()
        today = datetime.now(CHINA)
        date = today.date().isoformat()
        with get_db() as db:
            db.execute(
                """INSERT INTO jobs (title, company, description, location, source_name, source_url,
                     source_date, analysis_json, created_by, data_kind, verification_status, verified_at)
                   VALUES ('视觉算法实习', '示例企业 A', '验证数据', '北京', '站内测试',
                     'https://example.com/job/a', ?, '{"required_skills":["Ｐｙｔｈｏｎ"]}', ?, 'public', 'open', ?)""",
                (date, student_id, date),
            )
            cached = [{
                "id": "xiaozhaobao:test-b", "title": "校招数据岗", "company": "示例企业 B", "location": "北京",
                "source_url": "https://xiaozhaobao.com.cn/job/test-b", "summary": "熟悉 Python 和 SQL。",
                "published_at": date, "deadline": "", "salary": "", "batch": "校招", "observed": int(today.timestamp()),
            }]
            db.execute("INSERT INTO job_feed_cache(source, jobs_json) VALUES('xiaozhaobao',?)",
                       (json.dumps(cached, ensure_ascii=False),))
        self.assertEqual(self.client.get(path + "/market", headers=outsider).status_code, 404)
        self.assertEqual(self.client.get(path + "/market", headers=student).status_code, 403)
        self.assertEqual(self.client.get(path + "/market?days=31", headers=teacher).status_code, 422)
        market = self.client.get(path + "/market?city=北京", headers=teacher).json()
        self.assertEqual((market["sample_count"], market["synced_count"]), (2, 1))
        self.assertEqual(market["supply_demand_status"], "insufficient_data")
        evidence = {row["name"]: row for row in market["comparison"]}
        self.assertEqual((evidence["Python"]["verified_required"], evidence["Python"]["synced_mentions"]), (1, 1))
        self.assertIsNone(evidence["SQL"]["verified_required"])
        self.assertEqual(evidence["SQL"]["synced_mentions"], 1)
        verified = self.client.get(path + "/market?scope=verified&city=北京", headers=teacher).json()
        self.assertEqual((verified["sample_count"], verified["synced_count"]), (1, 0))
        self.assertTrue(all(row["synced_mentions"] is None for row in verified["comparison"]))
        self.assertEqual(self.client.get(path + "/market?city=杭州", headers=teacher).json()["sample_count"], 0)
        with patch.object(main.ai_service, "complete", new_callable=AsyncMock, return_value=None) as infer:
            reply = self.client.post(path + "/advice?scope=verified&recruitment=internship&city=北京", headers=teacher)
        self.assertEqual(reply.status_code, 200, reply.text)
        self.assertIn("选修练习", reply.json()["advice"])
        prompt = infer.await_args.args[1]
        self.assertIn('"verified_count":1', prompt)
        self.assertIn('"learning_interests"', prompt)
        self.assertIn('"synced_count":0', prompt)
        self.assertNotIn("测试成员43", prompt)
