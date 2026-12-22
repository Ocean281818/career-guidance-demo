from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


Username = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9@._+-]+$")]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Days = Annotated[int, Field(strict=True, ge=1, le=7)]
Months = Annotated[int, Field(strict=True, ge=1, le=24)]


class RegisterRequest(BaseModel):
    username: Username
    password: Password
    display_name: Name
    invite_code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=6, max_length=64)]


class LoginRequest(BaseModel):
    username: Username
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class JobCreate(BaseModel):
    salary: str = Field(default="",max_length=100)
    deadline: str = Field(default="",max_length=10)
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=160)
    company: str = Field(default="", max_length=160)
    description: str = Field(min_length=10, max_length=12000)
    location: str = Field(default="", max_length=160)
    source_url: str = Field(default="", max_length=1024, pattern=r"^(https?://[^[:space:]]+)?$")


class Skill(BaseModel):
    name: Name
    level: int = Field(ge=1, le=5)


class Project(BaseModel):
    name: Name
    detail: Description = ""


class Availability(BaseModel):
    days_per_week: Days | None = None
    months: Months | None = None


class Credentials(BaseModel):
    school: str = Field(default="", max_length=160)
    internships: Description = ""
    awards: Description = ""
    portfolio: Description = ""


class Extra(Credentials):
    interests: str = Field(default="", max_length=240)
    target: str = Field(default="", max_length=160)
    city: str = Field(default="", max_length=100)
    discoverable: bool = False


class ProfileUpdate(BaseModel):
    extra: Extra = Field(default_factory=Extra)
    model_config = ConfigDict(str_strip_whitespace=True)
    major: str = Field(default="", max_length=100)
    grade: str = Field(default="", max_length=50)
    phone: str = Field(default="", max_length=30)
    email: str = Field(default="", max_length=150)
    skills: list[Skill] = Field(default_factory=list, max_length=30)
    projects: list[Project] = Field(default_factory=list, max_length=12)
    availability: Availability = Field(default_factory=Availability)


class JobAnalysis(BaseModel):
    responsibilities: Description = ""
    education: Description = ""
    experience: Description = ""
    evidence: list[Description] = Field(default_factory=list, max_length=10)
    levels: dict[Name, Annotated[int, Field(ge=1,le=5)]] = Field(default_factory=dict)
    advice: Description = ""
    title: str = Field(default="", max_length=160)
    required_skills: list[Name] = Field(default_factory=list, max_length=30)
    preferred_skills: list[Name] = Field(default_factory=list, max_length=30)
    days_per_week: Days | None = None
    minimum_months: Months | None = None
    location: str | None = Field(default="", max_length=160)
    summary: str = Field(default="", max_length=1800)


class Education(BaseModel):
    school: str = Field(default="", max_length=160)
    major: str = Field(default="", max_length=100)
    grade: str = Field(default="", max_length=50)


class ResumeContent(BaseModel):
    extras: Credentials = Field(default_factory=Credentials)
    contact: str = Field(default="",max_length=200)
    headline: str = Field(default="", max_length=160)
    summary: str = Field(default="", max_length=1200)
    skills: list[Name | Skill] = Field(default_factory=list, max_length=30)
    projects: list[Project] = Field(default_factory=list, max_length=15)
    education: Education = Field(default_factory=Education)


class ResumeCreate(BaseModel):
    job_id: int | None = Field(default=None, gt=0)
    title: str = Field(default="岗位定制简历", min_length=1, max_length=160)


class ResumeUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    content: ResumeContent | None = None
    version: int | None = Field(default=None, gt=0)


class ShareRequest(BaseModel):
    teacher_id: int = Field(gt=0)
    version: int | None = Field(default=None, gt=0)


class DownloadRequest(BaseModel):
    job_id: int = Field(gt=0)
    resume_ids: list[Annotated[int, Field(gt=0)]] = Field(min_length=1, max_length=20)


class InterviewCreate(BaseModel):
    mode: Literal["综合面试","技术一面","技术二面","HR 面试","自我介绍专项"]="综合面试"
    job_id: int | None = Field(default=None, gt=0)
    resume_id: int | None = Field(default=None, gt=0)


class InterviewTurn(BaseModel):
    request_id: str | None = Field(default=None, min_length=8, max_length=80)
    version: int | None = Field(default=None, ge=1)
    model_config = ConfigDict(str_strip_whitespace=True)
    answer: str = Field(min_length=1, max_length=1800)
    round: int | None = Field(default=None, ge=1, le=5)


class InterviewQuestion(BaseModel):
    intent: Literal["answer","repeat","clarify","supplement","confirm"] = "answer"
    target_round: int | None = Field(default=None,ge=1,le=5)
    question: str = Field(min_length=1, max_length=1000)
    focus: str = Field(default="", max_length=100)


class InterviewReport(BaseModel):
    score: int = Field(ge=0, le=100)
    strengths: list[Description] = Field(max_length=10)
    weaknesses: list[Description] = Field(max_length=10)
    suggestions: list[Description] = Field(max_length=10)


class InviteGenerate(BaseModel):
    count: int = Field(default=20, ge=1, le=100)
    role: Literal["student", "teacher", "alumni"] = "student"
    expires_at: datetime | None = None


class SettingUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    base_url: str | None = Field(default=None, min_length=1, max_length=300)
    model: str | None = Field(default=None, min_length=1, max_length=160)
    max_output_tokens: int | None = Field(default=None, ge=100, le=16000)
    enabled: bool | None = None
