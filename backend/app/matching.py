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
                after = text[match.end():match.end() + 10]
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


def compare_profile(analysis: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any]:
    skills = {
        _skill_key(skill["name"])
        for skill in profile.get("skills", [])
        if isinstance(skill, dict) and isinstance(skill.get("name"), str) and skill.get("level", 0) >= 2
    }
    availability = profile.get("availability") or {}
    required = _required_skills(analysis)
    matched = [skill for skill in required if _skill_key(skill) in skills]
    missing = [skill for skill in required if _skill_key(skill) not in skills]
    reasons = []
    if not analysis:
        return {
            "score": None,
            "matched_skills": [],
            "missing_skills": [],
            "time_status": "unknown",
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
            if time_status != "ineligible":
                time_status = "unknown"
            reasons.append(f"{units}要求至少为 {required_time}，学生尚未填写。")
        elif available_time < required_time:
            time_status = "ineligible"
            reasons.append(f"{units}要求至少为 {required_time}，当前可实习 {available_time}。")
        else:
            reasons.append(f"{units}要求至少为 {required_time}，当前可实习 {available_time}，已满足。")
    if not reasons:
        reasons.append("岗位没有明确的最低实习时长要求。")

    suggestion = f"优先补充 {missing[0]}，完成一个相关练习并记录过程。" if missing else "补充可核实的项目成果，为面试准备一个完整案例。"
    return {
        "score": round(100 * len(matched) / len(required)) if required else None,
        "matched_skills": matched,
        "missing_skills": missing,
        "time_status": time_status,
        "time_reasons": reasons,
        "learning_suggestion": suggestion,
    }
