from __future__ import annotations

import json
import unittest

from app.ai import AIError, AIRequestLimiter, AIService, _bounded_json
from app.matching import compare_profile, explicit_time_requirements
from app.pdf import render_resume_pdf
from app.security import decode_token, hash_password, issue_token, verify_password


class ContractTests(unittest.TestCase):
    def test_time_rules_preserve_explicit_hard_constraints(self) -> None:
        self.assertEqual(explicit_time_requirements("每周至少 4 天，连续实习 3 个月。"), {"days_per_week": 4, "minimum_months": 3})
        self.assertEqual(explicit_time_requirements("每周至少四天，持续三个月"), {"days_per_week": 4, "minimum_months": 3})
        self.assertEqual(explicit_time_requirements("每周三天以上者优先，实习三个月以内"), {})

    def test_json_input_is_bounded_without_truncating_structure(self) -> None:
        data = {"projects": [{"name": "project", "detail": "非常长" * 1000} for _ in range(12)]}
        payload = _bounded_json(data)
        self.assertLessEqual(len(payload), 12000)
        self.assertEqual(len(json.loads(payload)["projects"]), 12)

    def test_json_fence_and_invalid_result(self) -> None:
        fence = chr(96) * 3
        self.assertEqual(AIService._parse_json(fence + 'JSON\n{"score":78}\n' + fence, {}), {"score": 78})
        self.assertEqual(AIService._parse_json(None, {"local": True}), {"local": True})
        with self.assertRaises(AIError):
            AIService._parse_json("{}", {"local": True})

    def test_live_request_limiter(self) -> None:
        limiter = AIRequestLimiter()
        limiter.reserve()
        limiter.reserve()
        with self.assertRaises(AIError) as error:
            limiter.reserve()
        self.assertEqual(error.exception.status_code, 429)
        limiter.release()
        limiter.reserve()
    def test_matching_separates_skill_and_hard_time_requirements(self) -> None:
        analysis = {"required_skills": ["Python", "PyTorch"], "days_per_week": 4, "minimum_months": 3}
        profile = {
            "skills": [{"name": "Python", "level": 3}],
            "availability": {"days_per_week": 3, "months": 3},
        }
        result = compare_profile(analysis, profile)
        self.assertEqual(result["matched_skills"], ["Python"])
        self.assertEqual(result["missing_skills"], ["PyTorch"])
        self.assertEqual(result["time_status"], "ineligible")
        self.assertFalse(result["core_skills_eligible"])
        self.assertFalse(result["hard_requirements_eligible"])
        self.assertFalse(result["teacher_eligible"])

    def test_low_score_with_multiple_missing_required_skills_cannot_be_teacher_candidate(self) -> None:
        result = compare_profile(
            {"required_skills": ["Python", "SQL"], "levels": {"Python": 5}, "days_per_week": 4},
            {
                "skills": [{"name": "Python", "level": 1}],
                "availability": {"days_per_week": 4},
            },
        )
        self.assertEqual(result["score"], 7)
        self.assertEqual(result["missing_skills"], ["Python", "SQL"])
        self.assertFalse(result["teacher_eligible"])

    def test_matching_marks_missing_time_as_unknown(self) -> None:
        result = compare_profile({"required_skills": ["Python"], "days_per_week": 4}, {"skills": [{"name": "Python", "level": 3}], "availability": {}})
        self.assertEqual(result["time_status"], "unknown")

    def test_resume_pdf_is_one_page_for_demo_content(self) -> None:
        pdf = render_resume_pdf(
            {"title": "定制简历", "content": {"headline": "AI 实习", "summary": "人工智能专业学生。", "skills": ["Python"], "projects": [{"name": "项目", "detail": "完成模型实验。"}], "education": {"major": "人工智能", "grade": "大三"}}},
            "演示学生",
        )
        self.assertGreater(len(pdf), 500)
        self.assertTrue(pdf.startswith(b"%PDF"))

    def test_password_and_token_contract(self) -> None:
        stored = hash_password("a-secure-password")
        self.assertTrue(verify_password("a-secure-password", stored))
        self.assertFalse(verify_password("wrong-password", stored))
        token = issue_token(7, "student")
        self.assertEqual(decode_token(token)["sub"], 7)
        self.assertIsNone(decode_token(token + "x"))


    def test_level_and_project_evidence_change_the_score(self):
        job = {"required_skills":["Python"],"levels":{"Python":4}}
        def check(level, projects):
            return compare_profile(job,dict(skills=[dict(name="Python",level=level)],projects=projects))
        self.assertEqual(check(2,[])["time_status"],"unspecified")
        self.assertLess(check(2,[])["score"],check(4,[])["score"])
        self.assertLess(check(4,[])["score"],check(4,[dict(name="Python课程",detail="")])["score"])


    def test_negative_project_and_skill_options(self):
        job={"required_skills":["Python或C++"]}
        result=compare_profile(job,dict(projects=[dict(detail="本项目未使用 Python")]))
        self.assertEqual(result["score"],0)
        self.assertFalse(result["breakdown"][0]["project"])
        profile=dict(skills=[dict(name="Python",level=3)],projects=[dict(detail="使用 Python 实现脚本")])
        self.assertEqual(compare_profile(job,profile)["score"],90)


if __name__ == "__main__":
    unittest.main()
