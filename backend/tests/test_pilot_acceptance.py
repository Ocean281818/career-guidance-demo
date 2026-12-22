"""Exercise pilot workflows with synthetic accounts and an isolated temporary database."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier, Event
from unittest import TestCase
from unittest.mock import AsyncMock, patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from app import main
from app.config import settings
from app.security import AuthThrottle


class PilotAcceptanceTests(TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory(prefix="career-pilot-")))
        database = folder / "synthetic.sqlite3"
        fixture_settings = replace(
            settings,
            app_env="development",
            admin_username="synthetic-pilot-admin",
            admin_password="synthetic-pilot-admin-password",
            app_secret="local-synthetic-pilot-secret",
            sub2api_api_key="",
        )
        for module in ("db", "main"):
            self.enterContext(patch(f"app.{module}.database_path", return_value=database))
        for module in ("config", "main", "security"):
            self.enterContext(patch(f"app.{module}.settings", fixture_settings))
        self.enterContext(patch.object(main, "auth_throttle", AuthThrottle()))
        self.enterContext(
            patch.object(main.ai_service, "complete", new=AsyncMock(side_effect=AssertionError("Unexpected AI call")))
        )
        self.client = self.enterContext(TestClient(main.app))
        login = self.client.post(
            "/api/auth/login",
            json={"username": fixture_settings.admin_username, "password": fixture_settings.admin_password},
        )
        self.assertEqual(login.status_code, 200)
        self.admin = self.auth(login.json())

    @staticmethod
    def auth(result):
        return {"Authorization": f"Bearer {result['token']}"}

    def codes(self, role, count=1, expires_at=None):
        response = self.client.post(
            "/api/admin/invites/generate",
            headers=self.admin,
            json={"role": role, "count": count, "expires_at": expires_at},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], role)
        self.assertEqual(response.json()["count"], count)
        return response.json()["codes"]

    def register(self, suffix, code, **extra):
        return self.client.post(
            "/api/auth/register",
            json={
                "username": f"synthetic-pilot-{suffix}",
                "display_name": f"合成试用账号 {suffix}",
                "password": "synthetic-pilot-user-password",
                "invite_code": code,
                **extra,
            },
        )

    def account(self, role, suffix):
        response = self.register(suffix, self.codes(role)[0])
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["user"]["role"], role)
        return result["user"]["id"], self.auth(result)

    def test_fifty_role_bound_invites(self):
        cohort = {"student": 40, "teacher": 5, "alumni": 5}
        issued = {role: self.codes(role, count) for role, count in cohort.items()}
        self.assertEqual(len({code for codes in issued.values() for code in codes}), 50)
        cohort_invites = [
            (role, index, code)
            for role, codes in issued.items()
            for index, code in enumerate(codes, 1)
        ]

        def enroll(invite):
            role, index, code = invite
            response = self.register(f"{role}-{index:02d}", code)
            self.assertEqual(response.status_code, 200, f"Registration failed for {role} {index}")
            result = response.json()
            session = self.client.get("/api/auth/me", headers=self.auth(result))
            self.assertEqual(session.status_code, 200)
            self.assertEqual(session.json()["role"], role)
            self.assertEqual(session.json()["id"], result["user"]["id"])
            return session.json()

        # The agreed pilot covers 50 accounts with up to three concurrent workflows.
        with ThreadPoolExecutor(max_workers=3) as pool:
            people = list(pool.map(enroll, cohort_invites, timeout=60))

        self.assertEqual(len({person["id"] for person in people}), 50)
        self.assertEqual(Counter(person["role"] for person in people), Counter(cohort))
        for role, codes in issued.items():
            self.assertEqual(self.register(f"replay-{role}", codes[0]).status_code, 400)

        ledger = self.client.get("/api/admin/invites", headers=self.admin)
        self.assertEqual(ledger.status_code, 200)
        self.assertEqual(len(ledger.json()), 50)
        self.assertEqual(Counter(row["role"] for row in ledger.json() if row["status"] == "used"), Counter(cohort))
        self.assertEqual(len({row["used_by_username"] for row in ledger.json() if row["status"] == "used"}), 50)
        self.assertTrue(all("code" not in row and "code_hash" not in row for row in ledger.json()))

    def test_invite_admin_permission_and_duplicate_username(self):
        invite_path = "/api/admin/invites/generate"
        invite_request = {"role": "teacher", "count": 1}
        self.assertEqual(self.client.post(invite_path, json=invite_request).status_code, 401)

        student_code, remaining_code = self.codes("student", 2)
        attempted_role_change = self.register("duplicate-name", student_code, role="teacher")
        self.assertEqual(attempted_role_change.status_code, 200)
        self.assertEqual(attempted_role_change.json()["user"]["role"], "student")
        student = self.auth(attempted_role_change.json())
        self.assertEqual(self.client.post(invite_path, json=invite_request, headers=student).status_code, 403)
        self.assertEqual(self.client.get("/api/admin/invites", headers=student).status_code, 403)

        self.assertEqual(self.register("duplicate-name", remaining_code).status_code, 409)
        self.assertEqual(self.register("unique-name", remaining_code).status_code, 200)

    def test_expired_disabled_and_concurrent_reuse(self):
        expiry = datetime.now(timezone.utc) + timedelta(days=1)
        expired = self.codes("student", expires_at=expiry.isoformat())[0]
        # Advance the application clock, leaving token and rate-limiter clocks untouched.
        with patch("app.main.datetime", wraps=datetime) as clock:
            clock.now.return_value = expiry + timedelta(seconds=1)
            self.assertEqual(self.register("expired", expired).status_code, 400)
            ledger = self.client.get("/api/admin/invites", headers=self.admin).json()
            self.assertEqual([row["status"] for row in ledger], ["expired"])

        disabled = self.codes("alumni")[0]
        ledger = self.client.get("/api/admin/invites", headers=self.admin).json()
        row = next(row for row in ledger if row["role"] == "alumni")
        response = self.client.post(f"/api/admin/invites/{row['id']}/disable", headers=self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.register("disabled", disabled).status_code, 400)

        shared_code = self.codes("teacher")[0]
        start = Barrier(2, timeout=10)

        def claim(suffix):
            start.wait()
            return self.register(suffix, shared_code).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            claims = [pool.submit(claim, f"claim-{index}") for index in range(2)]
            self.assertEqual(sorted(claim.result(timeout=15) for claim in claims), [200, 400])
        self.assertEqual(self.register("used-again", shared_code).status_code, 400)

        people = self.client.get("/api/admin/users", headers=self.admin)
        self.assertEqual(people.status_code, 200)
        self.assertEqual(Counter(row["role"] for row in people.json()), Counter({"admin": 1, "teacher": 1}))

    def test_three_roles_complete_core_paths_concurrently(self):
        student_id, student = self.account("student", "mixed-student")
        teacher_id, teacher = self.account("teacher", "mixed-teacher")
        _, alumni = self.account("alumni", "mixed-alumni")
        self.enterContext(
            patch.object(
                main.ai_service,
                "analyze_job",
                new=AsyncMock(
                    return_value={
                        "required_skills": ["Python", "SQL"],
                        "levels": {"Python": 3, "SQL": 3},
                        "days_per_week": 4,
                        "minimum_months": 3,
                        "summary": "合成验收岗位分析",
                    }
                ),
            )
        )
        self.enterContext(
            patch.object(
                main.ai_service,
                "generate_resume",
                new=AsyncMock(
                    return_value={
                        "headline": "合成岗位简历",
                        "summary": "用 Python 和 SQL 完成课程数据整理。",
                        "skills": ["Python", "SQL"],
                        "projects": [{"name": "合成课程项目", "detail": "整理字段、验证结果并写说明。"}],
                    }
                ),
            )
        )
        self.enterContext(
            patch.object(
                main.ai_service,
                "interview_turn",
                new=AsyncMock(return_value={"question": "请说明项目结果如何验证。", "focus": "工程实践"}),
            )
        )
        self.enterContext(
            patch.object(
                main.ai_service,
                "interview_report",
                new=AsyncMock(
                    return_value={
                        "score": 80,
                        "strengths": ["给出了验证步骤"],
                        "weaknesses": ["可以补充失败用例"],
                        "suggestions": ["说明如何定位一次异常"],
                    }
                ),
            )
        )

        async def fixture_audio(_question):
            yield b"\x00\x00" * 160

        self.enterContext(patch("app.speech.enabled", return_value=True))
        self.enterContext(patch("app.speech.synthesize", side_effect=fixture_audio))

        description = "使用 Python 和 SQL 完成数据清洗，每周至少四天，连续实习三个月。"
        posting = self.client.post(
            "/api/jobs",
            headers=teacher,
            json={"title": "合成岗位 · 数据实习", "company": "合成示例单位", "description": description},
        )
        self.assertEqual(posting.status_code, 200)
        job_id = posting.json()["id"]
        start = Barrier(3, timeout=10)
        profile_saved = Event()
        invitation_sent = Event()
        resume_shared = Event()

        def student_flow():
            start.wait()
            profile = self.client.put(
                "/api/profile",
                headers=student,
                json={
                    "grade": "大二",
                    "skills": [{"name": "Python", "level": 3}, {"name": "SQL", "level": 3}],
                    "projects": [{"name": "合成课程项目", "detail": "用 Python 和 SQL 检查数据一致性。"}],
                    "availability": {"days_per_week": 4, "months": 3},
                    "extra": {"discoverable": True},
                },
            )
            self.assertEqual(profile.status_code, 200)
            profile_saved.set()
            self.assertEqual(self.client.put(f"/api/target/{job_id}", headers=student).status_code, 200)
            self.assertTrue(invitation_sent.wait(timeout=10), "Teacher invitation timed out")
            invitations = self.client.get("/api/invitations", headers=student).json()
            self.assertEqual([(item["teacher_id"], item["job_id"]) for item in invitations], [(teacher_id, job_id)])

            draft = self.client.post("/api/resumes/generate", headers=student, json={"job_id": job_id})
            self.assertEqual(draft.status_code, 200)
            resume = draft.json()
            resume_id = resume["id"]
            update = self.client.put(
                f"/api/resumes/{resume_id}",
                headers=student,
                json={"version": resume["version"], "title": "编辑后的合成岗位简历"},
            )
            self.assertEqual(update.status_code, 200)
            share = self.client.post(
                f"/api/resumes/{resume_id}/share",
                headers=student,
                json={"teacher_id": teacher_id, "version": update.json()["version"]},
            )
            self.assertEqual(share.status_code, 200)
            resume_shared.set()

            interview = self.client.post(
                "/api/interviews", headers=student, json={"job_id": job_id, "resume_id": resume_id}
            )
            self.assertEqual(interview.status_code, 200)
            interview_id = interview.json()["id"]
            with self.client.websocket_connect(
                f"/api/interviews/{interview_id}/voice", headers={"origin": settings.cors_origins[0]}
            ) as socket:
                socket.send_text(student["Authorization"].removeprefix("Bearer "))
                self.assertEqual(socket.receive_json()["event"], "ready")
                socket.send_text("play")
                self.assertEqual(socket.receive_json()["event"], "playing")
                self.assertGreater(len(socket.receive_bytes()), 4)
                self.assertEqual(socket.receive_json()["event"], "played")
            for round_number in range(1, interview.json()["max_rounds"] + 1):
                turn = self.client.post(
                    f"/api/interviews/{interview_id}/turn",
                    headers=student,
                    json={"answer": "我保留了异常样本，重新运行并对照结果。", "round": round_number},
                )
                self.assertEqual(turn.status_code, 200)
            report = self.client.post(f"/api/interviews/{interview_id}/finish", headers=student)
            self.assertEqual(report.status_code, 200)
            self.assertEqual(report.json()["report"]["score"], 80)
            return resume_id

        def teacher_flow():
            start.wait()
            self.assertEqual(self.client.get("/api/jobs", headers=teacher).status_code, 200)
            self.assertTrue(profile_saved.wait(timeout=10), "Student profile timed out")
            path = f"/api/teacher/candidates/{job_id}"
            result = self.client.get(path, headers=teacher)
            self.assertEqual(result.status_code, 200)
            self.assertEqual([row["student_id"] for row in result.json()], [student_id])
            self.assertEqual(self.client.post(f"{path}/{student_id}", headers=teacher).status_code, 200)
            invitation_sent.set()
            self.assertTrue(resume_shared.wait(timeout=10), "Student authorization timed out")
            recommended = self.client.get(f"/api/teacher/recommendations?job_id={job_id}", headers=teacher)
            self.assertEqual(recommended.status_code, 200)
            resume_ids = [row["resume_id"] for row in recommended.json()]
            self.assertEqual(len(resume_ids), 1)
            exported = self.client.post(
                "/api/teacher/resumes/zip", headers=teacher, json={"job_id": job_id, "resume_ids": resume_ids}
            )
            self.assertEqual(exported.status_code, 200)
            with ZipFile(BytesIO(exported.content)) as archive:
                name = f"resume-{resume_ids[0]}.pdf"
                self.assertEqual(archive.namelist(), [name])
                self.assertTrue(archive.read(name).startswith(b"%PDF"))
            return resume_ids[0]

        def alumni_flow():
            start.wait()
            posting = self.client.post(
                "/api/jobs", headers=alumni, json={"title": "合成校友岗位", "description": description}
            )
            self.assertEqual(posting.status_code, 200)
            story = self.client.put(
                "/api/stories",
                headers=alumni,
                json={
                    "direction": "数据分析",
                    "destination": "合成示例单位",
                    "journey": "这是一条合成验收记录，用于确认校友内容可录入。",
                    "advice": "记录技能练习与作品结果。",
                },
            )
            self.assertEqual(story.status_code, 200)
            self.assertEqual(self.client.get(f"/api/teacher/candidates/{job_id}", headers=alumni).status_code, 403)
            return posting.json()["id"]

        with ThreadPoolExecutor(max_workers=3) as pool:
            student_result, teacher_result, alumni_result = [
                pool.submit(flow) for flow in (student_flow, teacher_flow, alumni_flow)
            ]
            resume_id = student_result.result(timeout=20)
            self.assertEqual(teacher_result.result(timeout=20), resume_id)
            self.assertNotEqual(alumni_result.result(timeout=20), job_id)

        revoke = self.client.delete(f"/api/resumes/{resume_id}/share/{teacher_id}", headers=student)
        self.assertEqual(revoke.status_code, 200)
        after_revoke = self.client.post(
            "/api/teacher/resumes/zip", headers=teacher, json={"job_id": job_id, "resume_ids": [resume_id]}
        )
        self.assertEqual(after_revoke.status_code, 403)
