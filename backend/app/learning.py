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
        """SELECT u.display_name,m.student,m.note,m.profile_shared,p.skills_json,p.extra_json,
                  g.state_json,j.title,j.analysis_json
        FROM members m JOIN users u ON m.student=u.id
        LEFT JOIN student_profiles p ON p.user_id=m.student LEFT JOIN growth g ON g.student_id=m.student
        LEFT JOIN targets t ON t.student=m.student LEFT JOIN jobs j ON j.id=t.job
        WHERE m.class_id=? ORDER BY u.display_name""",
        (class_id,),
    )
    people = []
    demands, gaps, unknown, levels = Counter(), Counter(), Counter(), Counter()
    shared = 0
    active_growth = 0
    for r in rows:
        skills = json.loads(r["skills_json"] or "[]")
        growth = json.loads(r["state_json"] or "{}")
        target = r["title"] or json.loads(r["extra_json"] or "{}").get("target") or growth.get("direction", "")
        required = json.loads(r["analysis_json"] or "{}")
        breakdown = compare_profile(required, {"skills": skills}).get("breakdown", [])
        for row in breakdown:
            name = row["skill"]
            demands[name] += 1
            if row["level"] <= 0:
                unknown[name] += 1
            elif row["level"] < row["target"]:
                gaps[name] += 1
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
            dict(name=remove_contacts(name), missing=gaps[name] + unknown[name], total=demands[name],
                 below=gaps[name], unknown=unknown[name], meets=demands[name] - gaps[name] - unknown[name])
            for name in sorted(demands, key=lambda name: (-(gaps[name] + unknown[name]), -demands[name], name))[:8]
        ],
        targets=Counter(p["target"] for p in people if p["target"]),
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
