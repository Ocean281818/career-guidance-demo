"""Learning records shared only through explicit class membership."""

import json
import secrets
import re
import unicodedata
from collections import Counter
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from .profile_insight import build_profile_insight
from .privacy import remove_contacts
from .matching import compare_profile
from .assessment_bank import PAPERS
from .teaching import skill_key


class Submission(BaseModel):
    topic: str = Field(min_length=1, max_length=40)
    paper: Literal["foundation", "application"] = "foundation"
    answers: list[StrictInt] = Field(min_length=4, max_length=4)


def assessment(db, student, request):
    questions = PAPERS[request.paper].get(request.topic)
    if (
        not questions
        or len(request.answers) != len(questions)
        or any(not 0 <= answer < len(question[1]) for question, answer in zip(questions, request.answers))
    ):
        raise HTTPException(422, "请完成所有题目")
    score = sum(q[2] == a for q, a in zip(questions, request.answers))
    attempt = db.execute(
        "INSERT INTO assessments(student,topic,score,total,paper) VALUES(?,?,?,?,?) RETURNING updated",
        (student, request.topic, score, len(questions), request.paper),
    ).fetchone()
    feedback = []
    for _, _, correct_answer, explanation, *practice in questions:
        item = {"answer": correct_answer, "why": explanation}
        if practice:
            item["practice"] = practice[0]
        feedback.append(item)
    return {"score": score, "total": len(questions), "paper": request.paper, "updated": attempt[0], "feedback": feedback}


class Story(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    direction: str = Field(min_length=1, max_length=60)
    destination: str = Field(min_length=1, max_length=100)
    journey: str = Field(min_length=10, max_length=800)
    advice: str = Field(min_length=2, max_length=400)


class Classroom(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=60)


class Comment(BaseModel):
    text: str = Field(max_length=600)


# A fixed catalog keeps the class rollup useful and prevents free-form private
# information from entering a teacher's aggregate or a teaching prompt.
LEARNING_SKILLS = {
    "专业基础": ("Python", "SQL", "Java", "C/C++", "JavaScript", "Linux", "Git", "Excel"),
    "技术实践": ("数据分析", "机器学习", "深度学习", "计算机视觉", "大模型应用", "RAG",
             "模型评测", "前端开发", "后端开发", "接口测试", "Docker", "数据可视化", "隐私与数据合规"),
    "通用能力": ("项目管理", "团队协作", "问题排查", "技术写作", "英语", "简历撰写", "面试表达"),
}
_LEARNING_SKILL_NAMES = frozenset(name for names in LEARNING_SKILLS.values() for name in names)
MAX_LEARNING_SKILLS = 6


class LearningSkills(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skills: list[str] = Field(max_length=MAX_LEARNING_SKILLS)


def save_learning_skills(db, class_id, student, skills):
    selected = list(dict.fromkeys(skills))
    if any(name not in _LEARNING_SKILL_NAMES for name in selected):
        raise HTTPException(422, "请选择列表内的技能")
    updated = db.execute(
        "UPDATE members SET learning_skills=? WHERE class_id=? AND student=?",
        (json.dumps(selected, ensure_ascii=False), class_id, student),
    )
    if not updated.rowcount:
        raise HTTPException(404, "你尚未加入此班级")
    return selected


class ProfileSharing(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    enabled: bool
    project_summary: str = Field(default="", max_length=400)


_CONTACT = re.compile(
    r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}|"
    r"(?<!\d)(?:\+?\d[ .()\-]*){7,}(?!\d)|"
    r"(?:微信|wechat|qq|手机号|电话|邮箱)\s*[:：号]?\s*[@A-Za-z0-9_+].*",
    re.I,
)


def share_class_profile(db, class_id, student, request):
    summary = unicodedata.normalize("NFKC", request.project_summary) if request.enabled else ""
    if _CONTACT.search(summary) or remove_contacts(summary) != summary:
        raise HTTPException(422, "项目摘要请移除联系方式，只填写项目内容、个人贡献和成果")
    updated = db.execute(
        "UPDATE members SET profile_shared=?,project_summary=? WHERE class_id=? AND student=?",
        (int(request.enabled), summary, class_id, student),
    )
    if not updated.rowcount:
        raise HTTPException(404, "你尚未加入此班级")


def new_class(db, owner, name):
    code = secrets.token_hex(6).upper()
    db.execute("INSERT INTO classes(owner,name,code) VALUES(?,?,?)", (owner, name, code))
    return {"code": code}


def classroom(db, class_id, owner):
    if not db.execute("SELECT 1 FROM classes WHERE id=? AND owner=?", (class_id, owner)).fetchone():
        raise HTTPException(404, "班级不存在")
    rows = db.execute(
        """SELECT u.display_name,m.student,m.note,m.profile_shared,m.learning_skills,p.skills_json,p.extra_json,
                  g.state_json,j.title,j.analysis_json
        FROM members m JOIN users u ON m.student=u.id
        LEFT JOIN student_profiles p ON p.user_id=m.student LEFT JOIN growth g ON g.student_id=m.student
        LEFT JOIN targets t ON t.student=m.student LEFT JOIN jobs j ON j.id=t.job
        WHERE m.class_id=? ORDER BY u.display_name""",
        (class_id,),
    )
    people = []
    demands, gaps, unknown, levels = Counter(), Counter(), Counter(), Counter()
    labels: dict[str, str] = {}
    shared = 0
    active_growth = 0
    interests = Counter()
    interest_respondents = 0
    for r in rows:
        skills = json.loads(r["skills_json"] or "[]")
        growth = json.loads(r["state_json"] or "{}")
        chosen = _LEARNING_SKILL_NAMES.intersection(json.loads(r["learning_skills"]))
        if chosen:
            interest_respondents += 1
            interests.update(chosen)
        target = r["title"] or json.loads(r["extra_json"] or "{}").get("target") or growth.get("direction", "")
        required = json.loads(r["analysis_json"] or "{}")
        breakdown = compare_profile(required, {"skills": skills}).get("breakdown", [])
        for row in breakdown:
            key = skill_key(row["skill"])
            labels.setdefault(key, remove_contacts(row["skill"]))
            demands[key] += 1
            if row["level"] <= 0:
                unknown[key] += 1
            elif row["level"] < row["target"]:
                gaps[key] += 1
        for skill in skills:
            levels[skill["level"]] += 1
        people.append(
            dict(
                id=r["student"],
                name=r["display_name"],
                target=remove_contacts(target),
                skills=remove_contacts(skills),
                missing=remove_contacts([row["skill"] for row in breakdown if row["level"] < row["target"]]),
                profile_shared=bool(r["profile_shared"]),
                note=r["note"],
            )
        )
        if r["profile_shared"]:
            shared += 1
            active_growth += int(
                any((growth.get("progress") or {}).values())
                or any((growth.get("milestones") or {}).values())
            )
    assessed = db.execute(
        """SELECT COUNT(DISTINCT a.student) FROM assessments a
           JOIN members m ON m.student=a.student WHERE m.class_id=? AND m.profile_shared=1""",
        (class_id,),
    ).fetchone()[0]
    return dict(
        students=people,
        gaps=[
            dict(name=labels[key], missing=gaps[key] + unknown[key], total=demands[key],
                 below=gaps[key], unknown=unknown[key], meets=demands[key] - gaps[key] - unknown[key])
            for key in sorted(demands, key=lambda name: (-(gaps[name] + unknown[name]), -demands[name], name))[:8]
        ],
        targets=Counter(p["target"] for p in people if p["target"]),
        learning_interests={
            "respondents": interest_respondents,
            "skills": [
                {"name": name, "count": count}
                for name, count in sorted(interests.items(), key=lambda entry: (-entry[1], entry[0]))
            ],
        },
        insights={
            "shared": shared,
            "assessed": assessed,
            "active_growth": active_growth,
            "levels": [{"level": level, "count": count} for level, count in sorted(levels.items())],
        },
    )


def class_profile(db, class_id, teacher, student):
    membership = db.execute(
        """SELECT m.profile_shared,m.project_summary
           FROM members m JOIN classes c ON c.id=m.class_id
           WHERE m.class_id=? AND c.owner=? AND m.student=?""",
        (class_id, teacher, student),
    ).fetchone()
    if not membership or not membership["profile_shared"]:
        raise HTTPException(404, "该班级暂无已授权画像")
    insight = build_profile_insight(db, student, teacher=True)
    insight["project_summary"] = membership["project_summary"]
    return insight
