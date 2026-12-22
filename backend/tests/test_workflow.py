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
        second_resume = self.client.post("/api/resumes/generate", headers=student, json={"job_id": job_id, "title": "第二份岗位简历"})
        self.assertEqual(second_resume.status_code, 200, second_resume.text)
        second_resume_id = second_resume.json()["id"]
        self.assertEqual(self.client.post(
            f"/api/resumes/{second_resume_id}/share", headers=student,
            json={"teacher_id": teacher_id, "version": second_resume.json()["version"]},
        ).status_code, 200)
        deduplicated = self.client.get(recommendation_path, headers=teacher).json()
        self.assertEqual(len(deduplicated), 1)
        self.assertEqual(deduplicated[0]["resume_id"], second_resume_id)
        other_job = self.client.post("/api/jobs", headers=teacher, json={
            "title": "另一岗位", "description": "需要 Python 和 SQL，每周至少四天。",
        })
        other_job.raise_for_status()
        other_job_id = other_job.json()["id"]
        other_resume = self.client.post("/api/resumes/generate", headers=student, json={"job_id": other_job_id})
        other_resume.raise_for_status()
        self.client.post(
            f"/api/resumes/{other_resume.json()['id']}/share", headers=student, json={"teacher_id": teacher_id},
        ).raise_for_status()
        all_jobs = self.client.get("/api/teacher/recommendations", headers=teacher).json()
        self.assertEqual(len(all_jobs), 2)
        self.assertEqual({row["job_id"] for row in all_jobs}, {job_id, other_job_id})
        self.assertEqual(self.client.get(recommendation_path, headers=uninvited).json(), [])
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=uninvited, json=zip_body).status_code, 403)
        archive_response = self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body)
        self.assertEqual(archive_response.status_code, 200, archive_response.text if archive_response.status_code != 200 else "")
        with ZipFile(BytesIO(archive_response.content)) as archive:
            self.assertTrue(archive.read(f"resume-{resume_id}.pdf").startswith(b"%PDF"))

        updated = self.client.put(f"/api/resumes/{resume_id}", headers=student, json={"title": "我的新版本", "version": version}).json()
        self.assertEqual(updated["version"], version + 1)
        remaining = self.client.get(recommendation_path, headers=teacher).json()
        self.assertEqual(len(remaining), 1)
        self.assertEqual(remaining[0]["resume_id"], second_resume_id)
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

    def test_latest_share_is_selected_even_if_resume_was_created_earlier(self):
        teacher_id, teacher = self.account("teacher", 1)
        _, student = self.account("student", 2)
        self.client.put("/api/profile", headers=student, json={
            "availability": {"days_per_week": 4, "months": 3},
        }).raise_for_status()

        first = self.client.post("/api/resumes/generate", headers=student, json={"job_id": 1, "title": "较早生成"}).json()
        second = self.client.post("/api/resumes/generate", headers=student, json={"job_id": 1, "title": "较晚生成"}).json()
        for resume in (second, first):
            self.client.post(f"/api/resumes/{resume['id']}/share", headers=student,
                             json={"teacher_id": teacher_id}).raise_for_status()
        path = "/api/teacher/recommendations?job_id=1"
        recommendations = self.client.get(path, headers=teacher).json()
        self.assertEqual([item["resume_id"] for item in recommendations], [first["id"]])

        # Repeating the same authorization is idempotent; a fresh authorization takes precedence.
        self.client.post(f"/api/resumes/{second['id']}/share", headers=student,
                         json={"teacher_id": teacher_id}).raise_for_status()
        self.assertEqual(self.client.get(path, headers=teacher).json()[0]["resume_id"], first["id"])
        self.client.delete(f"/api/resumes/{second['id']}/share/{teacher_id}", headers=student).raise_for_status()
        self.client.post(f"/api/resumes/{second['id']}/share", headers=student,
                         json={"teacher_id": teacher_id}).raise_for_status()
        self.assertEqual(self.client.get(path, headers=teacher).json()[0]["resume_id"], second["id"])

    def test_expired_verification_pauses_pending_invites_and_authorized_downloads(self):
        teacher_id, teacher = self.account("teacher", 1)
        invited_id, invited = self.account("student", 2)
        _, shared = self.account("student", 3)
        profile = {
            "skills": [{"name": "Python", "level": 3}, {"name": "SQL", "level": 3}],
            "availability": {"days_per_week": 4, "months": 3},
            "extra": {"discoverable": True},
        }
        for student in (invited, shared):
            self.client.put("/api/profile", headers=student, json=profile).raise_for_status()
        created = self.client.post("/api/jobs", headers=teacher, json={
            "title": "核验状态测试岗位", "description": "需要 Python 和 SQL，每周至少四天，持续三个月。",
            "source_url": "https://example.org/jobs/intern",
        })
        created.raise_for_status()
        job_id = created.json()["id"]

        def verification(status):
            jobs = self.client.get("/api/jobs", headers=self.admin).json()
            revision = next(job["revision"] for job in jobs if job["id"] == job_id)
            response = self.client.put(f"/api/jobs/{job_id}/verification", headers=self.admin,
                                       json={"status": status, "revision": revision})
            response.raise_for_status()
            return response.json()

        verification("open")
        invite_path = f"/api/teacher/candidates/{job_id}/{invited_id}"
        self.client.post(invite_path, headers=teacher).raise_for_status()
        pending = self.client.get("/api/invitations", headers=invited).json()
        self.assertEqual(len(pending), 1)
        pending_id = pending[0]["id"]
        resume_id = self.client.post("/api/resumes/generate", headers=shared, json={"job_id": job_id}).json()["id"]
        self.client.post(f"/api/resumes/{resume_id}/share", headers=shared,
                         json={"teacher_id": teacher_id}).raise_for_status()
        zip_body = {"job_id": job_id, "resume_ids": [resume_id]}
        recommendations = f"/api/teacher/recommendations?job_id={job_id}"
        self.assertEqual(len(self.client.get(recommendations, headers=teacher).json()), 1)
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body).status_code, 200)

        closed = verification("expired")
        self.assertTrue(closed["expired"])
        self.assertEqual(closed["verification_status"], "expired")
        self.assertFalse(closed["deadline"])
        self.assertEqual(self.client.get(f"/api/teacher/candidates/{job_id}", headers=teacher).json(), [])
        self.assertEqual(self.client.post(invite_path, headers=teacher).status_code, 409)
        self.assertEqual(self.client.get("/api/invitations", headers=invited).json(), [])
        self.assertEqual(self.client.get(recommendations, headers=teacher).json(), [])
        self.assertFalse(any(row["job_id"] == job_id for row in self.client.get("/api/teacher/recommendations", headers=teacher).json()))
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body).status_code, 403)
        self.assertEqual(self.client.post(f"/api/resumes/{resume_id}/share", headers=shared,
                                         json={"teacher_id": teacher_id}).status_code, 409)
        self.assertEqual(self.client.get(f"/api/resumes/{resume_id}/shares", headers=shared).json()[0]["time_status"], "closed")
        self.assertEqual(self.client.get(f"/api/resumes/{resume_id}/pdf", headers=shared).status_code, 200)

        verification("open")
        self.assertEqual(self.client.get("/api/invitations", headers=invited).json()[0]["id"], pending_id)
        self.assertEqual(len(self.client.get(recommendations, headers=teacher).json()), 1)
        self.assertEqual(self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body).status_code, 200)

        # A closure between generation and delivery must also prevent the archive from being returned.
        original_pdf = main._pdf
        def close_during_pdf(*args):
            verification("expired")
            return original_pdf(*args)
        with patch("app.main._pdf", side_effect=close_during_pdf):
            interrupted = self.client.post("/api/teacher/resumes/zip", headers=teacher, json=zip_body)
        self.assertEqual(interrupted.status_code, 409)

    def test_job_original_saved_when_model_fails(self):
        self.ai_analyze.side_effect = HTTPException(status_code=503, detail="模型暂不可用")
        response = self.client.post("/api/jobs", headers=self.admin, json={"title": "尚未分析的岗位", "description": "这一条原文应该在模型故障时继续保留"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["analysis_error"], "模型暂不可用")
        self.assertEqual(response.json()["analysis"], {})
        retried = self.client.post(f"/api/jobs/{response.json()['id']}/analyze", headers=self.admin)
        self.assertEqual(retried.status_code, 503)


    def test_alumni_and_ownership(self):
        _, alumni = self.account("alumni", 5)
        _, other = self.account("alumni", 6)
        job=self.client.post("/api/jobs",headers=alumni,json=dict(title="视觉实习",company="测试企业",description="熟练使用 Python，完成图像分类项目。"))
        self.assertEqual(job.status_code,200)
        self.assertIn("测试企业",self.ai_analyze.await_args.args[0])
        self.assertEqual(self.client.post(f"/api/jobs/{job.json()['id']}/analyze",headers=other).status_code,403)
        for path in ["profile","growth","resumes","interviews","teacher/recommendations","teacher/candidates/1","admin/users"]:
            self.assertEqual(self.client.get("/api/"+path,headers=alumni).status_code,403)

    def test_discovery_is_independent_of_download(self):
        tid,teacher=self.account("teacher",1)
        sid,student=self.account("student",2)
        path="/api/teacher/candidates/1"
        profile=dict(major="人工智能",email="private@example.com",
                     skills=[dict(name="Python",level=3), dict(name="PyTorch",level=3)],
                     projects=[dict(name="实验",detail="Python 和 private@example.com")],
                     availability=dict(days_per_week=5,months=4),extra=dict(interests="私有偏好"))
        def save(enabled):
            profile["extra"]["discoverable"]=enabled
            self.assertEqual(self.client.put('/api/profile',headers=student,json=profile).status_code,200)
        save(False)
        self.assertEqual(self.client.get(path,headers=teacher).json(),[])
        save(True)
        result=self.client.get(path,headers=teacher).json()
        self.assertEqual(result[0]["student_id"],sid)
        self.assertNotIn("private@example.com",str(result))
        self.assertNotIn("私有偏好",str(result))
        for _ in range(2):
            self.assertEqual(self.client.post(f"{path}/{sid}",headers=teacher).status_code,200)
        self.assertEqual(len(self.client.get('/api/invitations',headers=student).json()),1)
        self.assertEqual(self.client.get('/api/teacher/recommendations',headers=teacher).json(),[])
        save(False)
        self.assertEqual(self.client.get(path,headers=teacher).json(),[])
        self.assertEqual(self.client.post(f"{path}/{sid}",headers=teacher).status_code,404)
        self.assertEqual(self.client.get('/api/invitations',headers=student).json(),[])

    def test_low_score_does_not_grant_invitation_or_revoke_student_authorization(self):
        teacher_id, teacher = self.account("teacher", 1)
        student_id, student = self.account("student", 2)
        self.ai_analyze.return_value = {
            "required_skills": ["Python", "SQL"],
            "levels": {"Python": 5},
            "days_per_week": 4,
        }
        job = self.client.post("/api/jobs", headers=teacher, json={
            "title": "数据实习生", "description": "精通 Python 且掌握 SQL；每周至少四天。",
        })
        job.raise_for_status()
        job_id = job.json()["id"]
        path = f"/api/teacher/candidates/{job_id}"
        profile = {
            "skills": [{"name": "Python", "level": 1}],
            "availability": {"days_per_week": 4},
            "extra": {"discoverable": True},
        }
        self.client.put("/api/profile", headers=student, json=profile).raise_for_status()
        candidate, = self.client.get(path, headers=teacher).json()
        self.assertEqual(candidate["score"], 7)
        self.assertEqual(candidate["missing_skills"], ["Python", "SQL"])
        self.assertFalse(candidate["teacher_eligible"])
        denied = self.client.post(f"{path}/{student_id}", headers=teacher)
        self.assertEqual(denied.status_code, 422, denied.text)
        self.assertIn("Python、SQL", denied.json()["detail"])
        self.assertEqual(self.client.get("/api/invitations", headers=student).json(), [])

        resume = self.client.post("/api/resumes/generate", headers=student, json={"job_id": job_id})
        resume.raise_for_status()
        resume_id = resume.json()["id"]
        self.client.post(f"/api/resumes/{resume_id}/share", headers=student, json={"teacher_id": teacher_id}).raise_for_status()
        shared, = self.client.get(f"/api/teacher/recommendations?job_id={job_id}", headers=teacher).json()
        self.assertFalse(shared["teacher_eligible"])
        downloaded = self.client.post("/api/teacher/resumes/zip", headers=teacher,
                                     json={"job_id": job_id, "resume_ids": [resume_id]})
        self.assertEqual(downloaded.status_code, 200)

    def test_clarification_supplement_replay_and_fifth_question(self):
        _,student=self.account("student",1)
        session=self.client.post('/api/interviews',headers=student,json={}).json()
        path=f"/api/interviews/{session['id']}/turn"
        def send(answer,version,key):
            return self.client.post(path,headers=student,json=dict(answer=answer,version=version,request_id='test-key-'+str(key)))
        result=send("第一题正式回答",1,1).json()
        self.assertEqual(result["answers"],1)
        self.assertEqual(send("第一题正式回答",1,1).json()["answers"],1)
        self.assertEqual(send("迟到的文本",1,2).status_code,409)
        for i,text in enumerate(["请重复一下","请问你指什么","我想补充上一题","我负责了模型训练"],2):
            result=send(text,result["version"],i).json()
            self.assertEqual(result["answers"],1)
        self.assertEqual(result["messages"][-2]["round"],1)
        for i in range(2,5):
            result=send("正式回答",result["version"],10+i).json()
        result=send("请再说一遍。",result["version"],20).json()
        self.assertEqual(result["status"],"active")
        self.assertEqual(result["round"],5)
        self.assertEqual(send("最后一题正式回答",result["version"],21).json()["status"],"awaiting_report")

    def test_growth_and_diagnosis(self):
        _,s=self.account("student",1)
        _,other=self.account("student",2)
        data=dict(direction="计算机视觉",progress={"计算机视觉":{"0":"第一次练习"}})
        self.assertEqual(self.client.put("/api/growth",headers=s,json=data).status_code,200)
        self.assertEqual(self.client.get("/api/growth",headers=s).json()["progress"],data["progress"])
        self.assertFalse(self.client.get("/api/growth",headers=other).json()["progress"])
        r=self.client.post("/api/resumes/generate",headers=s,json={}).json()
        r["content"].update(contact="不要发给模型",summary="有编程基础")
        self.client.put(f"/api/resumes/{r['id']}",headers=s,json={"content":r["content"]}).raise_for_status()
        import json
        report={k:"反馈" for k in ["completeness","relevance","contribution","evidence","expression"]}
        report["revisions"]=[dict(original="有编程基础",suggestion="掌握编程基础",reason="使用动词"),dict(original="虚构",suggestion="错误",reason="无依据")]
        with patch.object(main.ai_service,"complete",new_callable=AsyncMock,return_value=json.dumps(report)) as model:
            review=self.client.post(f"/api/resumes/{r['id']}/review",headers=s)
            self.assertEqual(len(review.json()["revisions"]),1)
            self.assertNotIn("不要发给模型",model.await_args.args[1])
            self.assertEqual(self.client.post(f"/api/resumes/{r['id']}/review",headers=other).status_code,404)
        oversize={"projects":[{"name":"test","detail":"测"*999}]*9}
        self.assertFalse(self.client.post("/api/resumes/check",headers=s,json=oversize).json()["fits"])

    def test_annual_direction_and_legacy_progress(self):
        import json

        _,student=self.account("student",1)
        direction="大模型应用"
        step=dict(title="课程助手",task="核对引文",result="整理问题集")
        legacy={"direction":direction,"routes":{direction:{"weeks":[step]*4}},
                "progress":{direction:{"0":"问答接口"}}}
        self.client.put("/api/growth",headers=student,json=legacy).raise_for_status()
        previous=self.client.get("/api/growth",headers=student).json()
        self.assertEqual(previous["progress"],legacy["progress"])
        self.assertEqual(previous["milestones"],{})
        payload={"direction":direction,"skills":["Python","API","RAG","评测"]}
        annual=dict(weeks=[step]*4,outlook=[dict(step,title=t) for t in ("巩固基础","项目","求职")])
        with patch.object(main.ai_service,"complete",new_callable=AsyncMock,return_value=json.dumps(annual)):
            generated=self.client.post("/api/growth/plan",headers=student,json=payload).json()
        self.assertEqual(generated,annual)
        previous["routes"][direction]=annual
        previous["milestones"][direction]=["知识库评测记录"]
        def save():
            return self.client.put("/api/growth",headers=student,json=previous)
        self.assertEqual(save().status_code,422)
        previous["progress"][direction].update({"1":"文件分段","2":"检索对照","3":"引用检查"})
        save().raise_for_status()
        previous["direction"]="数据分析"
        save().raise_for_status()
        self.assertEqual(self.client.get("/api/growth",headers=student).json()["milestones"],previous["milestones"])
        previous["milestones"][direction]=[]
        self.assertEqual(save().status_code,409)
        previous["milestones"][direction]=["记录"]*4
        self.assertEqual(save().status_code,422)

    def test_job_plan_retains_year_guidance_for_month_two(self):
        import json

        _,student=self.account("student",1)
        self.client.put("/api/target/1",headers=student).raise_for_status()
        step=dict(title="计算机视觉",task="训练分类模型",result="评估准确度")
        plan=dict(weeks=[step]*4,outlook=[dict(step,title="年度建议")]*3)
        with patch.object(main.ai_service,"complete",new_callable=AsyncMock,return_value=json.dumps(plan)) as ai:
            first=self.client.post("/api/target/1/stage",headers=student).json()["stages"][0]
            self.assertEqual(first["plan"]["outlook"],plan["outlook"])
            for i in range(4):
                self.client.post(f"/api/stages/{first['id']}/proof",headers=student,json=dict(week=i,text="完成实验")).raise_for_status()
            self.client.post("/api/target/1/stage",headers=student).raise_for_status()
            self.assertEqual(json.loads(ai.await_args.args[1])["annual_outlook"],plan["outlook"])

    def test_profile_only_interview_preserves_mode(self):
        _,student=self.account("student",1)
        self.client.put("/api/profile",headers=student,json=dict(major="人工智能",phone="12345678901")).raise_for_status()
        result=self.client.post("/api/interviews",headers=student,json={"resume_id":None,"mode":"技术二面"}).json()
        self.assertEqual(result["mode"],"技术二面")
        profile=self.ai_turn.await_args.args[0]["profile"]
        self.assertEqual(profile["major"],"人工智能")
        self.assertNotIn("phone",profile)

    def test_download_boundaries(self):
        tid,t=self.account("teacher",1)
        _,s=self.account("student",2)
        self.client.put("/api/profile",headers=s,json=dict(availability=dict(days_per_week=4,months=4))).raise_for_status()
        ids=[]
        for _ in range(21):
            r=self.client.post('/api/resumes/generate',headers=s,json=dict(job_id=1)).json()
            ids.append(r["id"])
            self.client.post(f"/api/resumes/{r['id']}/share",json=dict(teacher_id=tid),headers=s).raise_for_status()
        def batch(items):
            return self.client.post('/api/teacher/resumes/zip',headers=t,json=dict(job_id=1,resume_ids=items))
        self.assertEqual(batch(ids).status_code,422)
        self.assertEqual(len(ZipFile(BytesIO(batch(ids[:20]).content)).namelist()),20)
        self.assertEqual(batch(ids[20:]).status_code,200)
        self.client.delete(f"/api/resumes/{ids[20]}/share/{tid}",headers=s).raise_for_status()
        self.assertEqual(batch(ids[20:]).status_code,403)

    def test_voice_channel_authorization(self):
        from starlette.websockets import WebSocketDisconnect
        _,s=self.account("student",1)
        _,other=self.account("student",2)
        interview=self.client.post("/api/interviews",headers=s,json={}).json()
        path=f"/api/interviews/{interview['id']}/voice"
        with patch("app.speech.enabled",return_value=True):
            with self.assertRaises(WebSocketDisconnect):
                with self.client.websocket_connect(path,headers={"origin":"https://untrusted.invalid"}): pass
            for creds in [self.admin,other]:
                with self.client.websocket_connect(path,headers={"origin":settings.cors_origins[0]}) as ws:
                    ws.send_text(creds["Authorization"][7:])
                    with self.assertRaises(WebSocketDisconnect):ws.receive_json()
            with self.client.websocket_connect(path,headers={"origin":settings.cors_origins[0]}) as ws:
                ws.send_text(s["Authorization"][7:])
                self.assertEqual(ws.receive_json()["event"],"ready")


    def test_pending_time_and_reinvitation(self):
        tid,t=self.account("teacher",1)
        sid,s=self.account("student",2)
        path=f"/api/teacher/candidates/1/{sid}"
        profile=dict(skills=[dict(name="Python",level=3), dict(name="PyTorch",level=3)],extra=dict(discoverable=True))
        self.client.put("/api/profile",json=profile,headers=s).raise_for_status()
        self.assertEqual(self.client.post(path,headers=t).status_code,422)
        rid=self.client.post("/api/resumes/generate",headers=s,json={"job_id":1}).json()["id"]
        share=f"/api/resumes/{rid}/share"
        self.assertEqual(self.client.post(share,json={"teacher_id":tid},headers=s).status_code,422)
        profile["availability"]=dict(days_per_week=4,months=3)
        self.client.put("/api/profile",json=profile,headers=s).raise_for_status()
        self.client.post(path,headers=t).raise_for_status()
        self.client.post(share,json={"teacher_id":tid},headers=s).raise_for_status()
        self.client.delete(share+'/'+str(tid),headers=s).raise_for_status()
        self.client.post(path,headers=t).raise_for_status()
        self.assertEqual(len(self.client.get("/api/invitations",headers=s).json()),1)
        self.ai_analyze.side_effect=HTTPException(503,"不可用")
        job=self.client.post("/api/jobs",headers=s,json=dict(title="测试",description="等待分析的招聘岗位描述")).json()
        self.assertFalse(self.client.get("/api/teacher/candidates/"+str(job["id"]),headers=t).json())

    def test_class_privacy_and_guidance(self):
        _,t=self.account("teacher",1)
        _,other=self.account("teacher",2)
        sid,s=self.account("student",3)
        code=self.client.post("/api/classes",headers=t,json={"name":"课程"}).json()["code"]
        path="/api/classes/1"
        self.assertEqual(self.client.get(path,headers=other).status_code,404)
        self.client.put("/api/profile",headers=s,json=dict(phone="private",projects=[dict(name="秘密")])).raise_for_status()
        self.client.put("/api/target/1",headers=s).raise_for_status()
        self.assertFalse(self.client.get(path,headers=t).json()["students"])
        self.client.post("/api/classes/join",headers=s,json={"name":code}).raise_for_status()
        stats=self.client.get(path,headers=t).json()
        self.assertTrue(stats["gaps"])
        self.assertNotIn("秘密",str(stats))
        self.assertNotIn("private",str(stats))
        note=path+f"/notes/{sid}"
        self.assertEqual(self.client.put(note,headers=other,json={"text":"wrong"}).status_code,404)
        self.client.put(note,headers=t,json={"text":"加油"}).raise_for_status()
        self.assertEqual(self.client.get("/api/classes",headers=s).json()[0]["note"],"加油")
        self.client.delete(path,headers=s).raise_for_status()
        self.assertFalse(self.client.get(path,headers=t).json()["students"])

    def test_assessment_stage_and_story(self):
        _,s=self.account("student",1)
        _,o=self.account("student",2)
        _,a=self.account("alumni",3)
        story=dict(direction="软件测试",destination="测试团队",journey="大学期间主要做了三组项目",advice="记录实践")
        self.assertEqual(self.client.put("/api/stories",headers=s,json=story).status_code,403)
        self.client.put("/api/stories",headers=a,json=story).raise_for_status()
        self.assertFalse(self.client.get("/api/stories",headers=s).json()[0]["mine"])
        self.client.delete("/api/stories",headers=a).raise_for_status()
        quiz=dict(topic="Python",answers=[1,0,2,0])
        self.assertEqual(self.client.post("/api/assess",headers=s,json=quiz).json()["score"],4)
        self.assertFalse(self.client.get("/api/assess",headers=o).json()["history"])
        self.client.put("/api/target/1",headers=s).raise_for_status()
        with patch.object(main.ai_service,"complete",new_callable=AsyncMock,return_value=None):
            stage=self.client.post("/api/target/1/stage",headers=s).json()["stages"][0]
            self.assertEqual(self.client.post("/api/target/1/stage",headers=s).status_code,409)
            path=f"/api/stages/{stage['id']}/proof"
            self.assertEqual(self.client.post(path,headers=o,json=dict(week=0,text="练习一")).status_code,409)
            for n in range(4):
                self.client.post(path,headers=s,json=dict(week=n,text="提交练习")).raise_for_status()
            stages=self.client.post("/api/target/1/stage",headers=s).json()["stages"]
            self.assertEqual(len(stages),2)
            self.assertEqual(len(stages[1]["proof"]),4)

    def test_resume_history_compact_and_review_limit(self):
        _,s=self.account("student",1)
        _,o=self.account("student",2)
        r=self.client.post("/api/resumes/generate",headers=s,json={}).json()
        path="/api/resumes/"+str(r["id"])
        summary="简"*1200
        main.Revision(original=summary,suggestion="简介",reason="精简")
        r["content"].update(summary=summary,extras={"internships":"校"*1000})
        self.client.put(path,headers=s,json={"content":r["content"]}).raise_for_status()
        self.assertEqual(self.client.get(path+"/history",headers=o).status_code,404)
        self.assertEqual(self.client.get(path+"/history",headers=s).json()[0]["version"],1)
        with patch.object(main.ai_service,"complete",new_callable=AsyncMock,return_value=None):
            draft=self.client.post(path+"/compact",headers=s).json()
            self.assertTrue(self.client.post("/api/resumes/check",headers=s,json=draft["content"]).json()["single"])
        self.assertEqual(self.client.get("/api/resumes",headers=s).json()[0]["content"]["summary"],summary)

    def test_job_library_and_management(self):
        _,s=self.account("student",1)
        jobs=self.client.get("/api/jobs",headers=s).json()
        self.assertGreaterEqual(sum(j["data_kind"]=="public" and bool(j["source_url"]) for j in jobs),50)
        self.assertTrue(all(j["analysis"]["advice"] for j in jobs))
        self.client.put("/api/jobs/1/save?saved=true",headers=s).raise_for_status()
        self.assertTrue(self.client.get("/api/jobs",headers=s).json()[-1]["saved"])
        path="/api/jobs/1/archive?archived=true"
        self.assertEqual(self.client.put(path,headers=s).status_code,403)
        self.client.put(path,headers=self.admin).raise_for_status()
        self.assertNotIn(1,[j["id"] for j in self.client.get("/api/jobs",headers=s).json()])
        self.assertEqual(self.client.get("/api/admin/usage",headers=s).status_code,403)
        self.assertNotIn("username",self.client.get("/api/admin/usage",headers=self.admin).text)


if __name__ == "__main__":
    unittest.main()
