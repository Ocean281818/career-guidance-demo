"""Descriptive statistics for verified vacancies and public feed snapshots."""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from itertools import chain
from statistics import median
from urllib.parse import parse_qsl, urlencode, urlsplit

from .job_feeds import CACHE_LIFETIME, sources as recruitment_sources


CHINA = timezone(timedelta(hours=8))
PUBLIC_SAMPLE_SOURCES = {"xiaozhaobao", "weloveinterns"}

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
    if parts.scheme not in ("https", "http") or not parts.hostname or parts.username is not None:
        return ""
    query = sorted(
        (key, val) for key, val in parse_qsl(parts.query)
        if not key.startswith("utm_") and key not in {"ref", "source", "from"}
    )
    path = parts.path.rstrip("/")
    # The open internships index anchors each vacancy within one page.
    fragment = "#" + parts.fragment if parts.hostname == "weloveinterns.org" and path == "/positions" else ""
    return parts.netloc.lower() + path + ("?" + urlencode(query) if query else "") + fragment


def _publication_day(value: str) -> date | None:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}(?:[ T].*)?", value):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _top(counter: Counter, size: int | None) -> list[dict]:
    return [
        {"name": name, "count": count}
        for name, count in sorted(counter.items(), key=lambda entry: (-entry[1], entry[0]))[:size]
    ]


_SALARY = re.compile(
    r"\s*(\d+(?:\.\d+)?)\s*([kK千万元]?)"
    r"(?:\s*(?:-|–|—|~|至)\s*(\d+(?:\.\d+)?)\s*([kK千万元]?))?"
    r"\s*(?:元\s*)?(?:/\s*|每\s*)(天|日|月|年|小时)"
    r"(?:\s*[·×xX]\s*(\d{1,2})\s*薪)?\s*"
)


def _salary_range(text: str) -> tuple[str, float, float] | None:
    normalized = unicodedata.normalize("NFKC", text)
    found = _SALARY.fullmatch(normalized)
    if not found:
        return None
    low, low_unit, high, high_unit, period, paychecks = found.groups()
    if paychecks and (period != "月" or not 1 <= int(paychecks) <= 24):
        return None
    factor = {"": 1, "元": 1, "k": 1000, "千": 1000, "万": 10000}
    first = float(low) * factor[(low_unit or high_unit or "").lower()]
    second = float(high) * factor[(high_unit or low_unit or "").lower()] if high else first
    if not 0 < first <= second <= 100_000_000:
        return None
    return {"日": "日薪", "天": "日薪", "月": "月薪", "年": "年薪", "小时": "时薪"}[period], first, second


def _recruitment_type(label: str) -> str:
    label = unicodedata.normalize("NFKC", label)
    if "实习" in label or re.search(r"\bintern(ship)?s?\b", label, re.I):
        return "internship"
    if re.search(r"校招|校园招聘|应届|毕业生|春招|秋招|20\d{2}\s*届", label):
        return "graduate"
    return ""


def _city_name(value: str) -> str:
    return re.sub(r"^(北京|上海|天津|重庆)市$", r"\1", value.strip())


def _locations(text: str) -> tuple[str, ...]:
    return tuple(dict.fromkeys(
        _city_name(item)
        for item in re.split(r"[/、,;\n]+", unicodedata.normalize("NFKC", text))
        if item.strip() and "待确认" not in item and item.strip() != "新加坡"
    ))


_MENTIONS = {
    "Python": r"(?<![a-z0-9])python(?![a-z0-9])",
    "Java": r"(?<![a-z0-9])java(?![a-z0-9])",
    "SQL": r"(?<![a-z0-9])(?:sql|mysql|postgresql)(?![a-z0-9])",
    "Excel": r"(?<![a-z0-9])excel(?![a-z0-9])",
    "CAD": r"(?<![a-z0-9])(?:auto)?cad(?![a-z0-9])",
    "PLC": r"(?<![a-z0-9])plc(?![a-z0-9])",
    "Linux": r"(?<![a-z0-9])linux(?![a-z0-9])",
    "数据分析": "数据分析|统计分析",
    "项目管理": "项目管理|项目进度管理",
    "设备维护": "设备维护|设备维修|设备保养",
    "团队协作": "团队协作|团队合作",
    "英语": "英语|英文",
}


def _cached_jobs(db, now: datetime):
    allowed = {
        source.id: source for source in recruitment_sources()
        if source.mode == "automatic" and source.id in PUBLIC_SAMPLE_SOURCES
    }
    for row in db.execute("SELECT source, jobs_json FROM job_feed_cache"):
        source = allowed.get(row["source"])
        if source is None:
            continue
        for job in json.loads(row["jobs_json"]):
            observed = job["observed"]
            if not 0 <= now.timestamp() - observed < CACHE_LIFETIME:
                continue
            yield {
                **job,
                "source_name": source.name,
                "source_date": job["published_at"],
                "last_synced_on": datetime.fromtimestamp(observed, CHINA).date().isoformat(),
            }


def public_market(db, *, days: int = 30, city: str = "", recruitment: str = "",
                  today: date | None = None, include_synced: bool = False,
                  skill_limit: int | None = 10) -> dict:
    """Count public listings by publication date within the available samples."""
    now = datetime.now(CHINA)
    today = today or now.date()
    today_key = today.isoformat()
    city = _city_name(city)
    start = today - timedelta(days=days - 1)
    previous_start = start - timedelta(days=days)
    skills: Counter = Counter()
    mentions: Counter = Counter()
    cities: Counter = Counter()
    categories: Counter = Counter()
    published: Counter = Counter()
    sources: dict[tuple[str, str], dict] = {}
    undated_sources: dict[str, dict] = {}
    seen: dict[str, set] = defaultdict(set)
    salary_disclosed = 0
    salary_ranges: dict[str, list[tuple[float, float]]] = {}
    previous_count = 0
    undated_count = 0
    unverified_count = 0
    synced_count = 0
    options: set[str] = set()
    rows = db.execute(
        """SELECT title, company, location, source_url, source_name, source_date,
                  analysis_json, salary, deadline, verification_status, verified_at
           FROM jobs
           WHERE data_kind='public' AND archived=0 AND source_closed=0
             AND verification_status IN ('open', 'unverified')
             AND NOT (verified_at='' AND source_name LIKE '%职业参考')
           ORDER BY CASE verification_status WHEN 'open' THEN 0 ELSE 1 END,
                    verified_at DESC, source_date DESC, id DESC""",
    )
    verified, pending = [], []
    for job in rows:
        if job["verification_status"] == "open" and job["verified_at"]:
            verified.append(("verified", dict(job)))
        else:
            pending.append(("pending", dict(job)))

    cached = (("synced", job) for job in _cached_jobs(db, now)) if include_synced else ()
    for basis, job in chain(verified, cached, pending):
        synced = basis == "synced"
        job_type = _recruitment_type(job["title"] + " " + (job["batch"] if synced else job["source_name"]))
        if not job_type or (job["deadline"] and job["deadline"] < today_key):
            continue
        locations = _locations(job["location"])
        source_key = _source_key(job["source_url"])
        if not source_key or (not synced and not locations):
            continue
        post_day = _publication_day(job["source_date"])
        if post_day is None:
            bucket = "undated"
        elif start <= post_day <= today:
            bucket = "current"
        elif basis == "verified" and previous_start <= post_day < start:
            bucket = "previous"
        else:
            continue
        if recruitment and recruitment != job_type:
            continue
        if bucket == "current" and basis != "pending":
            options.update(locations)
        if city and city not in locations:
            continue
        identities = {source_key}
        if job["company"] and locations:
            identities.add((_normalize(job["company"]), _normalize(job["title"]), tuple(sorted(locations))))
        if seen[bucket] & identities:
            continue
        seen[bucket].update(identities)
        if basis == "pending":
            unverified_count += 1
            continue
        if bucket == "previous":
            previous_count += 1
            continue

        source_name = job["source_name"] or "公开招聘页"
        if synced and post_day is None:
            source = undated_sources.setdefault(source_name, {
                "name": source_name, "count": 0, "example_url": job["source_url"],
            })
            source["count"] += 1
        if post_day is None:
            if not synced:
                undated_count += 1
            continue

        published[post_day] += 1
        categories[job_type] += 1
        cities.update(locations)
        source = sources.setdefault((basis, source_name), {
            "name": source_name,
            "basis": basis,
            "count": 0,
            "example_url": job["source_url"],
            "last_verified_on": job["verified_at"][:10] if not synced else None,
            "last_synced_on": job.get("last_synced_on"),
        })
        source["count"] += 1
        if synced:
            source["last_synced_on"] = max(source["last_synced_on"], job["last_synced_on"])
        parsed_salary = _salary_range(job["salary"])
        if parsed_salary:
            salary_disclosed += 1
            unit, low, high = parsed_salary
            salary_ranges.setdefault(unit, []).append((low, high))
        if synced:
            synced_count += 1
            text = _normalize(job["title"] + " " + job["summary"])
            mentions.update(name for name, pattern in _MENTIONS.items() if re.search(pattern, text))
        else:
            analysis = json.loads(job["analysis_json"] or "{}")
            skills.update({_normalize(name) for name in analysis.get("required_skills") or [] if isinstance(name, str) and name.strip()})

    sample_count = sum(published.values())
    verified_count = sample_count - synced_count
    weeks: Counter = Counter()
    for day, count in published.items():
        weeks[max(start, day - timedelta(days=day.weekday())).isoformat()] += count
    return {
        "period": {"from": start.isoformat(), "through": today_key, "days": days},
        "sample_count": sample_count,
        "synced_count": synced_count,
        "undated_sources": sorted(undated_sources.values(), key=lambda row: (-row["count"], row["name"])),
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
            {**row, "rate": round(row["count"] / verified_count * 100)} for row in _top(skills, skill_limit)
        ],
        "skill_mentions": _top(mentions, skill_limit),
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
