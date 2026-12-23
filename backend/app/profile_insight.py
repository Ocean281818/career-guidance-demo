"""Summarize existing student evidence without assigning inferred proficiency."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone

from .ai import AIError, ai_service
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
    assessments = _assessment_evidence(db, student_id)
    foundation = [row for row in assessments if row["paper"] == "foundation"]
    application = [row for row in assessments if row["paper"] == "application"]
    growth_row = db.execute("SELECT state_json FROM growth WHERE student_id=?", (student_id,)).fetchone()
    growth = json.loads(growth_row["state_json"]) if growth_row else {}
    direction = growth.get("direction") or ""
    progress = growth.get("progress", {}).get(direction, {})
    milestones = growth.get("milestones", {}).get(direction, [])
    match = compare_profile(json.loads(job["analysis_json"]), profile) if job else None
    skill_score = round(20 * sum(s["level"] for s in skills) / len(skills)) if skills else None
    assessment_score = (
        round(100 * sum(a["score"] / a["total"] for a in foundation) / len(foundation))
        if foundation else None
    )
    match_score = match["score"] if match and match["has_profile"] else None
    dimensions = [
        _dimension("skills", "技能自评", skill_score, f"{len(skills)} 项技能的自评等级均值，按 5 级制换算"),
        _dimension("assessment", "基础测评", assessment_score,
                   f"{len(foundation)} 个主题的基础卷按各主题最近一次正确率平均",
                   f"应用卷已完成 {len(application)} 个主题，单独显示"),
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
        insight["evidence_overview"] = {
            "self_rated": len(skills),
            "self_rated_independent": sum(s["level"] >= 3 for s in skills),
            "foundation_topics": len(foundation),
            "application_topics": len(application),
            "project_count": len(projects),
        }
        insight["actions"] = remove_contacts(_profile_actions(profile, match, direction, assessments))
    return insight


def _assessment_evidence(db, student_id):
    # Read the latest result per topic and paper, including rows from the original bank.
    latest = {}
    for row in db.execute("SELECT * FROM assessments WHERE student=? ORDER BY id DESC", (student_id,)):
        if not (row["total"] > 0 and 0 <= row["score"] <= row["total"]):
            continue
        paper = "application" if "paper" in row.keys() and row["paper"] == "application" else "foundation"
        key = (row["topic"], paper)
        if key not in latest:
            latest[key] = {
                "topic": row["topic"], "paper": paper, "score": row["score"],
                "total": row["total"], "updated": row["updated"],
            }
    return list(latest.values())


def _profile_actions(profile, match, direction, assessments):
    actions = []

    def add(key, title, detail, evidence, target):
        actions.append({"id": key, "title": title, "detail": detail, "evidence": evidence, "target": target})

    breakdown = match.get("breakdown", []) if match else []
    unreported = [row for row in breakdown if not row["level"]]
    below = [row for row in breakdown if 0 < row["level"] < row["target"]]
    if match and match["time_status"] in ("unknown", "ineligible"):
        add("schedule", "先核对可实习时间", "对照最低出勤要求和连续实习周期，再决定是否把这个岗位作为当前目标。",
            " ".join(match["time_reasons"]), "profile")
    if unreported:
        names = "、".join(row["skill"] for row in unreported[:3])
        add("self_assess", "补齐目标技能自评", f"先为 {names} 回顾实际操作经历，必要时做一次小练习再填写等级。",
            f"目标岗位有 {len(unreported)} 项必备技能未自评。", "profile")
    elif not profile["skills"]:
        add("self_assess", "建立技能自评记录", "选一项在课程或项目里使用过的技能，按实际操作记录掌握程度。",
            "暂无技能自评记录。", "profile")
    if below:
        row = max(below, key=lambda item: (item["target"] - item["level"], item["explicit"]))
        skill, level, target = row["skill"], row["level"], row["target"]
        level_source = "岗位明确要求" if row["explicit"] else "站内参考水平"
        add("practice_gap", f"安排一次 {skill} 实践", "完成一个可复现的小任务，记录输入、操作步骤和输出，再核对自己的等级。",
            f"{skill} 自评 {level} 级，{level_source} {target} 级。", "growth")
    if not profile["projects"] or (breakdown and not any(row["project"] for row in breakdown)):
        add("project_evidence", "补充可展示的项目材料", "从课程或实践中选一个例子，写清自己负责的部分、实现过程和可以复核的结果。",
            "目标必备技能暂无项目关键词关联。" if profile["projects"] else "暂无项目记录。", "profile")
    if not assessments:
        add("baseline_quiz", "做一组基础测评", "选择与当前方向最相关的主题，答完后先复盘错题，再做应用卷。",
            "暂无测评记录。", "assessment")
    else:
        weak = min(assessments, key=lambda row: row["score"] / row["total"])
        topic, score, total = weak["topic"], weak["score"], weak["total"]
        if score < total:
            paper = "应用卷" if weak["paper"] == "application" else "基础卷"
            add("review_quiz", f"复盘 {topic} 测评", "对照题目解析，写一条易错原因和一条验证方法，再重做相关题目。",
                f"{topic} {paper}最近一次答对 {score}/{total} 题。", "assessment")
        elif not any(item["paper"] == "application" for item in assessments):
            add("apply_quiz", "尝试同主题的应用卷", "使用实际场景题核对能否把已练习的基础知识用到问题中。",
                "目前有基础卷记录，尚无应用卷记录。", "assessment")
    if not direction:
        add("direction", "先选一个探索方向", "结合感兴趣的领域，选择一条路线，试做首周任务后再决定是否继续。",
            "尚未选择职业成长方向。", "growth")
    elif not match:
        add("target", "挑一个岗位做能力对照", "选一条感兴趣的岗位，对照必备技能和实习条件，再决定当前补什么。",
            "已选择职业成长方向，尚无目标岗位。", "jobs")
    else:
        add("roadmap", "把发现的差距放进成长路线", "打开成长任务，选一项能在本周完成的实际练习并保存结果。",
            "已设置目标岗位和职业成长方向。", "growth")
    return actions


async def prioritize_profile_actions(actions):
    ids = [action["id"] for action in actions]
    fallback = {"mode": "rules", "order": ids}
    if len(ids) < 2:
        return fallback
    # The upstream only receives fixed action codes. Names, labels, scores, source
    # passages and the suggestions themselves are never transmitted.
    prompt = (
        "从这些职业行动代码中排序，优先处理会影响当前岗位可行性的事项，"
        "其次是能够验证薄弱项、补齐证据和支持长期探索的事项。"
        "代码：schedule 核对时间；self_assess 补自评；practice_gap 补实操；"
        "project_evidence 补项目证据；baseline_quiz 基础练习；review_quiz 复盘测评；"
        "apply_quiz 应用测评；direction 选方向；target 选岗位；roadmap 执行路线。"
        "返回对象 {order: 照原样列出全部代码的数组}，不能创造或遗漏代码。"
    )
    try:
        raw = await ai_service.complete(prompt, json.dumps({"actions": ids}, separators=(",", ":")))
        if raw is None:
            return fallback
        order = ai_service._parse_json(raw, {}).get("order")
        if isinstance(order, list) and all(isinstance(value, str) for value in order) and sorted(order) == sorted(ids):
            return {"mode": "ai", "order": order}
    except AIError:
        pass
    return fallback
