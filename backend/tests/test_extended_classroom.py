"""Verify per-class sharing and the teaching model's aggregate-only input."""
from __future__ import annotations

import unittest
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app import main
from app.config import settings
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
