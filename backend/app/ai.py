from __future__ import annotations

import json
from typing import Any

from .config import settings
from .security import redact


class AIService:
    def __init__(self) -> None:
        self.base_url = settings.sub2api_base_url
        self.api_key = settings.sub2api_api_key
        self.model = settings.sub2api_model or "qwen-turbo"
        self.enabled = True

    async def complete(self, system_prompt: str, user_prompt: str, *, temperature: float = 0.3) -> str:
        if not self.api_key or not self.enabled:
            return self._mock(system_prompt, user_prompt)
        try:
            import httpx

            payload = {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": redact(system_prompt, 6000)},
                    {"role": "user", "content": redact(user_prompt)},
                ],
                "temperature": temperature,
            }
            headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
            async with httpx.AsyncClient(timeout=45) as client:
                response = await client.post(f"{self.base_url}/chat/completions", headers=headers, json=payload)
                response.raise_for_status()
                data = response.json()
            return str(data["choices"][0]["message"]["content"])
        except Exception:
            return self._mock(system_prompt, user_prompt)

    async def analyze_job(self, description: str) -> dict[str, Any]:
        result = await self.complete(
            "你是职业岗位分析助手。只提取原文明确出现的条件，不要编造。以 JSON 返回 title, required_skills, preferred_skills, days_per_week, minimum_months, location, summary。",
            description,
        )
        return self._parse_json(result, self._fallback_job(description))

    async def generate_resume(self, profile: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是简历编辑助手。只使用学生提供的真实信息，不得编造成绩、经历或技能。以 JSON 返回 headline, summary, skills, projects, education。",
            json.dumps({"profile": profile, "job": job}, ensure_ascii=False),
        )
        return self._parse_json(result, self._fallback_resume(profile, job))

    async def interview_turn(self, context: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是严谨的中文模拟面试官。根据岗位、简历和上一轮回答继续追问。只返回 JSON，字段为 question, focus, is_finished。",
            json.dumps(context, ensure_ascii=False),
        )
        return self._parse_json(result, {"question": "请结合你的项目经历，说明你遇到的一个具体技术问题以及解决过程。", "focus": "项目深度", "is_finished": False})

    async def interview_report(self, context: dict[str, Any]) -> dict[str, Any]:
        result = await self.complete(
            "你是面试复盘助手。根据完整面试记录给出 JSON，字段为 score, strengths, weaknesses, suggestions。评分依据回答内容，不评价外貌。",
            json.dumps(context, ensure_ascii=False),
        )
        return self._parse_json(result, {"score": 70, "strengths": ["能够完成基本表达"], "weaknesses": ["需要增加项目数据"], "suggestions": ["补充可验证的结果"]})

    @staticmethod
    def _parse_json(value: str, fallback: dict[str, Any]) -> dict[str, Any]:
        try:
            clean = value.strip()
            if clean.startswith("```json"):
                clean = clean[7:]
            if clean.endswith("```"):
                clean = clean[:-3]
            parsed = json.loads(clean.strip())
            return parsed if isinstance(parsed, dict) else fallback
        except (json.JSONDecodeError, TypeError):
            return fallback

    @staticmethod
    def _fallback_job(description: str) -> dict[str, Any]:
        text = description.lower()
        skills = [skill for skill in ["Python", "PyTorch", "OpenCV", "SQL", "Docker", "Linux", "Java", "C++", "RAG", "目标检测"] if skill.lower() in text]
        return {"title": "待分析岗位", "required_skills": skills, "preferred_skills": [], "days_per_week": None, "minimum_months": None, "location": "", "summary": "已保存岗位原文，建议补充岗位名称和时间要求。"}

    @staticmethod
    def _fallback_resume(profile: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
        return {"headline": job.get("title", "求职简历"), "summary": "基于个人资料生成的岗位定制简历，请核对后使用。", "skills": profile.get("skills", []), "projects": profile.get("projects", []), "education": {"major": profile.get("major", ""), "grade": profile.get("grade", "")}}

    @staticmethod
    def _mock(system_prompt: str, user_prompt: str) -> str:
        return "{}"


ai_service = AIService()
