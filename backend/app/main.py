from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .ai import ai_service
from .config import settings
from .db import get_db, init_db
from .security import decode_token, generate_invite_code, hash_invite_code, hash_password, issue_token, verify_password


app = FastAPI(title="职业指导 Demo API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=80)
    invite_code: str = Field(min_length=6, max_length=64)


class LoginRequest(BaseModel):
    username: str
    password: str


class JobCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    company: str = ""
    description: str = Field(min_length=10, max_length=20000)
    location: str = ""
    source_url: str = ""


class ProfileUpdate(BaseModel):
    major: str = ""
    grade: str = ""
    phone: str = ""
    email: str = ""
    skills: list[dict[str, Any]] = []
    projects: list[dict[str, Any]] = []
    availability: dict[str, Any] = {}


class ResumeCreate(BaseModel):
    job_id: int | None = None
    title: str = "岗位定制简历"


class ResumeUpdate(BaseModel):
    title: str | None = None
    content: dict[str, Any] | None = None


class InterviewCreate(BaseModel):
    job_id: int | None = None
    resume_id: int | None = None


class InterviewTurn(BaseModel):
    answer: str = Field(min_length=1, max_length=8000)


class InviteGenerate(BaseModel):
    count: int = Field(default=20, ge=1, le=100)
    role: str = Field(default="student", pattern="^(student|teacher)$")
    expires_at: str | None = None


class SettingUpdate(BaseModel):
    base_url: str | None = None
    model: str | None = None
    max_output_tokens: int | None = Field(default=None, ge=100, le=16000)
    enabled: bool | None = None


def row_dict(row: Any) -> dict[str, Any] | None:
    return dict(row) if row else None


def json_load(value: str, default: Any) -> Any:
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return default


def log_action(user_id: int | None, action: str, details: dict[str, Any] | None = None) -> None:
    with get_db() as db:
        db.execute("INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, ?, ?)", (user_id, action, json.dumps(details or {}, ensure_ascii=False)))


def bootstrap_admin() -> None:
    init_db()
    with get_db() as db:
        existing = db.execute("SELECT id FROM users WHERE username = ?", (settings.admin_username,)).fetchone()
        if existing:
            admin_id = existing["id"]
        else:
            password = settings.admin_password or secrets.token_urlsafe(18)
            cursor = db.execute(
                "INSERT INTO users(username, password_hash, role, display_name) VALUES (?, ?, 'admin', '系统管理员')",
                (settings.admin_username, hash_password(password)),
            )
            admin_id = cursor.lastrowid
            if not settings.admin_password:
                from pathlib import Path
                path = Path(__file__).resolve().parents[1] / "admin-bootstrap.txt"
                path.write_text(f"username={settings.admin_username}\npassword={password}\n", encoding="utf-8")
        if not db.execute("SELECT 1 FROM jobs LIMIT 1").fetchone():
            demo_jobs = [
                ("计算机视觉算法实习生", "星海智能", "参与工业视觉模型训练、数据标注和推理服务优化，要求有深度学习项目经历。", "上海 / 混合办公"),
                ("大模型应用开发实习生", "云帆科技", "参与企业知识库、RAG 应用和 Agent 工作流开发，重视工程实现与产品意识。", "杭州 / 远程优先"),
                ("数据分析实习生", "澄明咨询", "协助业务数据清洗、指标分析和可视化报告制作，能独立完成分析任务。", "北京"),
            ]
            for title, company, description, location in demo_jobs:
                db.execute("INSERT INTO jobs(title, company, description, location, created_by) VALUES (?, ?, ?, ?, ?)", (title, company, description, location, admin_id))


@app.on_event("startup")
def startup() -> None:
    bootstrap_admin()


def current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="请先登录")
    payload = decode_token(authorization.split(" ", 1)[1])
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="登录已过期")
    with get_db() as db:
        user = db.execute("SELECT id, username, role, display_name, created_at FROM users WHERE id = ?", (payload.get("sub"),)).fetchone()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在")
    return row_dict(user) or {}


def require_roles(*roles: str):
    def dependency(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
        if user.get("role") not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="没有权限")
        return user
    return dependency


@app.get("/api/health")
def health() -> dict[str, Any]:
    with get_db() as db:
        db.execute("SELECT 1").fetchone()
    return {"ok": True, "service": "career-demo", "ai_configured": bool(settings.sub2api_api_key)}


@app.post("/api/auth/register")
def register(request: RegisterRequest) -> dict[str, Any]:
    code_hash = hash_invite_code(request.invite_code)
    with get_db() as db:
        invite = db.execute("SELECT * FROM invite_codes WHERE code_hash = ?", (code_hash,)).fetchone()
        if not invite or invite["status"] != "unused":
            raise HTTPException(status_code=400, detail="邀请码无效或已经使用")
        if invite["expires_at"] and invite["expires_at"] < datetime.now(timezone.utc).isoformat():
            raise HTTPException(status_code=400, detail="邀请码已过期")
        try:
            cursor = db.execute(
                "INSERT INTO users(username, password_hash, role, display_name, invite_code_id) VALUES (?, ?, ?, ?, ?)",
                (request.username.strip(), hash_password(request.password), invite["role"], request.display_name.strip(), invite["id"]),
            )
        except Exception as exc:
            if "UNIQUE" in str(exc).upper():
                raise HTTPException(status_code=409, detail="用户名已经存在") from exc
            raise
        user_id = cursor.lastrowid
        claimed = db.execute("UPDATE invite_codes SET status = 'used', used_at = CURRENT_TIMESTAMP, used_by = ? WHERE id = ? AND status = 'unused'", (user_id, invite["id"]))
        if claimed.rowcount != 1:
            raise HTTPException(status_code=409, detail="邀请码已被其他用户使用")
        db.execute("INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, 'register', '{}')", (user_id,))
    return {"token": issue_token(int(user_id), invite["role"]), "user": {"id": user_id, "username": request.username, "role": invite["role"], "display_name": request.display_name}}


@app.post("/api/auth/login")
def login(request: LoginRequest) -> dict[str, Any]:
    with get_db() as db:
        user = db.execute("SELECT * FROM users WHERE username = ?", (request.username.strip(),)).fetchone()
        if not user or not verify_password(request.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="用户名或密码错误")
        db.execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?", (user["id"],))
        db.execute("INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, 'login', '{}')", (user["id"],))
    return {"token": issue_token(user["id"], user["role"]), "user": {"id": user["id"], "username": user["username"], "role": user["role"], "display_name": user["display_name"]}}


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    return user


@app.get("/api/jobs")
def list_jobs(user: dict[str, Any] = Depends(current_user)) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT * FROM jobs ORDER BY created_at DESC").fetchall()
    return [{**row_dict(row), "analysis": json_load(row["analysis_json"], {})} for row in rows]


@app.post("/api/jobs")
async def create_job(request: JobCreate, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    analysis = await ai_service.analyze_job(request.description)
    with get_db() as db:
        cursor = db.execute("INSERT INTO jobs(title, company, description, location, source_url, analysis_json, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)", (request.title, request.company, request.description, request.location, request.source_url, json.dumps(analysis, ensure_ascii=False), user["id"]))
        row = db.execute("SELECT * FROM jobs WHERE id = ?", (cursor.lastrowid,)).fetchone()
        db.execute("INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, 'create_job', ?)", (user["id"], json.dumps({"job_id": cursor.lastrowid})))
    result = row_dict(row) or {}
    result["analysis"] = analysis
    return result


@app.post("/api/jobs/{job_id}/analyze")
async def analyze_job(job_id: int, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with get_db() as db:
        job = db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    if not job:
        raise HTTPException(status_code=404, detail="岗位不存在")
    analysis = await ai_service.analyze_job(job["description"])
    with get_db() as db:
        db.execute("UPDATE jobs SET analysis_json = ? WHERE id = ?", (json.dumps(analysis, ensure_ascii=False), job_id))
    return analysis


@app.get("/api/profile")
def get_profile(user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        row = db.execute("SELECT * FROM student_profiles WHERE user_id = ?", (user["id"],)).fetchone()
    if not row:
        return {"user_id": user["id"], "major": "", "grade": "", "phone": "", "email": "", "skills": [], "projects": [], "availability": {}}
    result = row_dict(row) or {}
    result.update(skills=json_load(row["skills_json"], []), projects=json_load(row["projects_json"], []), availability=json_load(row["availability_json"], {}))
    return result


@app.put("/api/profile")
def update_profile(request: ProfileUpdate, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        db.execute("INSERT INTO student_profiles(user_id, major, grade, phone, email, skills_json, projects_json, availability_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET major = excluded.major, grade = excluded.grade, phone = excluded.phone, email = excluded.email, skills_json = excluded.skills_json, projects_json = excluded.projects_json, availability_json = excluded.availability_json, updated_at = CURRENT_TIMESTAMP", (user["id"], request.major, request.grade, request.phone, request.email, json.dumps(request.skills, ensure_ascii=False), json.dumps(request.projects, ensure_ascii=False), json.dumps(request.availability, ensure_ascii=False)))
    log_action(user["id"], "update_profile")
    return get_profile(user)


def fetch_job(db: Any, job_id: int | None) -> dict[str, Any]:
    if not job_id:
        return {}
    row = db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="岗位不存在")
    result = row_dict(row) or {}
    result["analysis"] = json_load(row["analysis_json"], {})
    return result


@app.post("/api/resumes/generate")
async def generate_resume(request: ResumeCreate, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        profile_row = db.execute("SELECT * FROM student_profiles WHERE user_id = ?", (user["id"],)).fetchone()
        profile = row_dict(profile_row) or {}
        if profile_row:
            profile.update(skills=json_load(profile_row["skills_json"], []), projects=json_load(profile_row["projects_json"], []))
        job = fetch_job(db, request.job_id)
    content = await ai_service.generate_resume(profile, job)
    with get_db() as db:
        cursor = db.execute("INSERT INTO resumes(student_id, job_id, title, content_json) VALUES (?, ?, ?, ?)", (user["id"], request.job_id, request.title, json.dumps(content, ensure_ascii=False)))
        row = db.execute("SELECT * FROM resumes WHERE id = ?", (cursor.lastrowid,)).fetchone()
    result = row_dict(row) or {}
    result["content"] = content
    return result


@app.get("/api/resumes")
def list_resumes(user: dict[str, Any] = Depends(current_user)) -> list[dict[str, Any]]:
    with get_db() as db:
        if user["role"] == "student":
            rows = db.execute("SELECT * FROM resumes WHERE student_id = ? ORDER BY updated_at DESC", (user["id"],)).fetchall()
        else:
            rows = db.execute("SELECT * FROM resumes WHERE is_shared = 1 ORDER BY updated_at DESC").fetchall()
    return [{**row_dict(row), "content": json_load(row["content_json"], {})} for row in rows]


@app.put("/api/resumes/{resume_id}")
def update_resume(resume_id: int, request: ResumeUpdate, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    with get_db() as db:
        row = db.execute("SELECT * FROM resumes WHERE id = ?", (resume_id,)).fetchone()
        if not row or (user["role"] == "student" and row["student_id"] != user["id"]):
            raise HTTPException(status_code=404, detail="简历不存在")
        title = request.title if request.title is not None else row["title"]
        content = request.content if request.content is not None else json_load(row["content_json"], {})
        db.execute("UPDATE resumes SET title = ?, content_json = ?, updated_at = CURRENT_TIMESTAMP, is_shared = 0 WHERE id = ?", (title, json.dumps(content, ensure_ascii=False), resume_id))
        updated = db.execute("SELECT * FROM resumes WHERE id = ?", (resume_id,)).fetchone()
    result = row_dict(updated) or {}
    result["content"] = content
    return result


@app.post("/api/resumes/{resume_id}/share")
def share_resume(resume_id: int, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        row = db.execute("SELECT id FROM resumes WHERE id = ? AND student_id = ?", (resume_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="简历不存在")
        db.execute("UPDATE resumes SET is_shared = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (resume_id,))
    log_action(user["id"], "share_resume", {"resume_id": resume_id})
    return {"ok": True, "resume_id": resume_id, "shared": True}


@app.post("/api/interviews")
async def create_interview(request: InterviewCreate, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        job = fetch_job(db, request.job_id)
        resume = db.execute("SELECT * FROM resumes WHERE id = ? AND student_id = ?", (request.resume_id, user["id"])).fetchone() if request.resume_id else None
        context = {"job": job, "resume": json_load(resume["content_json"], {}) if resume else {}}
    first_turn = await ai_service.interview_turn({**context, "messages": []})
    messages = [{"role": "assistant", "content": first_turn.get("question", "请先做一个自我介绍。"), "focus": first_turn.get("focus", "开场") }]
    with get_db() as db:
        cursor = db.execute("INSERT INTO interviews(student_id, job_id, resume_id, messages_json) VALUES (?, ?, ?, ?)", (user["id"], request.job_id, request.resume_id, json.dumps(messages, ensure_ascii=False)))
        row = db.execute("SELECT * FROM interviews WHERE id = ?", (cursor.lastrowid,)).fetchone()
    result = row_dict(row) or {}
    result["messages"] = messages
    return result


@app.get("/api/interviews")
def list_interviews(user: dict[str, Any] = Depends(require_roles("student"))) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT * FROM interviews WHERE student_id = ? ORDER BY updated_at DESC", (user["id"],)).fetchall()
    return [{**row_dict(row), "messages": json_load(row["messages_json"], []), "report": json_load(row["report_json"], {})} for row in rows]


@app.post("/api/interviews/{interview_id}/turn")
async def interview_turn(interview_id: int, request: InterviewTurn, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        row = db.execute("SELECT * FROM interviews WHERE id = ? AND student_id = ?", (interview_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="面试不存在")
        messages = json_load(row["messages_json"], [])
        job = fetch_job(db, row["job_id"])
        next_turn = await ai_service.interview_turn({"job": job, "messages": messages, "answer": request.answer})
        messages.extend([{"role": "user", "content": request.answer}, {"role": "assistant", "content": next_turn.get("question", "谢谢你的回答。"), "focus": next_turn.get("focus", "综合") }])
        db.execute("UPDATE interviews SET messages_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (json.dumps(messages, ensure_ascii=False), interview_id))
    return {"interview_id": interview_id, "message": messages[-1], "messages": messages, "is_finished": bool(next_turn.get("is_finished", False))}


@app.post("/api/interviews/{interview_id}/finish")
async def finish_interview(interview_id: int, user: dict[str, Any] = Depends(require_roles("student"))) -> dict[str, Any]:
    with get_db() as db:
        row = db.execute("SELECT * FROM interviews WHERE id = ? AND student_id = ?", (interview_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="面试不存在")
        messages = json_load(row["messages_json"], [])
        report = await ai_service.interview_report({"messages": messages})
        db.execute("UPDATE interviews SET status = 'finished', report_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (json.dumps(report, ensure_ascii=False), interview_id))
    log_action(user["id"], "finish_interview", {"interview_id": interview_id})
    return {"interview_id": interview_id, "report": report}


@app.get("/api/teacher/recommendations")
def teacher_recommendations(user: dict[str, Any] = Depends(require_roles("teacher", "admin"))) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT u.id, u.display_name, u.username, p.major, p.grade, p.skills_json, p.availability_json, r.id AS resume_id, r.title AS resume_title FROM users u LEFT JOIN student_profiles p ON p.user_id = u.id LEFT JOIN resumes r ON r.student_id = u.id AND r.is_shared = 1 WHERE u.role = 'student' ORDER BY u.created_at DESC").fetchall()
    results = []
    for row in rows:
        item = row_dict(row) or {}
        item["skills"] = json_load(row["skills_json"], []) if row["skills_json"] else []
        item["availability"] = json_load(row["availability_json"], {}) if row["availability_json"] else {}
        results.append(item)
    return results


@app.get("/api/admin/invites")
def admin_invites(user: dict[str, Any] = Depends(require_roles("admin"))) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT id, code_hint, role, status, expires_at, created_at, used_at, used_by FROM invite_codes ORDER BY created_at DESC").fetchall()
    return [row_dict(row) or {} for row in rows]


@app.post("/api/admin/invites/generate")
def generate_invites(request: InviteGenerate, user: dict[str, Any] = Depends(require_roles("admin"))) -> dict[str, Any]:
    generated: list[str] = []
    with get_db() as db:
        for _ in range(request.count):
            code = generate_invite_code()
            while db.execute("SELECT 1 FROM invite_codes WHERE code_hash = ?", (hash_invite_code(code),)).fetchone():
                code = generate_invite_code()
            db.execute("INSERT INTO invite_codes(code_hash, code_hint, role, expires_at, created_by) VALUES (?, ?, ?, ?, ?)", (hash_invite_code(code), code[-4:], request.role, request.expires_at, user["id"]))
            generated.append(code)
        db.execute("INSERT INTO activity_logs(user_id, action, details_json) VALUES (?, 'generate_invites', ?)", (user["id"], json.dumps({"count": request.count, "role": request.role})))
    return {"codes": generated, "count": len(generated), "role": request.role}


@app.post("/api/admin/invites/{invite_id}/disable")
def disable_invite(invite_id: int, user: dict[str, Any] = Depends(require_roles("admin"))) -> dict[str, Any]:
    with get_db() as db:
        cursor = db.execute("UPDATE invite_codes SET status = 'disabled' WHERE id = ? AND status = 'unused'", (invite_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="邀请码不存在或已使用")
    log_action(user["id"], "disable_invite", {"invite_id": invite_id})
    return {"ok": True, "invite_id": invite_id, "status": "disabled"}


@app.get("/api/admin/users")
def admin_users(user: dict[str, Any] = Depends(require_roles("admin"))) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT id, username, display_name, role, created_at, last_login_at FROM users ORDER BY created_at DESC").fetchall()
    return [row_dict(row) or {} for row in rows]


@app.get("/api/admin/logs")
def admin_logs(user: dict[str, Any] = Depends(require_roles("admin"))) -> list[dict[str, Any]]:
    with get_db() as db:
        rows = db.execute("SELECT l.id, l.action, l.details_json, l.created_at, u.username FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.created_at DESC LIMIT 200").fetchall()
    return [{**(row_dict(row) or {}), "details": json_load(row["details_json"], {})} for row in rows]


@app.get("/api/admin/settings")
def admin_settings(user: dict[str, Any] = Depends(require_roles("admin"))) -> dict[str, Any]:
    with get_db() as db:
        rows = db.execute("SELECT key, value FROM app_settings").fetchall()
    values = {row["key"]: row["value"] for row in rows}
    values.setdefault("model", settings.sub2api_model)
    values.setdefault("base_url", settings.sub2api_base_url)
    values.setdefault("max_output_tokens", "2048")
    values.setdefault("enabled", "true")
    return values


@app.put("/api/admin/settings")
def update_settings(request: SettingUpdate, user: dict[str, Any] = Depends(require_roles("admin"))) -> dict[str, Any]:
    values = {"base_url": request.base_url, "model": request.model, "max_output_tokens": request.max_output_tokens, "enabled": request.enabled}
    with get_db() as db:
        for key, value in values.items():
            if value is not None:
                db.execute("INSERT INTO app_settings(key, value, updated_at, updated_by) VALUES (?, ?, CURRENT_TIMESTAMP, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP, updated_by = excluded.updated_by", (key, str(value).lower() if isinstance(value, bool) else str(value), user["id"]))
    if request.base_url:
        ai_service.base_url = request.base_url.rstrip("/")
    if request.model:
        ai_service.model = request.model
    if request.enabled is not None:
        ai_service.enabled = request.enabled
    log_action(user["id"], "update_ai_settings")
    return admin_settings(user)
