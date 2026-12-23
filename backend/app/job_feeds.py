from __future__ import annotations

import asyncio
import functools
import json
import re
import time
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx

from .config import settings
from .db import get_db
from .privacy import remove_contacts


XIAOZHAOBAO = "https://xiaozhaobao.com.cn"
XIAOZHAOBAO_API = XIAOZHAOBAO + "/api/open/v1/jobs"
GREENHOUSE_API = "https://boards-api.greenhouse.io/v1/boards"
CHECK_INTERVAL = 6 * 60 * 60
MANUAL_INTERVAL = 10 * 60
CACHE_LIFETIME = 7 * 24 * 60 * 60
REFRESH_LEASE = 2 * 60
MAX_RESULTS = 48
MAX_RESPONSE_BYTES = 1024 * 1024
UTC = timezone.utc
CHINA = timezone(timedelta(hours=8))
XIAOZHAOBAO_QUERIES = ({"q": "人工智能"}, {"q": "算法", "batch": "实习"}, {"q": "机器学习"})
BOARD_TOKEN = re.compile(r"[a-zA-Z0-9_-]{1,60}")
CHANNELS = (
    ("university", "高校就业网 · 浙江大学", "https://www.career.zju.edu.cn/"),
    ("ncss", "国家大学生就业服务平台（24365）", "https://www.ncss.cn/"),
    ("guopin", "国聘校招", "https://xiaoyuan.iguopin.com/"),
    ("boss", "BOSS 直聘", "https://www.zhipin.com/"),
    ("shixiseng", "实习僧", "https://www.shixiseng.com/"),
    ("nowcoder", "牛客招聘", "https://www.nowcoder.com/jobs"),
)


@dataclass(frozen=True)
class Feed:
    id: str
    name: str
    url: str
    mode: str
    company: str = ""


def sources() -> list[Feed]:
    feeds = [Feed("xiaozhaobao", "校招宝", XIAOZHAOBAO, "automatic" if settings.xiaozhaobao_feed_enabled else "link_only")]
    approved_boards: dict[str, str] = {}
    for item in settings.greenhouse_boards.split(","):
        token, separator, company = item.strip().partition("=")
        if separator and BOARD_TOKEN.fullmatch(token) and company.strip():
            approved_boards[token] = company.strip()[:160]
    for token, company in list(approved_boards.items())[:4]:
        feeds.append(Feed(f"greenhouse:{token}", f"{company}招聘官网", f"https://job-boards.greenhouse.io/{token}", "automatic", company))
    feeds.extend(Feed(identifier, name, url, "link_only") for identifier, name, url in CHANNELS)
    return feeds


def _iso(timestamp: int | None) -> str | None:
    return datetime.fromtimestamp(timestamp, UTC).isoformat() if timestamp is not None else None


def _timestamp() -> int:
    return int(time.time())


def _text(value: object, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _date(value: object) -> str:
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    return ""


def _dedupe_key(job: dict) -> tuple:
    # The same employer can publish different posts with the same title in separate cities or cycles.
    values = tuple(
        " ".join(unicodedata.normalize("NFKC", job[field]).casefold().split())
        for field in ("company", "title", "location", "batch", "published_at")
    )
    return values if all(values) else (job["id"],)


def _combine(jobs: list[dict]) -> list[dict]:
    by_id: dict[str, dict] = {}
    for job in jobs:
        by_id.setdefault(job["id"], job)
    by_identity: dict[tuple, dict] = {}
    for job in by_id.values():
        key = _dedupe_key(job)
        original = by_identity.get(key)
        if original is None:
            by_identity[key] = {**job, "references": [{"source_name": job["source_name"], "source_url": job["source_url"]}]}
        else:
            ref = {"source_name": job["source_name"], "source_url": job["source_url"]}
            if ref not in original["references"]:
                original["references"].append(ref)
    return list(by_identity.values())


def _expose(job: dict, now: int) -> dict:
    today = datetime.fromtimestamp(now, CHINA).date().isoformat()
    return {
        **{key: value for key, value in job.items() if key != "observed"},
        "checked_at": _iso(job["observed"]),
        "status": "expired" if job["deadline"] and job["deadline"] < today else "source_listed",
    }


def job_feed_status() -> dict:
    now = _timestamp()
    with get_db() as db:
        cache = {row["source"]: row for row in db.execute("SELECT * FROM job_feed_cache")}
    entries = []
    all_jobs = []
    refreshed_at = None
    for source in sources():
        record = cache.get(source.id) if source.mode == "automatic" else None
        last_success = record["last_success_at"] if record else None
        jobs = [
            job for job in json.loads(record["jobs_json"])
            if now - job["observed"] < CACHE_LIFETIME
        ] if record else []
        all_jobs.extend(jobs)
        if last_success is not None and (refreshed_at is None or last_success > refreshed_at):
            refreshed_at = last_success
        entries.append({
            "id": source.id,
            "name": source.name,
            "url": source.url,
            "mode": source.mode,
            "status": record["status"] if record else ("link_only" if source.mode == "link_only" else "never"),
            "last_success_at": _iso(last_success),
            "last_checked_at": _iso(record["last_checked_at"]) if record else None,
            "next_retry_at": _iso(record["next_retry_at"]) if record and record["next_retry_at"] and record["next_retry_at"] > now else None,
            "cached_jobs": len(jobs),
            "market_eligible": False,
            "refreshing": bool(record and record["attempt_id"] and now - record["last_checked_at"] < REFRESH_LEASE),
        })
    deduped = _combine(sorted(all_jobs, key=lambda job: (job["published_at"], job["observed"]), reverse=True))
    return {"sources": entries, "refreshed_at": _iso(refreshed_at), "jobs": [_expose(job, now) for job in deduped]}


def _claim(source: Feed, now: int, force: bool) -> str | None:
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM job_feed_cache WHERE source=?", (source.id,)).fetchone()
        interval = MANUAL_INTERVAL if force else CHECK_INTERVAL
        if row:
            if row["attempt_id"] and now - row["last_checked_at"] < REFRESH_LEASE:
                return None
            if row["next_retry_at"] and row["next_retry_at"] > now:
                return None
            if row["last_success_at"] and now - row["last_success_at"] < interval and row["status"] == "ok":
                return None
        attempt_id = uuid4().hex
        db.execute(
            """INSERT INTO job_feed_cache(source,last_checked_at,attempt_id)
               VALUES(?,?,?) ON CONFLICT(source) DO UPDATE
               SET last_checked_at=excluded.last_checked_at,attempt_id=excluded.attempt_id""",
            (source.id, now, attempt_id),
        )
        return attempt_id


class FeedError(Exception):
    def __init__(self, status: str, retry_after: int = 15 * 60):
        super().__init__(status)
        self.status = status
        self.retry_after = retry_after


def _retry_after(header: str, now: int) -> int:
    try:
        if header.isascii() and header.isdigit():
            return max(15 * 60, min(86400, int(header)))
        seconds = int(parsedate_to_datetime(header).timestamp() - now)
        return max(15 * 60, min(86400, seconds))
    except (TypeError, ValueError, OverflowError):
        return 15 * 60


async def _read(client: httpx.AsyncClient, url: str, params: dict) -> dict:
    try:
        async with client.stream("GET", url, params=params) as response:
            if response.status_code == 429:
                raise FeedError("rate_limited", _retry_after(response.headers.get("retry-after", ""), _timestamp()))
            response.raise_for_status()
            raw = bytearray()
            async for chunk in response.aiter_bytes():
                raw.extend(chunk)
                if len(raw) > MAX_RESPONSE_BYTES:
                    raise FeedError("unavailable")
        payload = json.loads(raw)
        if isinstance(payload, dict):
            return payload
    except (httpx.HTTPError, ValueError):
        pass
    raise FeedError("unavailable")


def _xiaozhaobao_job(item: dict, now: int) -> dict | None:
    job_id = item.get("id")
    if type(job_id) is not int or job_id <= 0:
        return None
    url = _text(item.get("url"), 1024)
    try:
        link = urlsplit(url)
        if (
            link.scheme != "https" or link.netloc != "xiaozhaobao.com.cn"
            or link.path != f"/job/{job_id}" or parse_qs(link.query).get("ref") != ["api"]
        ):
            return None
    except ValueError:
        return None
    title = _text(item.get("position"), 160)
    company = _text(item.get("company"), 160)
    if not title or not company or item.get("has_apply_entry") is not True:
        return None
    return {
        "id": f"xiaozhaobao:{job_id}",
        "title": title,
        "company": company,
        "location": _text(item.get("city"), 160),
        "summary": remove_contacts(_text(item.get("summary"), 240)),
        "salary": _text(item.get("salary"), 100),
        "deadline": _date(item.get("deadline")),
        "published_at": _date(item.get("publish_date")),
        "source_name": "校招宝",
        "source_url": url,
        "batch": _text(item.get("batch"), 80),
        "education": _text(item.get("education"), 80),
        "observed": now,
    }


def _greenhouse_job(item: dict, source: Feed, now: int) -> dict | None:
    token = source.id.split(":")[1]
    job_id = item.get("id")
    if type(job_id) is not int or job_id <= 0:
        return None
    title = _text(item.get("title"), 160)
    if not title:
        return None
    location = item.get("location")
    return {
        "id": f"{source.id}:{job_id}",
        "title": title,
        "company": source.company,
        "location": _text(location.get("name"), 160) if isinstance(location, dict) else "",
        "summary": "",
        "salary": "",
        "deadline": "",
        "published_at": "",
        "source_name": source.name,
        "source_url": f"https://job-boards.greenhouse.io/{token}/jobs/{job_id}",
        "batch": "",
        "education": "",
        "observed": now,
    }


async def _collect(source: Feed, client: httpx.AsyncClient, now: int) -> tuple[list[dict], int, FeedError | None]:
    if source.id == "xiaozhaobao":
        calls = [(XIAOZHAOBAO_API, {**q, "size": 12, "sort": "latest"}, "results") for q in XIAOZHAOBAO_QUERIES]
        parse = _xiaozhaobao_job
    else:
        token = source.id.split(":")[1]
        calls = [(f"{GREENHOUSE_API}/{token}/jobs", {"content": "false"}, "jobs")]
        parse = functools.partial(_greenhouse_job, source=source)
    successful = 0
    failure = None
    jobs = []
    for url, params, key in calls:
        try:
            payload = await _read(client, url, params)
            items = payload.get(key)
            if not isinstance(items, list):
                raise FeedError("unavailable")
            for item in items[:MAX_RESULTS]:
                if isinstance(item, dict) and (job := parse(item, now=now)):
                    jobs.append(job)
            successful += 1
        except FeedError as exc:
            failure = exc
            if exc.status == "rate_limited":
                break
    return jobs, successful, failure


def _complete(source: Feed, attempt_id: str, jobs: list[dict], successful: int, failure: FeedError | None, now: int) -> None:
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        record = db.execute("SELECT * FROM job_feed_cache WHERE source=? AND attempt_id=?", (source.id, attempt_id)).fetchone()
        if not record:
            return
        if successful and not failure:
            # Retire only a search result. A missing result is not evidence that a position closed.
            cached = jobs
        else:
            continue_using = [job for job in json.loads(record["jobs_json"]) if now - job["observed"] < CACHE_LIFETIME]
            cached = jobs + continue_using
        deduped: dict[str, dict] = {}
        for job in cached:
            deduped.setdefault(job["id"], job)
        status = failure.status if failure and (not successful or failure.status == "rate_limited") else ("partial" if failure else "ok")
        db.execute(
            """UPDATE job_feed_cache SET jobs_json=?,last_success_at=?,status=?,next_retry_at=?,attempt_id=NULL
               WHERE source=? AND attempt_id=?""",
            (
                json.dumps(list(deduped.values())[:MAX_RESULTS], ensure_ascii=False),
                now if successful else record["last_success_at"], status,
                now + failure.retry_after if failure else None, source.id, attempt_id,
            ),
        )


async def _refresh(source: Feed, client: httpx.AsyncClient, force: bool) -> None:
    now = _timestamp()
    attempt_id = _claim(source, now, force)
    if not attempt_id:
        return
    try:
        async with asyncio.timeout(32):
            jobs, successful, failure = await _collect(source, client, now)
    except TimeoutError:
        jobs, successful, failure = [], 0, FeedError("unavailable")
    _complete(source, attempt_id, jobs, successful, failure, _timestamp())


async def refresh_job_feeds(force: bool = False) -> dict:
    async with httpx.AsyncClient(timeout=httpx.Timeout(8), follow_redirects=False) as client:
        await asyncio.gather(*(_refresh(source, client, force) for source in sources() if source.mode == "automatic"))
    return job_feed_status()


if __name__ == "__main__":
    result = asyncio.run(refresh_job_feeds())
    print(json.dumps(result["sources"], ensure_ascii=False))
