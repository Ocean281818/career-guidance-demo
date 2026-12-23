"""Verify assessment structure, history compatibility, authorization and grading."""

from __future__ import annotations

import sqlite3
import unittest
from contextlib import closing
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main
from app.assessment_bank import FOUNDATION, PAPERS, PUBLIC_BANK
from app.config import settings
from app.db import get_db
from app.security import AuthThrottle


class BankDesignTests(unittest.TestCase):
    def test_each_topic_has_two_distinct_complete_papers(self):
        self.assertEqual(len(PUBLIC_BANK), 12)
        self.assertEqual(set(FOUNDATION), set(PAPERS["application"]))
        questions = set()
        for paper, topics in PAPERS.items():
            for topic, items in topics.items():
                self.assertEqual(len(items), 4, (paper, topic))
                for text, options, answer, why, *practice in items:
                    self.assertNotIn(text, questions)
                    self.assertTrue(text and why)
                    self.assertEqual(len(set(options)), 3)
                    self.assertIn(answer, range(len(options)))
                    if paper == "application":
                        self.assertTrue(practice and practice[0])
                    questions.add(text)
        self.assertEqual(len(questions), 96)


class AssessmentBankAPITests(unittest.TestCase):
    def setUp(self):
        database = Path(self.enterContext(TemporaryDirectory())) / "legacy.sqlite3"
        # Simulate a deployed database whose original attempt table predates
        # paper IDs. Application startup must add the column without losing rows.
        with closing(sqlite3.connect(database)) as db, db:
            db.execute(
                """CREATE TABLE assessments (
                    id INTEGER PRIMARY KEY, student INTEGER NOT NULL,
                    topic TEXT NOT NULL, score INTEGER, total INTEGER, updated TEXT DEFAULT CURRENT_TIMESTAMP
                )"""
            )
            db.execute("INSERT INTO assessments VALUES (51, -1, 'Python', 3, 4, '2026-12-01')")
        self.enterContext(patch("app.db.database_path", return_value=database))
        self.enterContext(patch("app.main.settings", replace(settings, admin_username="bank-admin", admin_password="fixture-password")))
        self.enterContext(patch("app.main.auth_throttle", AuthThrottle()))
        self.client = self.enterContext(TestClient(main.app))
        self.admin = self.headers(self.client.post("/api/auth/login", json={
            "username": "bank-admin", "password": "fixture-password",
        }).json())

    @staticmethod
    def headers(account):
        return {"Authorization": "Bearer " + account["token"]}

    def member(self, username, role="student"):
        code = self.client.post("/api/admin/invites/generate", headers=self.admin, json={
            "count": 1, "role": role,
        }).json()["codes"][0]
        account = self.client.post("/api/auth/register", json={
            "username": username, "display_name": username, "password": "fixture-password", "invite_code": code,
        }).json()
        return account["user"]["id"], self.headers(account)

    def test_migration_keeps_old_score_and_legacy_post_contract(self):
        student_id, student = self.member("bank-student")
        with get_db() as db:
            old = db.execute("SELECT paper,score,total,updated FROM assessments WHERE id=51").fetchone()
            self.assertEqual(tuple(old), ("foundation", 3, 4, "2026-12-01"))
            db.execute("UPDATE assessments SET student=? WHERE id=51", (student_id,))
        legacy = self.client.post("/api/assess", headers=student, json={
            "topic": "Python", "answers": [1, 0, 2, 0],
        }).json()
        self.assertEqual(legacy["score"], 4)
        self.assertEqual(legacy["paper"], "foundation")
        history = self.client.get("/api/assess", headers=student).json()["history"]
        self.assertEqual([item["score"] for item in history], [4, 3])
        self.assertTrue(all(item["total"] == 4 and item["paper"] == "foundation" for item in history))

    def test_scores_requested_paper_without_exposing_keys_in_catalog(self):
        _, student = self.member("application-student")
        data = self.client.get("/api/assess", headers=student).json()
        options = data["bank"]["计算机视觉"]["papers"]["application"]
        self.assertEqual(len(options), 4)
        self.assertTrue(all(len(question) == 2 for question in options))
        self.assertEqual(data["topics"]["Python"], data["bank"]["Python"]["papers"]["foundation"])
        answers = [q[2] for q in PAPERS["application"]["计算机视觉"]]
        result = self.client.post("/api/assess", headers=student, json={
            "topic": "计算机视觉", "paper": "application", "answers": answers,
        }).json()
        self.assertEqual((result["score"], result["total"], result["paper"]), (4, 4, "application"))
        self.assertEqual([row["answer"] for row in result["feedback"]], answers)
        self.assertTrue(all("practice" in row and row["why"] for row in result["feedback"]))
        self.assertEqual(self.client.get("/api/assess", headers=student).json()["history"][0]["paper"], "application")

        _, other = self.member("second-student")
        self.assertEqual(self.client.get("/api/assess", headers=other).json()["history"], [])
        _, teacher = self.member("bank-teacher", "teacher")
        self.assertEqual(self.client.get("/api/assess", headers=teacher).status_code, 403)

    def test_unavailable_papers_out_of_range_and_invalid_answer_types_do_not_record(self):
        _, student = self.member("invalid-student")
        for change in [
            {"topic": "未知主题"}, {"paper": "unknown"}, {"answers": [0, 1, 2, 3]},
            {"answers": [0, -1, 2, 0]}, {"answers": [0, 1, 2]}, {"answers": [False, 1, 2, 0]},
        ]:
            payload = {"topic": "Python", "paper": "application", "answers": [0, 1, 2, 1], **change}
            self.assertEqual(self.client.post("/api/assess", headers=student, json=payload).status_code, 422)
        self.assertEqual(self.client.get("/api/assess", headers=student).json()["history"], [])
