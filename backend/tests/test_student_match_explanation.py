import unittest

from app.matching import compare_profile, explain_student_match


class StudentMatchExplanationTests(unittest.TestCase):
    def test_explanation_keeps_score_and_time_rules(self):
        job = {
            "title": "数据分析实习生",
            "location": "上海市",
            "description": "分析零售数据并完成周报。",
            "analysis": {
                "required_skills": ["Python", "SQL", "Excel"],
                "preferred_skills": ["Pandas"],
                "levels": {"Python": 4},
                "days_per_week": 4,
                "minimum_months": 3,
                "education": "本科在读",
                "experience": "有数据清洗项目经验",
            },
        }
        profile = {
            "major": "数据科学", "availability": {"days_per_week": 3},
            "skills": [
                {"name": "Python", "level": 2}, {"name": "Excel", "level": 3},
                {"name": "Pandas", "level": 2},
            ],
            "projects": [{"name": "课程项目", "detail": "用 Python 清洗数据。"}],
            "extra": {"city": "北京，上海", "target": "产品经理", "interests": "零售",
                      "internships": "用 SQL 查询样本。"},
        }
        result = explain_student_match(job, profile)
        baseline = compare_profile(job["analysis"], profile)
        self.assertEqual(result["score"], baseline["score"])
        self.assertEqual(result["score"], 50)
        self.assertFalse(result["teacher_eligible"])
        self.assertEqual(result["time_status"], "ineligible")
        self.assertEqual(result["time_checks"], [
            {"key": "days_per_week", "required": 4, "available": 3, "status": "ineligible"},
            {"key": "minimum_months", "required": 3, "available": None, "status": "unknown"},
        ])
        self.assertEqual(result["skill_counts"], {
            "met": 1, "below": 1, "unreported": 1, "project_mentions": 1, "experience_mentions": 1,
        })
        self.assertEqual(sum(row["maximum"] for row in result["score_parts"]), 100)
        self.assertEqual({r["key"]: r["status"] for r in result["preference_checks"]}, {
            "city": "keyword_match", "target": "review", "interests": "keyword_match",
        })
        self.assertEqual(result["qualification_checks"][1], {
            "key": "experience", "requirement": "有数据清洗项目经验", "has_material": True,
        })
        self.assertNotIn("preference_checks", baseline)
        self.assertNotIn("qualification_checks", baseline)

    def test_absent_preferences_and_absent_job_evidence(self):
        blank = explain_student_match({"analysis": {}}, {"skills": [], "extra": {"city": "上海"}})
        self.assertIsNone(blank["score"])
        self.assertEqual(blank["preference_checks"][0]["status"], "not_available")
        self.assertEqual(blank["preference_checks"][1]["status"], "not_set")
        self.assertEqual(blank["skill_counts"]["unreported"], 0)
        self.assertEqual(blank["qualification_checks"][1]["requirement"], "")
