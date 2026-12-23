from __future__ import annotations

import json
import unittest
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app import main
from app.config import settings
from app.db import get_db
from app.security import AuthThrottle


class ProfileInsightTests(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        db = folder / "test.sqlite3"
        self.enterContext(patch("app.db.database_path", return_value=db))
        self.enterContext(patch("app.main.settings", replace(settings, admin_username="test-admin", admin_password="test-password-123")))
        self.enterContext(patch("app.main.auth_throttle", AuthThrottle()))
        self.client = self.enterContext(TestClient(main.app))
        self.admin = self.login("test-admin")

    def login(self, username):
        body = self.client.post("/api/auth/login", json={"username": username, "password": "test-password-123"}).json()
        return {"Authorization": "Bearer " + body["token"]}

    def new_student(self):
        code = self.client.post("/api/admin/invites/generate", headers=self.admin, json={"count": 1, "role": "student"}).json()["codes"][0]
        response = self.client.post("/api/auth/register", json={
            "username": "test-student", "password": "test-password-123", "display_name": "学生", "invite_code": code,
        })
        self.assertEqual(response.status_code, 200)
        return response.json()["user"]["id"], {"Authorization": "Bearer " + response.json()["token"]}

    def test_empty_evidence_differs_from_a_zero_assessment(self):
        student_id, token = self.new_student()
        path = "/api/profile/insight"
        self.assertEqual(self.client.get(path).status_code, 401)
        self.assertEqual(self.client.get(path, headers=self.admin).status_code, 403)
        initial = self.client.get(path, headers=token).json()
        self.assertTrue(all(item["score"] is None for item in initial["dimensions"]))
        with get_db() as db:
            db.execute("INSERT INTO assessments(student,topic,score,total) VALUES (?, 'Python', 4, 4)", (student_id,))
            db.execute("INSERT INTO assessments(student,topic,score,total) VALUES (?, 'Python', 0, 4)", (student_id,))
        report = self.client.get(path, headers=token).json()
        dims = {item["key"]: item["score"] for item in report["dimensions"]}
        self.assertEqual(dims["assessment"], 0)
        self.assertIsNone(dims["skills"])
        self.assertEqual(len(report["assessments"]), 1)
        self.assertRegex(report["assessments"][0]["updated"], r"^\d{4}-\d{2}-\d{2}")

    def test_teacher_projection_excludes_raw_projects_and_interviews(self):
        student_id, token = self.new_student()
        self.client.put("/api/profile", headers=token, json={
            "skills": [{"name": "Python", "level": 4}],
            "projects": [{"name": "课程项目", "detail": "研究原文"}],
            "email": "secret@example.com",
        }).raise_for_status()
        with get_db() as db:
            insight = main.build_profile_insight(db, student_id, teacher=True)
        self.assertEqual(insight["skills"][0]["name"], "Python")
        self.assertNotIn("projects", insight)
        self.assertNotIn("actions", insight)
        self.assertNotIn("evidence_overview", insight)
        self.assertNotIn("interview", {d["key"] for d in insight["dimensions"]})
        self.assertNotIn("secret@example.com", str(insight))
        self.assertNotIn("研究原文", str(insight))

    def test_structured_profile_timestamp_is_not_sanitized_as_phone(self):
        student_id, token = self.new_student()
        self.client.put("/api/profile", headers=token, json={
            "skills": [{"name": "Python", "level": 4}],
            "projects": [],
        }).raise_for_status()
        with get_db() as db:
            db.execute(
                "UPDATE student_profiles SET updated_at=? WHERE user_id=?",
                ("2026-12-23 17:16:00", student_id),
            )
            insight = main.build_profile_insight(db, student_id)
        self.assertEqual(insight["profile_updated_at"], "2026-12-23 17:16:00")


    def test_student_actions_are_grounded_and_ranking_only_sends_codes(self):
        student_id, student = self.new_student()
        self.client.put("/api/profile", headers=student, json={
            "skills": [{"name": "Python", "level": 2}],
            "projects": [{"name": "私人项目", "detail": "private-material@example.com"}],
            "email": "secret@example.com",
        }).raise_for_status()
        with get_db() as db:
            db.execute("INSERT INTO assessments(student,topic,score,total) VALUES (?, 'Python', 2, 4)", (student_id,))
        report = self.client.get("/api/profile/insight", headers=student).json()
        self.assertEqual(report["evidence_overview"], {
            "self_rated": 1, "self_rated_independent": 0, "foundation_topics": 1,
            "application_topics": 0, "project_count": 1,
        })
        self.assertEqual(report["actions"][0]["id"], "review_quiz")
        self.assertIn("2/4", report["actions"][0]["evidence"])
        ids = [row["id"] for row in report["actions"]]
        path = "/api/profile/insight/priorities"
        self.assertEqual(self.client.post(path, headers=self.admin).status_code, 403)
        with patch.object(main.ai_service, "complete", AsyncMock(return_value=json.dumps({"order": ids[::-1]}))) as model:
            rank = self.client.post(path, headers=student).json()
            self.assertEqual(rank, {"mode": "ai", "order": ids[::-1]})
            payload = json.loads(model.await_args.args[1])
            self.assertEqual(payload, {"actions": ids})
        with patch.object(main.ai_service, "complete", AsyncMock(return_value='{"order":["invented_label"]}')):
            rank = self.client.post(path, headers=student).json()
            self.assertEqual(rank, {"mode": "rules", "order": ids})

    def test_application_results_do_not_change_foundation_average(self):
        student_id, student = self.new_student()
        with get_db() as db:
            if "paper" not in [row["name"] for row in db.execute("PRAGMA table_info(assessments)")]:
                db.execute("ALTER TABLE assessments ADD COLUMN paper TEXT NOT NULL DEFAULT 'foundation'")
            db.execute("""INSERT INTO assessments(student,topic,score,total,paper)
                       VALUES (?, 'SQL', 4, 4, 'foundation'), (?, 'SQL', 1, 4, 'application')""", (student_id, student_id))
        data = self.client.get("/api/profile/insight", headers=student).json()
        dimension = next(row for row in data["dimensions"] if row["key"] == "assessment")
        self.assertEqual(dimension["score"], 100)
        self.assertEqual(data["evidence_overview"]["application_topics"], 1)
        self.assertEqual(len(data["assessments"]), 2)
