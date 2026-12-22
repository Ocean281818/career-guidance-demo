from __future__ import annotations

import unittest
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import main
from app.config import settings
from app.security import AuthThrottle


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        database = Path(folder) / "test.sqlite3"
        self.enterContext(patch("app.db.database_path", return_value=database))
        self.enterContext(patch("app.main.database_path", return_value=database))
        self.enterContext(patch("app.main.settings", replace(settings, admin_username="test-admin", admin_password="temporary-test-password")))
        self.enterContext(patch("app.main.auth_throttle", AuthThrottle()))
        self.ai_analyze = self.enterContext(patch.object(main.ai_service, "analyze_job", new_callable=AsyncMock,
            return_value={
                "required_skills": ["Python", "SQL"],
                "days_per_week": 4, "minimum_months": 3, "summary": "测试条件",
            }))
        self.ai_resume = self.enterContext(patch.object(main.ai_service, "generate_resume", new_callable=AsyncMock,
            return_value={
                "headline": "开发实习生", "summary": "学习编程",
                "skills": ["Python", "虚构技能"],
                "projects": [{"name": "课程项目", "detail": "完成应用"}],
                "education": {"school": "虚构学校", "major": "虚构专业", "grade": ""},
            }))
        self.ai_turn = self.enterContext(patch.object(main.ai_service, "interview_turn", new_callable=AsyncMock,
            return_value={"question": "请介绍课程项目。", "focus": "项目"}))
        self.ai_report = self.enterContext(patch.object(main.ai_service, "interview_report", new_callable=AsyncMock,
            return_value={"score": 80, "strengths": ["表达清楚"], "weaknesses": ["缺乏细节"], "suggestions": ["举例说明"]}))
        self.client = self.enterContext(TestClient(main.app))
        response = self.client.post("/api/auth/login", json={"username": "test-admin", "password": "temporary-test-password"})
        self.assertEqual(response.status_code, 200, response.text)
        self.admin = self.headers(response)

    @staticmethod
    def headers(response):
        return {"Authorization": "Bearer " + response.json()["token"]}

    def account(self, role, index):
        generated = self.client.post("/api/admin/invites/generate", headers=self.admin, json={"count": 1, "role": role})
        self.assertEqual(generated.status_code, 200, generated.text)
        code = generated.json()["codes"][0]
        registration = {"username": f"{role}-{index}", "password": "demo-password-123", "display_name": f"测试{index}", "invite_code": code}
        response = self.client.post("/api/auth/register", json=registration)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["user"]["role"], role)
        used_again = self.client.post("/api/auth/register", json={**registration, "username": f"duplicate-{role}-{index}"})
        self.assertEqual(used_again.status_code, 400, used_again.text)
        return response.json()["user"]["id"], self.headers(response)

    def test_authorized_teacher_download_and_version_revocation(self):
        teacher_id, teacher = self.account("teacher", 1)
        _, uninvited = self.account("teacher", 2)
        _, student = self.account("student", 3)
        profile = {
            "major": "人工智能", "grade": "大三", "email": "private@example.com", "phone": "13812345678",
            "skills": [{"name": "Python", "level": 3}], "projects": [{"name": "课程项目", "detail": "完成应用"}],
            "availability": {"days_per_week": 3, "months": 3},
        }
        self.assertEqual(self.client.put("/api/profile", headers=student, json=profile).status_code, 200)
        job = self.client.post("/api/jobs", headers=teacher, json={
            "title": "开发实习生", "description": "需要 Python，每周至少四天。联系 job@example.com",
        })
        self.assertEqual(job.status_code, 200, job.text)
        job_id = job.json()["id"]
        self.assertNotIn("job@example.com", self.ai_analyze.await_args.args[0])
        match = self.client.get(f"/api/jobs/{job_id}/match", headers=student).json()
        self.assertEqual(match["time_status"], "ineligible")
        resume = self.client.post("/api/resumes/generate", headers=student, json={"job_id": job_id}).json()
        resume_id, version = resume["id"], resume["version"]
        self.assertNotIn("email", self.ai_resume.await_args.args[0])
        self.assertNotIn("phone", self.ai_resume.await_args.args[0])
        self.assertEqual(resume["content"]["skills"], ["Python"])
        self.assertEqual(resume["content"]["education"]["major"], "人工智能")
        self.assertEqual(self.client.put(f"/api/resumes/{resume_id}", headers=teacher, json={"title": "违规改写"}).status_code, 403)
        self.assertEqual(self.client.get(f"/api/resumes/{resume_id}/pdf", headers=teacher).status_code, 403)
        share_body = {"teacher_id": teacher_id, "version": version}
        self.assertEqual(self.client.post(f"/api/resumes/{resume_id}/share", headers=student, json=share_body).status_code, 200)

        recommendation_path = f"/api/teacher/recommendations?job_id={job_id}"
        zip_body = {"job_id": job_id, "resume_ids": [resume_id]}
        self.assertEqual(self.client.get(recommendation_path, headers=teacher).json(), [])
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body).status_code, 403)

        profile["availability"]["days_per_week"] = 4
        self.client.put("/api/profile", headers=student, json=profile)
        recommendations = self.client.get(recommendation_path, headers=teacher).json()
        self.assertEqual(len(recommendations), 1)
        self.assertEqual(recommendations[0]["resume_id"], resume_id)
        self.assertEqual(self.client.get(recommendation_path, headers=uninvited).json(), [])
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=uninvited, json=zip_body).status_code, 403)
        archive_response = self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body)
        self.assertEqual(archive_response.status_code, 200, archive_response.text if archive_response.status_code != 200 else "")
        with ZipFile(BytesIO(archive_response.content)) as archive:
            self.assertTrue(archive.read(f"resume-{resume_id}.pdf").startswith(b"%PDF"))

        updated = self.client.put(f"/api/resumes/{resume_id}", headers=student, json={"title": "我的新版本", "version": version}).json()
        self.assertEqual(updated["version"], version + 1)
        self.assertEqual(self.client.get(recommendation_path, headers=teacher).json(), [])
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body).status_code, 403)

    def test_five_round_interview_restoration_and_finish(self):
        _, student = self.account("student", 1)
        interview = self.client.post("/api/interviews", headers=student, json={})
        self.assertEqual(interview.status_code, 200, interview.text)
        interview_id = interview.json()["id"]
        for round_number in range(1, 6):
            response = self.client.post(f"/api/interviews/{interview_id}/turn", headers=student,
                json={"answer": f"第 {round_number} 题的回答。", "round": round_number})
            self.assertEqual(response.status_code, 200, response.text)
            if round_number == 1:
                replay = self.client.post(f"/api/interviews/{interview_id}/turn", headers=student, json={"answer": "重复回答", "round": 1})
                self.assertEqual(replay.status_code, 409)
        restored = self.client.get(f"/api/interviews/{interview_id}", headers=student).json()
        self.assertEqual(restored["status"], "awaiting_report")
        self.assertEqual(len(restored["messages"]), 10)
        finished = self.client.post(f"/api/interviews/{interview_id}/finish", headers=student)
        self.assertEqual(finished.status_code, 200, finished.text)
        self.assertEqual(finished.json()["report"]["score"], 80)
        repeated = self.client.post(f"/api/interviews/{interview_id}/finish", headers=student)
        self.assertEqual(repeated.json(), finished.json())
        self.assertEqual(self.ai_report.await_count, 1)
        rejected = self.client.post(f"/api/interviews/{interview_id}/turn", headers=student, json={"answer": "结束后的回答"})
        self.assertEqual(rejected.status_code, 409)

    def test_job_original_saved_when_model_fails(self):
        self.ai_analyze.side_effect = HTTPException(status_code=503, detail="模型暂不可用")
        response = self.client.post("/api/jobs", headers=self.admin, json={"title": "尚未分析的岗位", "description": "这一条原文应该在模型故障时继续保留"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["analysis_error"], "模型暂不可用")
        self.assertEqual(response.json()["analysis"], {})
        retried = self.client.post(f"/api/jobs/{response.json()['id']}/analyze", headers=self.admin)
        self.assertEqual(retried.status_code, 503)


if __name__ == "__main__":
    unittest.main()
