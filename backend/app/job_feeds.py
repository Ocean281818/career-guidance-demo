from __future__ import annotations

import asyncio
import functools
import json
import re
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html import unescape
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import uuid4

import httpx

from .config import settings
from .db import get_db
from .privacy import remove_contacts
from . import we_love_interns


XIAOZHAOBAO = "https://xiaozhaobao.com.cn"
XIAOZHAOBAO_API = XIAOZHAOBAO + "/api/open/v1/jobs"
ZJU = "https://www.career.zju.edu.cn"
PKU = "https://scc.pku.edu.cn"
ZJU_API = ZJU + "/jyxt/wzsy/getZpztzwList.zf"
PKU_API = PKU + "/f/recruitmentinfo/ajax_frontRecruitinfo"
ZJU_JOB_SECTION = "2B2921EE10ED2DE8E0653A68DD0E9B18"
GREENHOUSE_API = "https://boards-api.greenhouse.io/v1/boards"
CHECK_INTERVAL = 6 * 60 * 60
MANUAL_INTERVAL = 10 * 60
CACHE_LIFETIME = 7 * 24 * 60 * 60
REFRESH_LEASE = 2 * 60
MAX_RESULTS = 48
MAX_RESPONSE_BYTES = 1024 * 1024
MAX_BOARD_DETAILS = 12
MAX_CLOSURE_CHECKS = 4
BOARD_DETAIL_BATCH = 4
UTC = timezone.utc
CHINA = timezone(timedelta(hours=8))
XIAOZHAOBAO_PAGE_SIZE = 50
BOARD_TOKEN = re.compile(r"[a-zA-Z0-9_-]{1,60}")
CHANNELS = (
    ("ncss", "国家大学生就业服务平台（24365）", "https://www.ncss.cn/"),
    ("jobonline", "人社部就业在线", "https://www.jobonline.cn/"),
    ("guopin", "国聘校招", "https://xiaoyuan.iguopin.com/"),
    ("boss", "BOSS 直聘", "https://www.zhipin.com/"),
    ("zhaopin", "智联校园", "https://xiaoyuan.zhaopin.com/"),
    ("51job", "前程无忧校招", "https://xy.51job.com/default-xs.php"),
    ("yingjiesheng", "应届生求职网", "https://www.yingjiesheng.com/"),
    ("shixiseng", "实习僧", "https://www.shixiseng.com/"),
    ("nowcoder", "牛客招聘", "https://www.nowcoder.com/jobs"),
    ("liepin", "猎聘", "https://campus.liepin.com/"),
    ("lagou", "拉勾招聘", "https://www.lagou.com/"),
)


@dataclass(frozen=True)
class Feed:
    id: str
    name: str
    url: str
    mode: str
    company: str = ""
    publish: bool = False
    license_name: str = ""
    license_url: str = ""


def sources() -> list[Feed]:
    feeds = [Feed("xiaozhaobao", "校招宝", XIAOZHAOBAO, "automatic" if settings.xiaozhaobao_feed_enabled else "link_only")]
    feeds.append(Feed("weloveinterns", "甲辰计划 · We Love Interns", we_love_interns.INDEX_URL,
                      "automatic" if settings.we_love_interns_enabled else "link_only",
                      license_name=we_love_interns.LICENSE_NAME, license_url=we_love_interns.LICENSE_URL))
    feeds.extend((
        Feed("university", "高校就业网 · 浙江大学", ZJU + "/", "automatic" if settings.zju_feed_enabled else "link_only"),
        Feed("pku", "高校就业网 · 北京大学", PKU + "/", "automatic" if settings.pku_feed_enabled else "link_only"),
    ))
    approved_boards: dict[str, str] = {}
    for item in settings.greenhouse_boards.split(","):
        token, separator, company = item.strip().partition("=")
        if separator and BOARD_TOKEN.fullmatch(token) and company.strip():
            approved_boards[token] = company.strip()[:160]
    publish_boards = {token.strip() for token in settings.greenhouse_publish_boards.split(",")}
    for token, company in list(approved_boards.items())[:4]:
        feeds.append(Feed(f"greenhouse:{token}", f"{company}招聘官网", f"https://job-boards.greenhouse.io/{token}",
                          "automatic", company, token in publish_boards))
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
            "market_eligible": source.publish,
            "refreshing": bool(record and record["attempt_id"] and now - record["last_checked_at"] < REFRESH_LEASE),
            **({"license_name": source.license_name, "license_url": source.license_url} if source.license_url else {}),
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


@dataclass
class Collection:
    jobs: list[dict] = field(default_factory=list)
    successful: int = 0
    failure: FeedError | None = None
    details: dict[int, dict] = field(default_factory=dict)
    closed: list[int] = field(default_factory=list)


def _retry_after(header: str, now: int) -> int:
    try:
        if header.isascii() and header.isdigit():
            return max(15 * 60, min(86400, int(header)))
        seconds = int(parsedate_to_datetime(header).timestamp() - now)
        return max(15 * 60, min(86400, seconds))
    except (TypeError, ValueError, OverflowError):
        return 15 * 60


async def _read_body(client: httpx.AsyncClient, url: str, params: dict, *, detail: bool = False, encoding: str = "query") -> bytearray:
    method = "GET" if encoding == "query" else "POST"
    request_options = {"params": params} if encoding == "query" else {encoding: params}
    try:
        async with client.stream(method, url, **request_options) as response:
            if response.status_code == 429:
                raise FeedError("rate_limited", _retry_after(response.headers.get("retry-after", ""), _timestamp()))
            if detail and response.status_code in (404, 410):
                raise FeedError("gone")
            response.raise_for_status()
            raw = bytearray()
            async for chunk in response.aiter_bytes():
                raw.extend(chunk)
                if len(raw) > MAX_RESPONSE_BYTES:
                    raise FeedError("unavailable")
        return raw
    except httpx.HTTPError as exc:
        raise FeedError("unavailable") from exc


async def _read(client: httpx.AsyncClient, url: str, params: dict, *, detail: bool = False, encoding: str = "query") -> dict:
    raw = await _read_body(client, url, params, detail=detail, encoding=encoding)
    try:
        payload = json.loads(raw)
        if isinstance(payload, dict):
            return payload
    except ValueError:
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


def _source_date(value: object) -> str:
    if not isinstance(value, str) or len(value) > 48:
        return ""
    value = value.strip()
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return (moment.astimezone(CHINA) if moment.tzinfo else moment).date().isoformat()
    except (ValueError, OverflowError):
        return ""


def _zju_job(item: dict, source: Feed, now: int) -> dict | None:
    identifier = item.get("zpxxbh")
    title = _text(item.get("zwmc"), 160)
    company = _text(item.get("dwmc"), 160)
    if not isinstance(identifier, str) or not re.fullmatch(r"[0-9A-Fa-f]{32}", identifier) or not title or not company:
        return None
    link = ZJU + "/recruitment/jobDetails?" + urlencode({"zpxxbh": identifier, "lmid": ZJU_JOB_SECTION})
    return {"id": f"zju:{identifier}", "title": remove_contacts(title), "company": remove_contacts(company),
            "location": _text(item.get("gzddmc") or item.get("dwszdmc"), 160),
            "summary": remove_contacts(_text(item.get("nrbqmc") or item.get("dwhymc"), 240)), "salary": "",
            "deadline": "",
            "published_at": _source_date(item.get("fbsj")), "source_name": source.name,
            "source_url": link, "batch": "",
            "education": _text(item.get("zpxlmc"), 80), "observed": now}


def _pku_job(item: dict, source: Feed, now: int, *, batch: str) -> dict | None:
    identifier = item.get("id")
    title = _text(item.get("title"), 160)
    company = _text(item.get("corporationName"), 160)
    if not isinstance(identifier, str) or not re.fullmatch(r"[0-9A-Fa-f]{32}", identifier) or not title or not company:
        return None
    link = PKU + "/f/recruitmentinfo/show?" + urlencode({"recruitmentId": identifier})
    return {"id": f"pku:{identifier}", "title": remove_contacts(title), "company": remove_contacts(company),
            "location": "", "summary": remove_contacts(_text(item.get("majorName"), 240)), "salary": "",
            "deadline": _source_date(item.get("endTime")), "published_at": _source_date(item.get("startTime")),
            "source_name": source.name, "source_url": link, "batch": batch, "education": _text(item.get("education"), 80), "observed": now}


async def _collect_campus(source: Feed, client: httpx.AsyncClient, now: int) -> Collection:
    if source.id == "university":
        request = {"current": 1, "size": MAX_RESULTS, "xxdm": "00000", "lmid": ZJU_JOB_SECTION,
                   "keyword": "", "byzd4": "", "dwxzdm": "", "zpdxdm": "", "zpxldm": "", "nrbq": ""}
        calls = [(ZJU_API, request, "json", "code", 0, "result", "records", _zju_job)]
    else:
        calls = [
            (PKU_API, {"pageNo": 1, "pageSize": MAX_RESULTS // 2, "positionType": position_type}, "data",
             "state", 1, "object", "list", functools.partial(_pku_job, batch=batch))
            for position_type, batch in ((1, "校招"), (2, "实习"))
        ]
    collection = Collection()
    for url, params, encoding, status_field, expected, envelope, key, parse in calls:
        try:
            payload = await _read(client, url, params, encoding=encoding)
            parent = payload.get(envelope)
            items = parent.get(key) if isinstance(parent, dict) else None
            if payload.get(status_field) != expected or not isinstance(items, list):
                raise FeedError("unavailable")
            for item in items[:MAX_RESULTS]:
                if isinstance(item, dict) and (job := parse(item, source=source, now=now)):
                    collection.jobs.append(job)
            collection.successful += 1
        except FeedError as exc:
            collection.failure = exc
            if exc.status == "rate_limited":
                break
    return collection


async def _collect_we_love_interns(source: Feed, client: httpx.AsyncClient, now: int) -> Collection:
    try:
        raw = await _read_body(client, we_love_interns.INDEX_URL, {})
        positions = we_love_interns.read_positions(raw.decode("utf-8"))
    except FeedError as exc:
        return Collection(failure=exc)
    except ValueError:
        return Collection(failure=FeedError("unavailable"))
    jobs = []
    for identifier, title in list(positions.items())[:MAX_RESULTS]:
        jobs.append({"id": f"weloveinterns:{identifier}", "title": title, "company": "",
                     "location": "", "summary": "", "salary": "", "deadline": "",
                     "published_at": "", "source_name": source.name, "source_url": source.url + "#" + identifier,
                     "batch": "开源实习", "education": "", "observed": now})
    return Collection(jobs, 1)


def _greenhouse_links(source: Feed, job_id: int) -> tuple[str, str]:
    path = f"/{source.id.split(':')[1]}/jobs/{job_id}"
    return (f"https://job-boards.greenhouse.io{path}", f"https://boards.greenhouse.io{path}")


def _greenhouse_id(item: object) -> int | None:
    identifier = item.get("id") if isinstance(item, dict) else None
    return identifier if type(identifier) is int and 0 < identifier <= 2**63 - 1 else None


def _greenhouse_url(value: object, default: str) -> str:
    if not isinstance(value, str) or len(value) > 1024 or "\\" in value or any(ord(c) < 33 for c in value):
        return default
    try:
        parts = urlsplit(value)
        if parts.scheme == "https" and parts.hostname and not parts.username and not parts.password:
            return value
    except ValueError:
        pass
    return default


def _greenhouse_date(value: object) -> str:
    day = _date(value)
    if day or not isinstance(value, str) or len(value) > 48:
        return day
    try:
        moment = datetime.fromisoformat(value)
        return (moment.astimezone(CHINA) if moment.tzinfo else moment).date().isoformat()
    except (ValueError, OverflowError):
        return ""


class _JobText(HTMLParser):
    breaks = {"p", "li", "br", "div", "section", "ul", "ol", "tr", "h1", "h2", "h3", "h4"}
    hidden = {"script", "style"}

    def __init__(self):
        super().__init__()
        self.pieces: list[str] = []
        self.suppress = False

    def handle_starttag(self, tag, attrs):
        if tag in self.hidden:
            self.suppress = True
        elif tag in self.breaks:
            self.pieces.append("\n")

    def handle_endtag(self, tag):
        if tag in self.hidden:
            self.suppress = False
        elif tag in self.breaks:
            self.pieces.append("\n")

    def handle_data(self, data):
        if not self.suppress:
            self.pieces.append(data)


def _greenhouse_description(content: object) -> str:
    if not isinstance(content, str):
        return ""
    parser = _JobText()
    parser.feed(unescape(content))
    parser.close()
    lines = (" ".join(line.split()) for line in "".join(parser.pieces).splitlines())
    return remove_contacts("\n".join(line for line in lines if line)[:12000])[:12000]


def _greenhouse_job(item: dict, source: Feed, now: int) -> dict | None:
    job_id = _greenhouse_id(item)
    if job_id is None or ("internal_job_id" in item and item["internal_job_id"] is None):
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
        "deadline": _greenhouse_date(item.get("application_deadline")),
        "published_at": _greenhouse_date(item.get("first_published")),
        "source_name": source.name,
        "source_url": _greenhouse_url(item.get("absolute_url"), _greenhouse_links(source, job_id)[0]),
        "batch": "",
        "education": "",
        "observed": now,
    }


async def _collect(source: Feed, client: httpx.AsyncClient, now: int) -> Collection:
    if source.publish:
        return await _collect_published_board(source, client, now)
    if source.id in ("university", "pku"):
        return await _collect_campus(source, client, now)
    if source.id == "weloveinterns":
        return await _collect_we_love_interns(source, client, now)
    if source.id == "xiaozhaobao":
        calls = [(XIAOZHAOBAO_API, {"size": XIAOZHAOBAO_PAGE_SIZE, "sort": "latest"}, "results")]
        parse = _xiaozhaobao_job
    else:
        token = source.id.split(":")[1]
        calls = [(f"{GREENHOUSE_API}/{token}/jobs", {"content": "false"}, "jobs")]
        parse = functools.partial(_greenhouse_job, source=source)
    successful = 0
    failure = None
    jobs = []
    limit = XIAOZHAOBAO_PAGE_SIZE if source.id == "xiaozhaobao" else MAX_RESULTS
    for url, params, key in calls:
        try:
            payload = await _read(client, url, params)
            items = payload.get(key)
            if not isinstance(items, list):
                raise FeedError("unavailable")
            for item in items[:limit]:
                if isinstance(item, dict) and (job := parse(item, now=now)):
                    jobs.append(job)
            successful += 1
        except FeedError as exc:
            failure = exc
            if exc.status == "rate_limited":
                break
    return Collection(jobs, successful, failure)


async def _collect_published_board(source: Feed, client: httpx.AsyncClient, now: int) -> Collection:
    token = source.id.split(":")[1]
    endpoint = f"{GREENHOUSE_API}/{token}/jobs"
    try:
        result = await _read(client, endpoint, {"content": "false"})
        items = result.get("jobs")
        if not isinstance(items, list):
            raise FeedError("unavailable")
    except FeedError as exc:
        return Collection(failure=exc)

    # A capped cache cannot prove absence. Use the full upstream ID index only
    # when the declared total, IDs, and returned rows show the list is complete.
    listed = {_greenhouse_id(item) for item in items}
    meta = result.get("meta")
    total = meta.get("total") if isinstance(meta, dict) else None
    complete = type(total) is int and total == len(items) == len(listed) and None not in listed
    batch = Collection(successful=1, failure=None if complete else FeedError("unavailable"))
    candidates: dict[int, dict] = {}
    for item in items[:MAX_RESULTS]:
        if isinstance(item, dict) and (job := _greenhouse_job(item, source, now)):
            candidates[_greenhouse_id(item)] = job
    with get_db() as db:
        imports = {record["external_id"]: record for record in db.execute(
            """SELECT i.external_id,i.last_seen_at,j.source_closed FROM job_feed_imports i
               JOIN jobs j ON j.id=i.job_id WHERE i.source=? ORDER BY i.last_seen_at,i.external_id""",
            (source.id,),
        )}
    absent = [job_id for job_id, record in imports.items() if not record["source_closed"] and job_id not in listed]
    unseen = sorted(job_id for job_id in candidates if job_id not in imports)
    seen = sorted((job_id for job_id in candidates if job_id in imports),
                  key=lambda job_id: imports[job_id]["last_seen_at"])
    # Detail requests are deliberately bounded. Rotate unseen rows between
    # refreshes so a board with more than twelve posts eventually gets covered.
    if unseen:
        chunk_count = max(1, (len(unseen) + MAX_BOARD_DETAILS - 1) // MAX_BOARD_DETAILS)
        offset = (_timestamp() // CHECK_INTERVAL) % chunk_count * MAX_BOARD_DETAILS
        unseen = unseen[offset:] + unseen[:offset]
    active = unseen + seen
    possibly_closed = set(absent[:MAX_CLOSURE_CHECKS]) if complete else set()
    requested = sorted(possibly_closed) + active[:MAX_BOARD_DETAILS]

    async def fetch(job_id: int) -> tuple[int, dict | FeedError]:
        try:
            async with asyncio.timeout(5):
                return job_id, await _read(client, f"{endpoint}/{job_id}", {}, detail=True)
        except FeedError as exc:
            return job_id, exc
        except TimeoutError:
            return job_id, FeedError("unavailable")

    for offset in range(0, len(requested), BOARD_DETAIL_BATCH):
        for job_id, raw in await asyncio.gather(*(fetch(j) for j in requested[offset:offset + BOARD_DETAIL_BATCH])):
            if isinstance(raw, FeedError):
                if raw.status == "gone":
                    candidates.pop(job_id, None)
                    if job_id in possibly_closed:
                        batch.closed.append(job_id)
                elif (not batch.failure or raw.status == "rate_limited"
                      and (batch.failure.status != "rate_limited" or raw.retry_after > batch.failure.retry_after)):
                    batch.failure = raw
                continue
            if _greenhouse_id(raw) != job_id or not (job := _greenhouse_job(raw, source, now)):
                batch.failure = batch.failure or FeedError("unavailable")
                continue
            job["description"] = _greenhouse_description(raw.get("content"))
            job["summary"] = _text(job["description"], 240)
            if len(job["description"]) >= 10:
                batch.details[job_id] = job
            elif job_id in imports:
                batch.failure = batch.failure or FeedError("unavailable")
            candidates[job_id] = {key: value for key, value in job.items() if key != "description"}
        if batch.failure and batch.failure.status == "rate_limited":
            break
    batch.jobs = list(candidates.values())
    return batch


def _publish(db: sqlite3.Connection, source: Feed, batch: Collection, now: int) -> None:
    owner = db.execute("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()
    if not owner:
        raise RuntimeError("Initialize the application before publishing job feeds")
    keys = ("title", "company", "description", "location", "source_url", "source_name", "published_at", "deadline")
    for external_id, detail in batch.details.items():
        fields = tuple(detail[key] for key in keys)
        content_hash = sha256(json.dumps(fields, ensure_ascii=False).encode()).hexdigest()
        previous = db.execute(
            "SELECT job_id,content_hash FROM job_feed_imports WHERE source=? AND external_id=?",
            (source.id, external_id),
        ).fetchone()
        if previous:
            job_id = previous["job_id"]
            changed = previous["content_hash"] != content_hash
        else:
            existing = db.execute(
                """SELECT * FROM jobs j WHERE j.data_kind='public' AND j.source_url IN (?,?,?)
                   AND NOT EXISTS (SELECT 1 FROM job_feed_imports i WHERE i.job_id=j.id)
                   ORDER BY (j.source_url=?) DESC,j.id LIMIT 1""",
                (detail["source_url"], *_greenhouse_links(source, external_id), detail["source_url"]),
            ).fetchone()
            if existing:
                job_id = existing["id"]
                current_fields = tuple(existing["source_date" if key == "published_at" else key] for key in keys)
                changed = current_fields != fields
            else:
                job_id = db.execute(
                    """INSERT INTO jobs(title,company,description,location,source_url,source_name,source_date,
                       deadline,created_by,data_kind) VALUES(?,?,?,?,?,?,?,?,?,'public')""", (*fields, owner["id"]),
                ).lastrowid
                changed = False
        if changed:
            db.execute(
                """UPDATE jobs SET title=?,company=?,description=?,location=?,source_url=?,source_name=?,
                   source_date=?,deadline=CASE WHEN ?='' THEN deadline ELSE ? END,
                   source_closed=0,analysis_json='{}',revision=revision+1,
                   verification_status=CASE WHEN verification_status='expired' THEN 'expired' ELSE 'unverified' END,
                   verified_at=CASE WHEN verification_status='expired' THEN verified_at ELSE '' END WHERE id=?""",
                (*fields, detail["deadline"], job_id),
            )
        else:
            db.execute("UPDATE jobs SET source_closed=0,revision=revision+1 WHERE id=? AND source_closed=1", (job_id,))
        db.execute(
            """INSERT INTO job_feed_imports(source,external_id,job_id,content_hash,last_seen_at) VALUES(?,?,?,?,?)
               ON CONFLICT(source,external_id) DO UPDATE SET content_hash=excluded.content_hash,last_seen_at=excluded.last_seen_at""",
            (source.id, external_id, job_id, content_hash, now),
        )
    if batch.closed:
        db.executemany(
            """UPDATE jobs SET source_closed=1,revision=revision+1 WHERE source_closed=0 AND id=(
               SELECT job_id FROM job_feed_imports WHERE source=? AND external_id=?)""",
            [(source.id, external_id) for external_id in batch.closed],
        )


def _complete(source: Feed, attempt_id: str, batch: Collection, now: int) -> None:
    jobs, successful, failure = batch.jobs, batch.successful, batch.failure
    limit = XIAOZHAOBAO_PAGE_SIZE if source.id == "xiaozhaobao" else MAX_RESULTS
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        record = db.execute("SELECT * FROM job_feed_cache WHERE source=? AND attempt_id=?", (source.id, attempt_id)).fetchone()
        if not record:
            return
        if source.publish and (batch.details or batch.closed):
            _publish(db, source, batch, now)
        if successful and not failure:
            # Retire only a search result. A missing result is not evidence that a position closed.
            cached = jobs
        else:
            closed = {f"{source.id}:{identifier}" for identifier in batch.closed}
            continue_using = [job for job in json.loads(record["jobs_json"])
                              if now - job["observed"] < CACHE_LIFETIME and job["id"] not in closed]
            cached = jobs + continue_using
        deduped: dict[str, dict] = {}
        for job in cached:
            deduped.setdefault(job["id"], job)
        status = failure.status if failure and (not successful or failure.status == "rate_limited") else ("partial" if failure else "ok")
        db.execute(
            """UPDATE job_feed_cache SET jobs_json=?,last_success_at=?,status=?,next_retry_at=?,attempt_id=NULL
               WHERE source=? AND attempt_id=?""",
            (
                json.dumps(list(deduped.values())[:limit], ensure_ascii=False),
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
            batch = await _collect(source, client, now)
    except TimeoutError:
        batch = Collection(failure=FeedError("unavailable"))
    _complete(source, attempt_id, batch, _timestamp())


async def refresh_job_feeds(force: bool = False) -> dict:
    async with httpx.AsyncClient(timeout=httpx.Timeout(8), follow_redirects=False) as client:
        await asyncio.gather(*(_refresh(source, client, force) for source in sources() if source.mode == "automatic"))
    return job_feed_status()


if __name__ == "__main__":
    result = asyncio.run(refresh_job_feeds())
    print(json.dumps(result["sources"], ensure_ascii=False))
