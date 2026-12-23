"""Descriptive statistics for published, verified recruitment samples."""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from statistics import median
from urllib.parse import parse_qsl, urlencode, urlsplit


REPORTS = [
    {
        "title": "2026 年重点产业（人工智能）领域急需紧缺岗位需求目录",
        "publisher": "北京市海淀区人力资源和社会保障局",
        "region": "北京海淀",
        "period": "2026 年度",
        "released": "2026-11-18",
        "summary": "调研 100 家人工智能企业，目录收录 57 个急需紧缺岗位，涵盖研发、应用、基础支撑和商业支撑等类型。",
        "scope": "覆盖报告调研范围内的人工智能岗位。报告覆盖多个工作年限。",
        "url": "https://zyk.bjhd.gov.cn/jbdt/auto4496_51791/auto4496_52699/auto4496/auto4496/202611/t20261112_4834511.shtml",
    },
    {
        "title": "福建省人力资源市场 2026 年第三季度职业供求状况分析",
        "publisher": "福建省劳动就业服务局",
        "region": "福建省",
        "period": "2026 年第三季度",
        "released": "2026-10-27",
        "summary": "报告口径的职业供求总体求人倍率由第二季度 1.20 升至第三季度 1.23。熟练工由 2.13 升至 2.22，无技能要求的一般劳动力由 0.91 升至 0.97。",
        "scope": "全省九个设区市及部分县市区的人力资源市场职业供求登记，涵盖全部职业及工作年限。",
        "url": "https://rst.fujian.gov.cn/zw/tjxx/tjfx/202610/t20261027_7241042.htm",
        "previous_url": "https://rst.fujian.gov.cn/zw/tjxx/tjfx/202608/t20260803_7195369.htm",
        "demand": 273157,
        "seekers": 221852,
    },
]


def _normalize(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def _source_key(value: str) -> str:
    try:
        parts = urlsplit(value)
    except ValueError:
        return ""
    if parts.scheme not in ("https", "http") or not parts.hostname:
        return ""
    query = sorted(
        (key, val) for key, val in parse_qsl(parts.query)
        if not key.startswith("utm_") and key not in {"ref", "source", "from"}
    )
    return parts.netloc.lower() + parts.path.rstrip("/") + ("?" + urlencode(query) if query else "")


def _publication_day(value: str) -> date | None:
    if len(value) < 10:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _top(counter: Counter, size: int) -> list[dict]:
    return [
        {"name": name, "count": count}
        for name, count in sorted(counter.items(), key=lambda entry: (-entry[1], entry[0]))[:size]
    ]


_SALARY = re.compile(
    r"\s*(\d+(?:\.\d+)?)\s*([kK千万元]?)"
    r"(?:\s*(?:-|–|—|~|至)\s*(\d+(?:\.\d+)?)\s*([kK千万元]?))?"
    r"\s*(?:元\s*)?(?:/\s*|每\s*)(天|日|月|年|小时)\s*"
)


def _salary_range(text: str) -> tuple[str, float, float] | None:
    found = _SALARY.fullmatch(unicodedata.normalize("NFKC", text))
    if not found:
        return None
    low, low_unit, high, high_unit, period = found.groups()
    factor = {"": 1, "元": 1, "k": 1000, "千": 1000, "万": 10000}
    first = float(low) * factor[(low_unit or high_unit or "").lower()]
    second = float(high) * factor[(high_unit or low_unit or "").lower()] if high else first
    if not 0 < first <= second <= 100_000_000:
        return None
    return {"日": "日薪", "天": "日薪", "月": "月薪", "年": "年薪", "小时": "时薪"}[period], first, second


def public_market(db, *, days: int = 30, city: str = "", recruitment: str = "", today: date | None = None) -> dict:
    """Aggregate verified public vacancies. Job counts represent listings, never people."""
    today = today or datetime.now(timezone(timedelta(hours=8))).date()
    start = today - timedelta(days=days - 1)
    previous_start = start - timedelta(days=days)
    skills: Counter = Counter()
    cities: Counter = Counter()
    categories: Counter = Counter()
    published: Counter = Counter()
    sources: dict[str, dict] = {}
    seen_urls = set()
    seen_openings = set()
    salary_disclosed = 0
    salary_ranges: dict[str, list[tuple[float, float]]] = {}
    previous_count = 0
    undated_count = 0
    unverified_count = 0
    options: set[str] = set()
    rows = db.execute(
        """SELECT title, company, location, source_url, source_name, source_date,
                  analysis_json, salary, verification_status, verified_at
           FROM jobs
           WHERE data_kind='public' AND archived=0 AND source_closed=0
             AND verification_status IN ('open', 'unverified')
             AND NOT (verified_at='' AND source_name LIKE '%职业参考')
             AND (deadline='' OR deadline>=?)
           ORDER BY CASE verification_status WHEN 'open' THEN 0 ELSE 1 END,
                    verified_at DESC, source_date DESC, id DESC""",
        (today.isoformat(),),
    )
    for job in rows:
        label = job["title"] + " " + job["source_name"]
        job_type = (
            "internship" if "实习" in label or re.search(r"\bintern(ship)?s?\b", label, re.I)
            else "graduate" if any(word in label for word in ("校招", "应届", "毕业生"))
            else ""
        )
        if not job_type:
            continue
        locations = tuple(dict.fromkeys(
            item.strip()
            for item in re.split(r"[/、，,]+", job["location"])
            if item.strip() and "待确认" not in item and item.strip() != "新加坡"
        ))
        source_key = _source_key(job["source_url"])
        if not locations or not source_key:
            continue
        key = (_normalize(job["company"]), _normalize(job["title"]), tuple(sorted(map(_normalize, locations))))
        if source_key in seen_urls or key in seen_openings:
            continue
        seen_urls.add(source_key)
        seen_openings.add(key)
        options.update(locations)
        if (city and city not in locations) or (recruitment and recruitment != job_type):
            continue
        post_day = _publication_day(job["source_date"])
        if job["verification_status"] != "open" or not job["verified_at"]:
            if post_day is None or start <= post_day <= today:
                unverified_count += 1
            continue
        if post_day is None:
            undated_count += 1
            continue
        if previous_start <= post_day < start:
            previous_count += 1
        if not start <= post_day <= today:
            continue
        published[post_day] += 1
        categories[job_type] += 1
        cities.update(locations)
        source = sources.setdefault(job["source_name"] or "公开招聘页", {
            "name": job["source_name"] or "公开招聘页",
            "count": 0,
            "example_url": job["source_url"],
            "last_verified_on": job["verified_at"][:10],
        })
        source["count"] += 1
        parsed_salary = _salary_range(job["salary"])
        if parsed_salary:
            salary_disclosed += 1
            unit, low, high = parsed_salary
            salary_ranges.setdefault(unit, []).append((low, high))
        analysis = json.loads(job["analysis_json"] or "{}")
        skills.update({_normalize(name) for name in analysis.get("required_skills") or [] if isinstance(name, str) and name.strip()})

    sample_count = sum(published.values())
    weeks: Counter = Counter()
    for day, count in published.items():
        weeks[max(start, day - timedelta(days=day.weekday())).isoformat()] += count
    return {
        "period": {"from": start.isoformat(), "through": today.isoformat(), "days": days},
        "sample_count": sample_count,
        "previous_count": previous_count,
        "unverified_count": unverified_count,
        "undated_count": undated_count,
        "salary_disclosed": salary_disclosed,
        "salary_disclosure_rate": round(salary_disclosed / sample_count * 100) if sample_count else None,
        "salaries": [
            {
                "unit": unit,
                "count": len(items),
                "median_low": round(median(low for low, _ in items)) if len(items) >= 5 else None,
                "median_high": round(median(high for _, high in items)) if len(items) >= 5 else None,
            }
            for unit, items in sorted(salary_ranges.items())
        ],
        "skills": [
            {**row, "rate": round(row["count"] / sample_count * 100)} for row in _top(skills, 10)
        ],
        "cities": _top(cities, 10),
        "city_options": sorted(options),
        "categories": {
            "internship": categories["internship"],
            "graduate": categories["graduate"],
        },
        "weeks": [{"from": week, "count": count} for week, count in sorted(weeks.items())],
        "sources": sorted(sources.values(), key=lambda row: (-row["count"], row["name"])),
        "reports": REPORTS,
        "supply_demand_status": "insufficient_data",
    }
