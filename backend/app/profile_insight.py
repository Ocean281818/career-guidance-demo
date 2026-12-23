"""Summarize existing student evidence without assigning inferred proficiency."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone

from .matching import compare_profile
from .privacy import remove_contacts


def _dimension(key, label, score, *evidence, scale="%"):
    return dict(key=key, label=label, score=score, evidence=list(evidence), scale=scale)


def build_profile_insight(db, student_id, *, teacher=False):
    person = db.execute("SELECT display_name FROM users WHERE id = ?", (student_id,)).fetchone()
    row = db.execute(
        """SELECT skills_json, projects_json, availability_json, extra_json, updated_at
           FROM student_profiles WHERE user_id = ?""",
        (student_id,),
    ).fetchone()
    profile = {
        key: json.loads(row[key + "_json"]) if row else empty
        for key, empty in (("skills", []), ("projects", []), ("availability", {}), ("extra", {}))
    }
    job = db.execute(
        """SELECT j.id, j.title, j.company, j.analysis_json
           FROM targets t JOIN jobs j ON j.id=t.job WHERE t.student=?""",
        (student_id,),
    ).fetchone()
    skills, projects = profile["skills"], profile["projects"]
    assessments = [
        dict(report)
        for report in db.execute(
            """SELECT topic, score, total, updated FROM assessments a
               WHERE student=? AND id IN (SELECT MAX(id) FROM assessments WHERE student=? GROUP BY topic)
               ORDER BY id DESC""",
            (student_id, student_id),
        )
        if report["total"] > 0 and 0 <= report["score"] <= report["total"]
    ]
    growth_row = db.execute("SELECT state_json FROM growth WHERE student_id=?", (student_id,)).fetchone()
    growth = json.loads(growth_row["state_json"]) if growth_row else {}
    direction = growth.get("direction") or ""
    progress = growth.get("progress", {}).get(direction, {})
    milestones = growth.get("milestones", {}).get(direction, [])
    match = compare_profile(json.loads(job["analysis_json"]), profile) if job else None
    skill_score = round(20 * sum(s["level"] for s in skills) / len(skills)) if skills else None
    assessment_score = (
        round(100 * sum(a["score"] / a["total"] for a in assessments) / len(assessments))
        if assessments else None
    )
    match_score = match["score"] if match and match["has_profile"] else None
    dimensions = [
        _dimension("skills", "技能自评", skill_score, f"{len(skills)} 项技能的自评等级均值，按 5 级制换算"),
        _dimension("assessment", "测评表现", assessment_score, f"{len(assessments)} 个主题，取每个主题最近一次答题正确率"),
        _dimension("growth", "首月进度", 25 * len(progress) if direction else None, f"已完成 {len(progress)} / 4 周"),
        _dimension("match", "岗位匹配", match_score, "根据目标岗位要求、自评和经历匹配", scale="%"),
    ]
    if not teacher:
        interview = db.execute(
            """SELECT report_json, updated_at FROM interviews
               WHERE student_id=? AND status='finished'
               ORDER BY id DESC LIMIT 1""",
            (student_id,),
        ).fetchone()
        report = json.loads(interview["report_json"]) if interview else {}
        score = report.get("score")
        suggestions = report.get("suggestions") or []
        is_demo = any(isinstance(s, str) and "本地演示模式" in s for s in suggestions)
        valid = isinstance(score, (float, int)) and not isinstance(score, bool) and math.isfinite(score) and 0 <= score <= 100 and not is_demo
        evidence = f"最近一次面试复盘 · {interview['updated_at'][:10]}" if valid else "完成面试后可查看反馈"
        dimensions.append(_dimension("interview", "面试反馈", score if valid else None, evidence, scale="分"))
    suggestion = (
        match["learning_suggestion"]
        if match and match["has_profile"] and match["score"] is not None
        else "选择一个职业目标，填写技能自评或完成一组可选测评，核对下一步练习。"
    )
    public_target = None if job is None else {
        "id": job["id"], "title": remove_contacts(job["title"]), "company": remove_contacts(job["company"]), "score": match_score,
        "missing_skills": remove_contacts(match["missing_skills"]), "breakdown": remove_contacts(match["breakdown"]),
    }
    insight = dict(
        display_name=remove_contacts(person["display_name"]), direction=remove_contacts(direction), target=public_target,
        generated_at=datetime.now(timezone.utc).isoformat(), profile_updated_at=row["updated_at"] if row else None,
        dimensions=dimensions, skills=remove_contacts(skills), assessments=assessments,
        growth={"weeks": len(progress), "milestones": len(milestones), "direction": remove_contacts(direction)},
        suggestions=[remove_contacts(suggestion)],
    )
    if not teacher:
        insight["projects"] = remove_contacts(projects)
    return insight
