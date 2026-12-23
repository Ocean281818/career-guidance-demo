from __future__ import annotations

import re
import unicodedata
from typing import Any


def _skill_key(name: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", name).casefold().split())


def _required_skills(analysis: dict[str, Any]) -> list[str]:
    unique = {}
    for name in analysis.get("required_skills") or []:
        if isinstance(name, str) and name.strip():
            unique.setdefault(_skill_key(name), name.strip())
    return list(unique.values())


def explicit_time_requirements(description: str) -> dict[str, int]:
    text = unicodedata.normalize("NFKC", description)
    # Preserve unambiguous hard conditions if the model omits them.
    number = r"([0-9]{1,2}|[一二两三四五六七八九十])"
    patterns = {
        "days_per_week": (
            rf"每周\s*(?:至少|不少于|不低于|最低|>=|≥)\s*{number}\s*天",
            rf"每周\s*{number}\s*天\s*(?:以上|起)",
        ),
        "minimum_months": (
            rf"(?:连续|持续)\s*(?:实习)?\s*(?:至少|不少于|不低于|最低|>=|≥)?\s*{number}\s*个月",
            rf"实习(?:时间|时长|周期)?\s*(?:至少|不少于|不低于|最低|>=|≥)\s*{number}\s*个月",
            rf"实习(?:时间|时长|周期)?\s*{number}\s*个月\s*(?:以上|起)",
            rf"(?:至少|不少于|不低于)\s*{number}\s*个月",
        ),
    }
    numerals = dict(zip("一二三四五六七八九十", range(1, 11)))
    numerals["两"] = 2
    matches: dict[str, int] = {}
    for field, expressions in patterns.items():
        positive = []
        for expression in expressions:
            for match in re.finditer(expression, text):
                after = text[match.end() : match.end() + 10]
                if re.match(r"\s*(?:以上|起)?\s*(?:者)?\s*优先", after):
                    continue
                raw = match.group(1)
                value = int(raw) if raw.isdigit() else numerals[raw]
                maximum = 7 if field == "days_per_week" else 24
                if 1 <= value <= maximum:
                    positive.append(value)
        if positive:
            matches[field] = max(positive)
    return matches


def _evidence(text: str, key: str) -> bool:
    # Only consider local, affirmative mentions. A keyword still isn't proof of mastery.
    token = re.compile(r"(?<![a-z0-9])" + re.escape(key) + r"(?![a-z0-9])")
    negative = re.compile(
        r"没|未|无|不|并非|缺乏|放弃|计划|打算|拟用|待学|准备学习|\b(?:no|not|never|without|didn't|haven't)\b"
    )
    for clause in re.split(r"[，,。；;！？!?\n]|但是|而是|但用", unicodedata.normalize("NFKC", text).casefold()):
        if token.search(clause) and not negative.search(clause):
            return True
    return False


def alternatives(skill: str) -> list[str]:
    # "或" encodes alternatives, while terms such as CI/CD form one label.
    key = _skill_key(skill)
    return (
        ["c", "c++", "c语言", "c/c++"]
        if key == "c/c++"
        else [k.strip() for k in key.split("或") if k.strip()] or [key]
    )


def compare_profile(analysis: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    levels = {
        _skill_key(skill["name"]): skill["level"]
        for skill in profile.get("skills", [])
        if isinstance(skill, dict) and isinstance(skill.get("name"), str) and skill.get("level", 0) >= 1
    }
    availability = profile.get("availability") or {}
    required = _required_skills(analysis)
    expectations = {_skill_key(k): v for k, v in (analysis.get("levels") or {}).items()}
    projects = "\n".join(
        p.get("name", "") + " " + p.get("detail", "") for p in profile.get("projects", [])
    ).casefold()
    extra = profile.get("extra") or {}
    experience = "\n".join(extra.get(k, "") for k in ("internships", "awards", "portfolio"))
    breakdown = []
    for skill in required:
        key = _skill_key(skill)
        target = expectations.get(key, 3)
        options = list(dict.fromkeys([key, *alternatives(key)]))
        level = max(levels.get(k, 0) for k in options)
        evidence = any(_evidence(projects, k) for k in options)
        breakdown.append(
            {
                "skill": skill,
                "level": level,
                "target": target,
                "explicit": key in expectations,
                "project": evidence,
                "experience": any(_evidence(experience, k) for k in options),
            }
        )
    matched = [r["skill"] for r in breakdown if r["level"] >= r["target"]]
    missing = [r["skill"] for r in breakdown if r["level"] < r["target"]]
    preferred = analysis.get("preferred_skills", [])
    bonus = [s for s in preferred if levels.get(_skill_key(s), 0) >= 2]
    score = None
    score_parts = []
    if required:
        core = sum(min(1, r["level"] / r["target"]) for r in breakdown) / len(required)
        project = sum(r["project"] for r in breakdown) / len(required)
        practice = sum(r["experience"] for r in breakdown) / len(required)
        core_weight = 60 if preferred else 70
        factors = [
            ("required", core_weight, core_weight * core),
            ("projects", 20, 20 * project),
            ("experience", 10, 10 * practice),
        ]
        if preferred:
            factors.append(("preferred", 10, 10 * len(bonus) / len(preferred)))
        score = round(sum(points for _, _, points in factors))
        score_parts = [
            {"key": key, "maximum": maximum, "points": round(points, 1)}
            for key, maximum, points in factors
        ]

    reasons = []
    time_checks = []
    if not analysis:
        return {
            "score": None,
            "matched_skills": [],
            "missing_skills": [],
            "time_status": "unknown",
            "core_skills_eligible": False,
            "hard_requirements_eligible": False,
            "teacher_eligible": False,
            "eligibility_reasons": ["岗位尚未完成分析，暂不可邀请。"],
            "time_reasons": ["岗位尚未完成分析，时间条件待确认。"],
            "learning_suggestion": "先完成岗位分析，再查看能力差距。",
        }

    time_status = "eligible"
    for job_key, student_key, units in (
        ("days_per_week", "days_per_week", "每周天数"),
        ("minimum_months", "months", "连续月数"),
    ):
        required_time = analysis.get(job_key)
        if type(required_time) is not int or required_time <= 0:
            continue
        available_time = availability.get(student_key)
        if type(available_time) is not int or available_time <= 0:
            available_time = None
            status = "unknown"
            if time_status != "ineligible":
                time_status = "unknown"
            reasons.append(f"{units}要求至少为 {required_time}，学生尚未填写。")
        elif available_time < required_time:
            status = "ineligible"
            time_status = "ineligible"
            reasons.append(f"{units}要求至少为 {required_time}，当前可实习 {available_time}。")
        else:
            status = "eligible"
            reasons.append(f"{units}要求至少为 {required_time}，当前可实习 {available_time}，已满足。")
        time_checks.append({"key": job_key, "required": required_time, "available": available_time, "status": status})
    if not reasons:
        time_status = "unspecified"
        reasons.append("企业未明确最低实习时间，请与招聘方确认。")

    unreported = [r["skill"] for r in breakdown if not r["level"]]
    suggestion = (
        f"优先补充 {missing[0]}，完成一个相关练习并记录过程。"
        if missing
        else "补充可核实的项目成果，为面试准备一个完整案例。"
    )
    core_skills_eligible = bool(required) and not missing
    hard_requirements_eligible = time_status in ("eligible", "unspecified")
    eligibility_reasons = []
    if not required:
        eligibility_reasons.append("岗位未明确必备技能，暂不可邀请")
    if missing:
        eligibility_reasons.append("必备技能未达标：" + "、".join(missing))
    if time_status == "ineligible":
        eligibility_reasons.append("未达到岗位最低实习时间")
    elif time_status == "unknown":
        eligibility_reasons.append("尚未补齐岗位要求的实习时间")
    return {
        "has_profile": bool(levels or projects.strip() or experience.strip()),
        "unreported": unreported,
        "score": score,
        "score_parts": score_parts,
        "time_checks": time_checks,
        "breakdown": breakdown,
        "bonus": bonus,
        "matched_skills": matched,
        "missing_skills": missing,
        "time_status": time_status,
        "core_skills_eligible": core_skills_eligible,
        "hard_requirements_eligible": hard_requirements_eligible,
        "teacher_eligible": core_skills_eligible and hard_requirements_eligible,
        "eligibility_reasons": eligibility_reasons,
        "time_reasons": reasons,
        "learning_suggestion": suggestion,
    }


def explain_student_match(job: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    """Add private preference and manual-review signals without changing eligibility."""
    analysis = job.get("analysis") or {}
    result = compare_profile(analysis, profile)
    extra = profile.get("extra") or {}
    preferences = []
    for key, field in (("city", "location"), ("target", "title"), ("interests", "description")):
        configured = extra.get(key) or ""
        terms = [_skill_key(term) for term in re.split(r"[、，,;/；]", configured) if term.strip()]
        text = _skill_key(job.get(field) or "")
        status = (
            "not_set" if not terms else "not_available" if not text else
            "keyword_match" if any(term in text for term in terms) else "review"
        )
        preferences.append({"key": key, "status": status})
    breakdown = result.get("breakdown", [])
    result["skill_counts"] = {
        "met": len(result["matched_skills"]),
        "below": sum(0 < row["level"] < row["target"] for row in breakdown),
        "unreported": sum(row["level"] == 0 for row in breakdown),
        "project_mentions": sum(row["project"] for row in breakdown),
        "experience_mentions": sum(row["experience"] for row in breakdown),
    }
    result["preference_checks"] = preferences
    result["qualification_checks"] = [
        {
            "key": "education",
            "requirement": analysis.get("education") or "",
            "has_material": any((extra.get("school"), profile.get("major"), profile.get("grade"))),
        },
        {
            "key": "experience",
            "requirement": analysis.get("experience") or "",
            "has_material": bool(profile.get("projects") or any(extra.get(key) for key in ("internships", "awards", "portfolio"))),
        },
    ]
    return result
