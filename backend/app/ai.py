from __future__ import annotations

import json
import re
import time
from collections import deque
from threading import Lock
from typing import Any

from .config import settings
from .db import get_db


def _bounded_json(data: dict[str, Any]) -> str:
    def limit(value: Any, text_limit: int) -> Any:
        if isinstance(value, str):
            return value[:text_limit]
        if isinstance(value, list):
            return [limit(item, text_limit) for item in value[:30]]
        if isinstance(value, dict):
            return {key: limit(item, text_limit) for key, item in value.items()}
        return value

    for text_limit in (1800, 1200, 800, 500, 250, 100):
        value = json.dumps(limit(data, text_limit), ensure_ascii=False, separators=(",", ":"))
        if len(value) <= 12000:
            return value
    raise AIError("AI 输入内容较多，请精简资料后重试", status_code=422)


class AIError(RuntimeError):
    def __init__(self, message: str, status_code: int = 503) -> None:
        super().__init__(message)
        self.status_code = status_code


class AIRequestLimiter:
    def __init__(self) -> None:
        self.lock = Lock()
        self.active = 0
        self.started: deque[float] = deque()

    def reserve(self) -> None:
        now = time.monotonic()
        with self.lock:
            while self.started and self.started[0] <= now - 60:
                self.started.popleft()
            if self.active >= 2 or len(self.started) >= 30:
                raise AIError("AI 请求较多，请稍后重试", status_code=429)
            self.active += 1
            self.started.append(now)

    def release(self) -> None:
        with self.lock:
            self.active -= 1


class AIService:
    def __init__(self) -> None:
        self.api_key = settings.sub2api_api_key
        self.model = settings.sub2api_model or "qwen-turbo"
        self.limiter = AIRequestLimiter()

    def current_settings(self) -> dict[str, Any]:
        with get_db() as db:
            values = {row["key"]: row["value"] for row in db.execute("SELECT key, value FROM app_settings")}
        model = values.get("model") or self.model
        try:
            max_output_tokens = max(100, min(16000, int(values.get("max_output_tokens", "2048"))))
        except ValueError:
            max_output_tokens = 2048
        enabled = values.get("enabled", "true").lower() == "true"
        configured = bool(self.api_key)
        if not enabled or not configured:
            mode = "demo" if not configured and settings.app_env.lower() != "production" and enabled else "unavailable"
        else:
            mode = "live"
        return {
            "base_url": settings.sub2api_base_url,
            "model": model,
            "reasoning_effort": settings.sub2api_reasoning_effort,
            "context_window_tokens": settings.sub2api_context_window_tokens,
            "max_output_tokens": max_output_tokens,
            "enabled": enabled,
            "configured": configured,
            "mode": mode,
        }

    async def complete(self, system_prompt: str, user_prompt: str) -> str | None:
        runtime = self.current_settings()
        if runtime["mode"] == "unavailable":
            raise AIError("AI 服务当前不可用")
        if runtime["mode"] == "demo":
            return None
        self.limiter.reserve()
        try:
            import httpx

            model_name = runtime["model"]
            token_parameter = (
                "max_completion_tokens" if model_name.startswith(("gpt-5", "o1", "o3", "o4")) else "max_tokens"
            )
            payload = {
                "model": model_name,
                "messages": [
                    {"role": "system", "content": system_prompt + "\n返回完整、合法的 JSON 对象。不要使用 Markdown 或附加说明。"},
                    {"role": "user", "content": user_prompt},
                ],
                token_parameter: runtime["max_output_tokens"],
            }
            if model_name.startswith(("gpt-6", "gpt-5")):
                payload["reasoning_effort"] = settings.sub2api_reasoning_effort
            headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
            async with httpx.AsyncClient(timeout=45) as client:
                response = await client.post(f"{runtime['base_url']}/chat/completions", headers=headers, json=payload)
                response.raise_for_status()
                data = response.json()
            return str(data["choices"][0]["message"]["content"])
        except Exception as exc:
            raise AIError("AI 上游请求失败") from exc
        finally:
            self.limiter.release()

    async def analyze_job(self, description: str) -> dict[str, Any]:
        result = await self.complete(
            "你是职业岗位分析助手。只提取原文明确出现的条件，不要编造。以 JSON 返回 title, required_skills（字符串数组）, preferred_skills（字符串数组）, days_per_week（每周最低天数，整数或null）, minimum_months（最短持续月数，整数或null）, location, summary。仅把明确最低时间条件写入时间字段，优先条件不属于硬限制，未写明的时间字段用null。",
            description[:12000],
        )
        return self._parse_json(result, self._fallback_job(description))

    async def generate_resume(self, profile: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是简历编辑助手。只使用学生提供的真实信息，不得编造成绩、经历或技能。返回 headline, summary, skills（字符串数组或{name,level}对象数组）, projects（{name,detail}对象数组，保留原项目名）, education（{school,major,grade}对象）。",
            _bounded_json({"profile": profile, "job": job}),
        )
        return self._parse_json(result, self._fallback_resume(profile, job))

    async def interview_turn(self, context: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是严谨的中文模拟面试官。根据岗位、简历和上一轮回答继续追问。只返回 JSON，字段为 question, focus, is_finished。",
            _bounded_json(context),
        )
        questions = [
            ("请介绍你与此次岗位有关的学习或项目经历。", "自我介绍"),
            ("你在项目中承担了哪些具体工作？", "项目细节"),
            ("请谈谈你遇到的一个技术问题以及解决过程。", "专业能力"),
            ("如果项目中出现团队意见不一致，你会如何处理？", "沟通协作"),
            ("针对目标岗位，你最近准备补充哪些知识和实践？", "发展规划"),
        ]
        index = max(0, min(len(questions) - 1, int(context.get("round", 1)) - 1))
        question, focus = questions[index]
        return self._parse_json(result, {"question": question, "focus": focus})

    async def interview_report(self, context: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是面试复盘助手。根据完整面试记录给出 JSON，字段为 score, strengths, weaknesses, suggestions。评分依据回答内容，不评价外貌。",
            _bounded_json(context),
        )
        return self._parse_json(result, {"score": 0, "strengths": [], "weaknesses": [], "suggestions": ["当前为本地演示模式，未进行真实 AI 评分。"]})

    @staticmethod
    def _parse_json(value: str | None, fallback: dict[str, Any]) -> dict[str, Any]:
        if value is None:
            return fallback
        try:
            clean = value.strip()
            fenced = re.fullmatch(r"\x60{3}(?:json)?\s*(.*?)\s*\x60{3}", clean, flags=re.IGNORECASE | re.DOTALL)
            if fenced:
                clean = fenced.group(1)
            parsed = json.loads(clean.strip())
            if not isinstance(parsed, dict) or not parsed:
                raise ValueError("AI output is not an object")
            return parsed
        except (json.JSONDecodeError, TypeError, ValueError):
            raise AIError("AI 返回格式有误") from None

    @staticmethod
    def _fallback_job(description: str) -> dict[str, Any]:
        text = description.lower()
        skills = [skill for skill in ["Python", "PyTorch", "OpenCV", "SQL", "Docker", "Linux", "Java", "C++", "RAG", "目标检测"] if skill.lower() in text]
        return {"title": "待分析岗位", "required_skills": skills, "preferred_skills": [], "days_per_week": None, "minimum_months": None, "location": "", "summary": "已保存岗位原文，建议补充岗位名称和时间要求。"}

    @staticmethod
    def _fallback_resume(profile: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
        return {"headline": job.get("title", "求职简历"), "summary": "基于个人资料生成的岗位定制简历，请核对后使用。", "skills": profile.get("skills", []), "projects": profile.get("projects", []), "education": {"major": profile.get("major", ""), "grade": profile.get("grade", "")}}

ai_service = AIService()
