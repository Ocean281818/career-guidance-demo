from __future__ import annotations

import json
import os
import secrets
import sqlite3
from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from .ai import AIError, ai_service
from .config import settings, validate_production_settings
from .db import database_path, get_db, init_db
from .matching import compare_profile, explicit_time_requirements
from .pdf import ResumeOverflow, render_resume_pdf
from .privacy import remove_contacts
from .schemas import (
    DownloadRequest, InterviewCreate, InterviewQuestion, InterviewReport, InterviewTurn,
    InviteGenerate, JobAnalysis, JobCreate, LoginRequest, ProfileUpdate, RegisterRequest,
    ResumeContent, ResumeCreate, ResumeUpdate, SettingUpdate, ShareRequest,
)
from .security import (
    AuthThrottle, decode_token, generate_invite_code, hash_invite_code,
    hash_password, issue_token, verify_password,
)


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _activity(db: sqlite3.Connection, user_id: int, action: str, **details: Any) -> None:
    db.execute(
        "INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, ?, ?)",
        (user_id, action, _json(details)),
    )


def _bootstrap() -> None:
    validate_production_settings()
    init_db()
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute("SELECT id, role FROM users WHERE username = ?", (settings.admin_username,)).fetchone()
        if existing is None:
            password = settings.admin_password or secrets.token_urlsafe(24)
            admin_id = db.execute(
                "INSERT INTO users(username, password_hash, role, display_name) VALUES (?, ?, 'admin', '系统管理员')",
                (settings.admin_username, hash_password(password)),
            ).lastrowid
            if not settings.admin_password:
                path = database_path().with_name("admin-bootstrap.txt")
                descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
                with os.fdopen(descriptor, "w", encoding="utf-8") as bootstrap_file:
                    bootstrap_file.write(f"username={settings.admin_username}\npassword={password}\n")
        elif existing["role"] != "admin":
            raise RuntimeError("ADMIN_USERNAME is already assigned to a non-admin user")
        else:
            admin_id = existing["id"]

        if not db.execute("SELECT 1 FROM jobs LIMIT 1").fetchone():
            job = ("计算机视觉算法实习生", "示例企业", "参与视觉模型训练与推理服务优化。需使用 Python、PyTorch，每周至少 4 天，持续 3 个月。", "上海")
            analysis = {"required_skills": ["Python", "PyTorch"], "days_per_week": 4, "minimum_months": 3, "summary": "演示岗位，仅用于体验。"}
            db.execute(
                "INSERT INTO jobs(title, company, description, location, analysis_json, created_by) VALUES (?, ?, ?, ?, ?, ?)",
                (*job, _json(analysis), admin_id),
            )
        seed_path = Path(__file__).with_name("jobs_seed.json")
        if seed_path.is_file():
            for item in json.loads(seed_path.read_text(encoding="utf-8")):
                exists = db.execute(
                    "SELECT 1 FROM jobs WHERE title = ? AND company = ?",
                    (item["title"], item["company"]),
                ).fetchone()
                if exists:
                    continue
                db.execute(
                    """
                    INSERT INTO jobs(
                        title, company, description, location, source_url, source_name,
                        source_date, data_kind, analysis_json, created_by
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item["title"], item["company"], item["description"], item["location"],
                        item.get("source_url", ""), item.get("source_name", ""),
                        item.get("source_date", ""), item.get("data_kind", "demo_template"),
                        _json(item.get("analysis", {})), admin_id,
                    ),
                )


@asynccontextmanager
async def lifespan(_: FastAPI):
    _bootstrap()
    yield


app = FastAPI(title="职业指导 Demo API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
auth_throttle = AuthThrottle()


@app.exception_handler(RequestValidationError)
async def invalid_request(_request, exc: RequestValidationError):
    # The default validation response includes the submitted secret or private input.
    issues = [{"loc": issue["loc"], "msg": issue["msg"]} for issue in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": "请检查输入格式", "errors": issues})


@app.exception_handler(AIError)
async def ai_error(_request, exc: AIError):
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


def current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="请先登录")
    payload = decode_token(authorization.split(" ", 1)[1])
    if not payload:
        raise HTTPException(status_code=401, detail="登录已过期")
    with get_db() as db:
        row = db.execute(
            "SELECT id, username, role, display_name, created_at FROM users WHERE id = ?",
            (payload["sub"],),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="用户不存在")
    return dict(row)


def require_roles(*roles: str):
    def dependency(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
        if user["role"] not in roles:
            raise HTTPException(status_code=403, detail="没有权限")
        return user
    return dependency


student_only = require_roles("student")
teacher_only = require_roles("teacher")
admin_only = require_roles("admin")


def _serialize(row: sqlite3.Row) -> dict[str, Any]:
    fields = {}
    for key in row.keys():
        if key.endswith("_json"):
            fields[key[:-5]] = json.loads(row[key])
        else:
            fields[key] = row[key]
    return fields


def _ai_data(schema: type[BaseModel], data: Any) -> dict[str, Any]:
    try:
        return schema.model_validate(data).model_dump()
    except ValidationError:
        raise HTTPException(status_code=502, detail="AI 返回格式有误，请重试") from None


@app.get("/api/health")
def health() -> dict[str, Any]:
    with get_db() as db:
        db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
    return {"ok": True, "service": "career-demo", "ai_configured": bool(settings.sub2api_api_key)}


def _utc(value: datetime) -> datetime:
    return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _expired(expires_at: str | None) -> bool:
    if not expires_at:
        return False
    try:
        return _utc(datetime.fromisoformat(expires_at)) <= datetime.now(timezone.utc)
    except ValueError:
        return True


@app.post("/api/auth/register")
def register(request: RegisterRequest) -> dict[str, Any]:
    code_hash = hash_invite_code(request.invite_code)
    if not auth_throttle.reserve(f"register:{request.username.casefold()}"):
        raise HTTPException(status_code=429, detail="注册尝试过多，请稍后再试")

    # Hash outside the write transaction, then recheck the invitation while holding the write lock.
    with get_db() as db:
        invite = db.execute("SELECT status, expires_at FROM invite_codes WHERE code_hash = ?", (code_hash,)).fetchone()
    if not invite or invite["status"] != "unused" or _expired(invite["expires_at"]):
        raise HTTPException(status_code=400, detail="邀请码无效、已使用或已过期")
    password_hash = hash_password(request.password)

    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        invite = db.execute("SELECT * FROM invite_codes WHERE code_hash = ?", (code_hash,)).fetchone()
        if not invite or invite["status"] != "unused" or _expired(invite["expires_at"]):
            raise HTTPException(status_code=400, detail="邀请码无效、已使用或已过期")
        try:
            cursor = db.execute(
                "INSERT INTO users(username, password_hash, role, display_name, invite_code_id) VALUES (?, ?, ?, ?, ?)",
                (request.username, password_hash, invite["role"], request.display_name, invite["id"]),
            )
        except sqlite3.IntegrityError as exc:
            if exc.sqlite_errorname == "SQLITE_CONSTRAINT_UNIQUE":
                raise HTTPException(status_code=409, detail="用户名已经存在") from exc
            raise
        user_id = cursor.lastrowid
        db.execute(
            "UPDATE invite_codes SET status = 'used', used_at = CURRENT_TIMESTAMP, used_by = ? WHERE id = ?",
            (user_id, invite["id"]),
        )
        _activity(db, user_id, "register")
    user = {"id": user_id, "username": request.username, "role": invite["role"], "display_name": request.display_name}
    return {"token": issue_token(user_id, invite["role"]), "user": user}


@app.post("/api/auth/login")
def login(request: LoginRequest) -> dict[str, Any]:
    subject = f"login:{request.username.casefold()}"
    if not auth_throttle.reserve(subject):
        raise HTTPException(status_code=429, detail="登录尝试过多，请稍后再试")
    with get_db() as db:
        row = db.execute(
            "SELECT id, username, role, display_name, password_hash FROM users WHERE username = ?",
            (request.username,),
        ).fetchone()
        if not row or not verify_password(request.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="用户名或密码错误")
        db.execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?", (row["id"],))
        _activity(db, row["id"], "login")
    auth_throttle.clear(subject)
    user = {key: row[key] for key in ("id", "username", "role", "display_name")}
    return {"token": issue_token(user["id"], user["role"]), "user": user}


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    return user


def _job(db: sqlite3.Connection, job_id: int | None) -> dict[str, Any]:
    if job_id is None:
        return {}
    row = db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="岗位不存在")
    return _serialize(row)


def _job_model_data(job: dict[str, Any]) -> dict[str, Any]:
    return remove_contacts({key: job[key] for key in ("title", "company", "description", "analysis") if key in job})


@app.get("/api/jobs")
def list_jobs(_: dict[str, Any] = Depends(current_user)) -> list[dict[str, Any]]:
    with get_db() as db:
        return [_serialize(row) for row in db.execute("SELECT * FROM jobs ORDER BY id DESC")]


@app.post("/api/jobs")
async def create_job(request: JobCreate, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with get_db() as db:
        job_id = db.execute(
            "INSERT INTO jobs(title, company, description, location, source_url, created_by) VALUES (?, ?, ?, ?, ?, ?)",
            (request.title, request.company, request.description, request.location, request.source_url, user["id"]),
        ).lastrowid
        _activity(db, user["id"], "create_job", job_id=job_id)
    try:
        await analyze_job(job_id, user)
    except (HTTPException, AIError) as exc:
        with get_db() as db:
            return {**_job(db, job_id), "analysis_error": getattr(exc, "detail", str(exc))}
    with get_db() as db:
        return _job(db, job_id)


@app.post("/api/jobs/{job_id}/analyze")
async def analyze_job(job_id: int, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with get_db() as db:
        job = _job(db, job_id)
    if job["created_by"] != user["id"] and user["role"] != "admin":
        raise HTTPException(status_code=403, detail="只有录入者或管理员可以重做岗位分析")
    result = await ai_service.analyze_job(remove_contacts(job["description"]))
    analysis = _ai_data(JobAnalysis, result)
    analysis.update(explicit_time_requirements(job["description"]))
    with get_db() as db:
        db.execute("UPDATE jobs SET analysis_json = ? WHERE id = ?", (_json(analysis), job_id))
        _activity(db, user["id"], "analyze_job", job_id=job_id)
    return analysis


def _profile(db: sqlite3.Connection, user_id: int) -> dict[str, Any]:
    row = db.execute("SELECT * FROM student_profiles WHERE user_id = ?", (user_id,)).fetchone()
    if row is None:
        return {"user_id": user_id, **ProfileUpdate().model_dump()}
    return _serialize(row)


@app.get("/api/profile")
def get_profile(user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        return _profile(db, user["id"])


@app.put("/api/profile")
def update_profile(request: ProfileUpdate, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    profile = request.model_dump()
    with get_db() as db:
        db.execute(
            """
            INSERT INTO student_profiles(user_id, major, grade, phone, email, skills_json, projects_json, availability_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                major = excluded.major, grade = excluded.grade, phone = excluded.phone, email = excluded.email,
                skills_json = excluded.skills_json, projects_json = excluded.projects_json,
                availability_json = excluded.availability_json, updated_at = CURRENT_TIMESTAMP
            """,
            (user["id"], request.major, request.grade, request.phone, request.email,
             _json(profile["skills"]), _json(profile["projects"]), _json(profile["availability"])),
        )
        _activity(db, user["id"], "update_profile")
        return _profile(db, user["id"])


@app.get("/api/jobs/{job_id}/match")
def match_job(job_id: int, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        job = _job(db, job_id)
        result = compare_profile(job["analysis"], _profile(db, user["id"]))
        _activity(db, user["id"], "match_job", job_id=job_id)
    return result


@app.get("/api/jobs/{job_id}/teachers")
def list_job_teachers(job_id: int, _: dict[str, Any] = Depends(student_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        _job(db, job_id)
        return [dict(row) for row in db.execute("SELECT id, display_name FROM users WHERE role = 'teacher' ORDER BY display_name, id")]


def _owned_resume(db: sqlite3.Connection, resume_id: int, student_id: int) -> dict[str, Any]:
    row = db.execute("SELECT * FROM resumes WHERE id = ? AND student_id = ?", (resume_id, student_id)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="简历不存在")
    resume = _serialize(row)
    resume.pop("is_shared", None)
    return resume


def _check_version(resume: dict[str, Any], version: int | None) -> None:
    if version is not None and version != resume["version"]:
        raise HTTPException(status_code=409, detail="简历已更新，请重新加载后再操作")


@app.post("/api/resumes/generate")
async def generate_resume(request: ResumeCreate, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        profile = _profile(db, user["id"])
        job = _job(db, request.job_id)
    public_profile = remove_contacts({key: profile[key] for key in ("major", "grade", "skills", "projects")})
    content = _ai_data(ResumeContent, await ai_service.generate_resume(public_profile, _job_model_data(job)))
    skill_keys = {skill["name"].casefold() for skill in public_profile["skills"]}
    project_keys = {project["name"].casefold() for project in public_profile["projects"]}
    content["skills"] = [
        skill for skill in content["skills"]
        if (skill["name"] if isinstance(skill, dict) else skill).casefold() in skill_keys
    ]
    content["projects"] = [project for project in content["projects"] if project["name"].casefold() in project_keys]
    content["education"] = {"school": "", "major": profile["major"], "grade": profile["grade"]}
    with get_db() as db:
        resume_id = db.execute(
            "INSERT INTO resumes(student_id, job_id, title, content_json) VALUES (?, ?, ?, ?)",
            (user["id"], request.job_id, request.title, _json(content)),
        ).lastrowid
        _activity(db, user["id"], "generate_resume", resume_id=resume_id, job_id=request.job_id)
        return _owned_resume(db, resume_id, user["id"])


@app.get("/api/resumes")
def list_resumes(user: dict[str, Any] = Depends(student_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute(
            "SELECT id, student_id, job_id, title, content_json, created_at, updated_at, version FROM resumes WHERE student_id = ? ORDER BY updated_at DESC, id DESC",
            (user["id"],),
        ).fetchall()
    return [_serialize(row) for row in rows]


@app.put("/api/resumes/{resume_id}")
def update_resume(resume_id: int, request: ResumeUpdate, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        resume = _owned_resume(db, resume_id, user["id"])
        _check_version(resume, request.version)
        content = request.content.model_dump() if request.content is not None else resume["content"]
        title = request.title if request.title is not None else resume["title"]
        if content == resume["content"] and title == resume["title"]:
            return resume
        db.execute(
            "UPDATE resumes SET title = ?, content_json = ?, updated_at = CURRENT_TIMESTAMP, version = version + 1 WHERE id = ?",
            (title, _json(content), resume_id),
        )
        db.execute("DELETE FROM resume_shares WHERE resume_id = ?", (resume_id,))
        _activity(db, user["id"], "update_resume", resume_id=resume_id)
        return _owned_resume(db, resume_id, user["id"])


@app.get("/api/resumes/{resume_id}/shares")
def list_resume_shares(resume_id: int, user: dict[str, Any] = Depends(student_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        resume = _owned_resume(db, resume_id, user["id"])
        return [dict(row) for row in db.execute(
            """
            SELECT s.teacher_id, u.display_name, s.created_at
            FROM resume_shares s JOIN users u ON u.id = s.teacher_id
            WHERE s.resume_id = ? AND s.job_id = ? AND s.resume_version = ?
            ORDER BY s.created_at DESC, u.id
            """,
            (resume_id, resume["job_id"], resume["version"]),
        )]


@app.post("/api/resumes/{resume_id}/share")
def share_resume(resume_id: int, request: ShareRequest, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        resume = _owned_resume(db, resume_id, user["id"])
        _check_version(resume, request.version)
        job_id = resume["job_id"]
        if job_id is None:
            raise HTTPException(status_code=400, detail="请先生成针对指定岗位的简历")
        if not db.execute("SELECT 1 FROM users WHERE id = ? AND role = 'teacher'", (request.teacher_id,)).fetchone():
            raise HTTPException(status_code=404, detail="教师账号不存在")
        _pdf(resume, user["display_name"])
        db.execute(
            "INSERT OR IGNORE INTO resume_shares(resume_id, teacher_id, job_id, resume_version) VALUES (?, ?, ?, ?)",
            (resume_id, request.teacher_id, job_id, resume["version"]),
        )
        _activity(db, user["id"], "share_resume", resume_id=resume_id, teacher_id=request.teacher_id, job_id=job_id)
    return {"ok": True, "resume_id": resume_id, "teacher_id": request.teacher_id, "version": resume["version"]}


@app.delete("/api/resumes/{resume_id}/share/{teacher_id}")
def revoke_share(resume_id: int, teacher_id: int, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        _owned_resume(db, resume_id, user["id"])
        db.execute("DELETE FROM resume_shares WHERE resume_id = ? AND teacher_id = ?", (resume_id, teacher_id))
        _activity(db, user["id"], "revoke_resume", resume_id=resume_id, teacher_id=teacher_id)
    return {"ok": True}


def _pdf(resume: dict[str, Any], display_name: str) -> bytes:
    try:
        return render_resume_pdf(resume, display_name)
    except ResumeOverflow as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@app.get("/api/resumes/{resume_id}/pdf")
def download_pdf(resume_id: int, user: dict[str, Any] = Depends(student_only)) -> Response:
    with get_db() as db:
        resume = _owned_resume(db, resume_id, user["id"])
    content = _pdf(resume, user["display_name"])
    with get_db() as db:
        _activity(db, user["id"], "download_resume", resume_id=resume_id)
    return Response(
        content, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="resume-{resume_id}.pdf"', "Cache-Control": "no-store"},
    )


def _teacher_candidates(db: sqlite3.Connection, teacher_id: int, job_id: int | None) -> Iterator[dict[str, Any]]:
    rows = db.execute(
        """
        SELECT r.id AS resume_id, r.title AS resume_title, r.content_json, r.version, r.job_id,
               j.title AS job_title, j.analysis_json, u.id AS student_id, u.display_name,
               p.major, p.grade, p.skills_json, p.availability_json
        FROM resume_shares s
        JOIN resumes r ON r.id = s.resume_id AND r.job_id = s.job_id AND r.version = s.resume_version
        JOIN jobs j ON j.id = r.job_id
        JOIN users u ON u.id = r.student_id AND u.role = 'student'
        JOIN student_profiles p ON p.user_id = u.id
        WHERE s.teacher_id = ? AND (? IS NULL OR j.id = ?)
        ORDER BY r.updated_at DESC, r.id DESC
        """,
        (teacher_id, job_id, job_id),
    )
    for row in rows:
        candidate = _serialize(row)
        match = compare_profile(candidate.pop("analysis"), candidate)
        if match["time_status"] == "eligible":
            yield {**candidate, **match}


@app.get("/api/teacher/recommendations")
def teacher_recommendations(job_id: int | None = None, user: dict[str, Any] = Depends(teacher_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        if job_id is not None:
            _job(db, job_id)
        eligible = list(_teacher_candidates(db, user["id"], job_id))
    eligible.sort(key=lambda row: row["score"] if row["score"] is not None else -1, reverse=True)
    for row in eligible:
        row.pop("content")
        row["id"] = row["student_id"]
    return eligible


@app.post("/api/teacher/resumes/zip")
def download_resume_zip(request: DownloadRequest, user: dict[str, Any] = Depends(teacher_only)) -> Response:
    requested = list(dict.fromkeys(request.resume_ids))
    # Evaluate all permissions and time requirements in one read snapshot.
    with get_db() as db:
        db.execute("BEGIN")
        candidates = {
            row["resume_id"]: row
            for row in _teacher_candidates(db, user["id"], request.job_id) if row["resume_id"] in requested
        }
    if len(candidates) != len(requested):
        raise HTTPException(status_code=403, detail="部分简历已失去授权或不符合该岗位条件，请刷新后重试")
    output = BytesIO()
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for resume_id in requested:
            row = candidates[resume_id]
            resume = {"title": row["resume_title"], "content": row["content"]}
            archive.writestr(f"resume-{resume_id}.pdf", _pdf(resume, row["display_name"]))
    with get_db() as db:
        # A withdrawal or material edit during report rendering prevents the download.
        db.execute("BEGIN IMMEDIATE")
        current = {
            row["resume_id"]: row["version"]
            for row in _teacher_candidates(db, user["id"], request.job_id) if row["resume_id"] in requested
        }
        if current != {key: row["version"] for key, row in candidates.items()}:
            raise HTTPException(status_code=409, detail="候选资质或简历授权已更新，请刷新后重试")
        _activity(db, user["id"], "download_resume_batch", job_id=request.job_id, resume_ids=requested)
    return Response(
        output.getvalue(), media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="job-{request.job_id}-resumes.zip"', "Cache-Control": "no-store"},
    )


MAX_INTERVIEW_ANSWERS = 5


def _interview(db: sqlite3.Connection, interview_id: int, student_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM interviews WHERE id = ? AND student_id = ?", (interview_id, student_id)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="面试不存在")
    return row


def _interview_result(row: sqlite3.Row) -> dict[str, Any]:
    result = _serialize(row)
    result.pop("context", None)
    result["round"] = min(1 + sum(item["role"] == "user" for item in result["messages"]), MAX_INTERVIEW_ANSWERS)
    result["max_rounds"] = MAX_INTERVIEW_ANSWERS
    return result


async def _next_question(context: dict[str, Any]) -> dict[str, str]:
    response = await ai_service.interview_turn(remove_contacts(context))
    result = _ai_data(InterviewQuestion, response)
    return {"role": "assistant", "content": result["question"], "focus": result["focus"]}


@app.post("/api/interviews")
async def create_interview(request: InterviewCreate, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        resume = _owned_resume(db, request.resume_id, user["id"]) if request.resume_id is not None else None
        job_id = request.job_id
        if resume:
            resume_job = resume["job_id"]
            if job_id is None:
                job_id = resume_job
            elif resume_job is not None and job_id != resume_job:
                raise HTTPException(status_code=422, detail="请选择与简历对应的岗位")
        job = _job(db, job_id)
        context = {"job": _job_model_data(job)}
        if resume:
            context["resume"] = remove_contacts(ResumeContent.model_validate(resume["content"]).model_dump())
        else:
            profile = _profile(db, user["id"])
            context["profile"] = remove_contacts({key: profile[key] for key in ("major", "grade", "skills", "projects")})
    messages = [await _next_question({**context, "messages": [], "round": 1})]
    with get_db() as db:
        interview_id = db.execute(
            "INSERT INTO interviews(student_id, job_id, resume_id, messages_json, context_json) VALUES (?, ?, ?, ?, ?)",
            (user["id"], job_id, request.resume_id, _json(messages), _json(context)),
        ).lastrowid
        _activity(db, user["id"], "start_interview", interview_id=interview_id)
        return _interview_result(_interview(db, interview_id, user["id"]))


@app.get("/api/interviews")
def list_interviews(user: dict[str, Any] = Depends(student_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        return [_interview_result(row) for row in db.execute(
            "SELECT * FROM interviews WHERE student_id = ? ORDER BY updated_at DESC, id DESC",
            (user["id"],),
        )]


@app.get("/api/interviews/{interview_id}")
def interview_detail(interview_id: int, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        return _interview_result(_interview(db, interview_id, user["id"]))


@app.post("/api/interviews/{interview_id}/turn")
async def interview_turn(interview_id: int, request: InterviewTurn, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        previous = _interview(db, interview_id, user["id"])
    messages = json.loads(previous["messages_json"])
    round_number = 1 + sum(message["role"] == "user" for message in messages)
    if previous["status"] != "active" or round_number > MAX_INTERVIEW_ANSWERS:
        raise HTTPException(status_code=409, detail="面试问答已经结束")
    if request.round is not None and request.round != round_number:
        raise HTTPException(status_code=409, detail="题目已更新，请刷新面试记录")
    messages.append({"role": "user", "content": request.answer})
    message = None
    if round_number == MAX_INTERVIEW_ANSWERS:
        status = "awaiting_report"
    else:
        status = "active"
        context = json.loads(previous["context_json"])
        message = await _next_question({**context, "messages": messages, "round": round_number + 1})
        messages.append(message)
    with get_db() as db:
        updated = db.execute(
            """
            UPDATE interviews SET messages_json = ?, status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'active' AND messages_json = ?
            """,
            (_json(messages), status, interview_id, previous["messages_json"]),
        )
        if updated.rowcount != 1:
            raise HTTPException(status_code=409, detail="面试记录已更新，请刷新后继续")
        _activity(db, user["id"], "answer_question", interview_id=interview_id, round=round_number)
    return {
        "interview_id": interview_id, "message": message, "messages": messages, "status": status,
        "is_finished": status == "awaiting_report",
        "round": min(round_number + 1, MAX_INTERVIEW_ANSWERS),
    }


@app.post("/api/interviews/{interview_id}/finish")
async def finish_interview(interview_id: int, user: dict[str, Any] = Depends(student_only)) -> dict[str, Any]:
    with get_db() as db:
        previous = _interview(db, interview_id, user["id"])
    if previous["status"] == "finished":
        return {"interview_id": interview_id, "status": "finished", "report": json.loads(previous["report_json"])}
    messages = json.loads(previous["messages_json"])
    if not any(item["role"] == "user" for item in messages):
        raise HTTPException(status_code=409, detail="请至少完成一道题再生成报告")
    context = json.loads(previous["context_json"])
    output = await ai_service.interview_report(remove_contacts({**context, "messages": messages}))
    report = _ai_data(InterviewReport, output)
    with get_db() as db:
        updated = db.execute(
            """
            UPDATE interviews SET status = 'finished', report_json = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = ? AND messages_json = ?
            """,
            (_json(report), interview_id, previous["status"], previous["messages_json"]),
        )
        if updated.rowcount != 1:
            row = _interview(db, interview_id, user["id"])
            if row["status"] == "finished":
                return {"interview_id": interview_id, "status": "finished", "report": json.loads(row["report_json"])}
            raise HTTPException(status_code=409, detail="面试记录已更新，请刷新后生成报告")
        _activity(db, user["id"], "finish_interview", interview_id=interview_id)
    return {"interview_id": interview_id, "status": "finished", "report": report}


@app.get("/api/admin/invites")
def admin_invites(user: dict[str, Any] = Depends(admin_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute(
            """
            SELECT i.id, i.code_hint, i.role, i.status, i.expires_at, i.created_at, i.used_at,
                   u.username AS used_by_username, u.display_name AS used_by_name
            FROM invite_codes i LEFT JOIN users u ON u.id = i.used_by
            ORDER BY i.created_at DESC, i.id DESC
            """
        ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        if item["status"] == "unused" and _expired(item["expires_at"]):
            item["status"] = "expired"
        result.append(item)
    return result


@app.post("/api/admin/invites/generate")
def generate_invites(request: InviteGenerate, user: dict[str, Any] = Depends(admin_only)) -> dict[str, Any]:
    generated = []
    expires_at = _utc(request.expires_at).isoformat() if request.expires_at else None
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        for _ in range(request.count):
            code = generate_invite_code()
            code_hash = hash_invite_code(code)
            while db.execute("SELECT 1 FROM invite_codes WHERE code_hash = ?", (code_hash,)).fetchone():
                code = generate_invite_code()
                code_hash = hash_invite_code(code)
            db.execute(
                "INSERT INTO invite_codes(code_hash, code_hint, role, expires_at, created_by) VALUES (?, ?, ?, ?, ?)",
                (code_hash, code[-4:], request.role, expires_at, user["id"]),
            )
            generated.append(code)
        _activity(db, user["id"], "generate_invites", count=request.count, role=request.role)
    return {"codes": generated, "count": len(generated), "role": request.role, "expires_at": expires_at}


@app.post("/api/admin/invites/{invite_id}/disable")
def disable_invite(invite_id: int, user: dict[str, Any] = Depends(admin_only)) -> dict[str, Any]:
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        updated = db.execute(
            "UPDATE invite_codes SET status = 'disabled' WHERE id = ? AND status = 'unused'",
            (invite_id,),
        )
        if updated.rowcount != 1:
            raise HTTPException(status_code=404, detail="邀请码不存在、已使用或已停用")
        _activity(db, user["id"], "disable_invite", invite_id=invite_id)
    return {"ok": True, "invite_id": invite_id, "status": "disabled"}


@app.get("/api/admin/users")
def admin_users(user: dict[str, Any] = Depends(admin_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        return [dict(row) for row in db.execute(
            "SELECT id, username, display_name, role, created_at, last_login_at FROM users ORDER BY created_at DESC, id DESC"
        )]


@app.get("/api/admin/logs")
def admin_logs(user: dict[str, Any] = Depends(admin_only)) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute(
            """
            SELECT l.id, l.action, l.details_json, l.created_at, u.username
            FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id
            ORDER BY l.created_at DESC, l.id DESC LIMIT 200
            """
        ).fetchall()
    return [{**dict(row), "details": json.loads(row["details_json"])} for row in rows]


def _ai_settings() -> dict[str, Any]:
    return ai_service.current_settings()


@app.get("/api/admin/settings")
def admin_settings(user: dict[str, Any] = Depends(admin_only)) -> dict[str, Any]:
    return _ai_settings()


@app.put("/api/admin/settings")
def update_settings(request: SettingUpdate, user: dict[str, Any] = Depends(admin_only)) -> dict[str, Any]:
    current = _ai_settings()
    if request.base_url is not None and request.base_url.rstrip("/") != settings.sub2api_base_url:
        raise HTTPException(status_code=422, detail="首版只允许使用服务器配置的 Sub2API 地址")
    with get_db() as db:
        db.execute("BEGIN IMMEDIATE")
        values = {
            "model": request.model,
            "max_output_tokens": request.max_output_tokens,
            "enabled": request.enabled,
        }
        for key, value in values.items():
            if value is not None:
                db.execute(
                    """
                    INSERT INTO app_settings(key, value, updated_at, updated_by)
                    VALUES (?, ?, CURRENT_TIMESTAMP, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value,
                    updated_at = CURRENT_TIMESTAMP, updated_by = excluded.updated_by
                    """,
                    (key, str(value).lower() if isinstance(value, bool) else str(value), user["id"]),
                )
        _activity(db, user["id"], "update_ai_settings", keys=[key for key, value in values.items() if value is not None])
    return _ai_settings()
