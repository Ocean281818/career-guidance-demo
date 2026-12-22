from __future__ import annotations

from io import BytesIO
from typing import Any

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen.canvas import Canvas


FONT = "STSong-Light"
pdfmetrics.registerFont(UnicodeCIDFont(FONT))


class ResumeOverflow(ValueError):
    pass


def _wrapped(text: str, size: int, width: float) -> list[str]:
    lines = []
    for paragraph in text.splitlines():
        line = ""
        x = 0.0
        for char in paragraph:
            char_width = pdfmetrics.stringWidth(char, FONT, size)
            if x + char_width > width and line:
                lines.append(line)
                line, x = "", 0.0
            line += char
            x += char_width
        if line:
            lines.append(line)
    return lines


def _names(items: list[Any]) -> list[str]:
    return [str(item.get("name", "") if isinstance(item, dict) else item) for item in items]


def render_resume_pdf(resume: dict[str, Any], display_name: str, *, one_page: bool=False) -> bytes:
    content = resume["content"]
    width, height = A4
    margin = 54
    maximum = height - 2 * margin
    rows: list[tuple[str, int, str, int]] = []

    def add(text: str, size: int = 11, color: str = "#252525", before: int = 0) -> None:
        for index, line in enumerate(_wrapped(text.strip(), size, width - 2 * margin)):
            rows.append((line, size, color, before if index == 0 else 0))

    add(display_name, 29, "#151515")
    add(content.get("headline") or resume["title"], 15, "#3c4d60", 8)
    add(content.get("contact") or "",size=10,before=6)
    add(content.get("summary") or "", before=12)

    education = content.get("education") or {}
    education_text = " · ".join(str(education.get(key) or "") for key in ("school", "major", "grade") if education.get(key))
    if education_text:
        add("教育背景", 14, "#234c73", 18)
        add(education_text, before=4)

    skills = "、".join(name for name in _names(content.get("skills") or []) if name)
    if skills:
        add("专业技能", 14, "#234c73", 18)
        add(skills, before=4)

    projects = content.get("projects") or []
    if projects:
        add("项目经历", 14, "#234c73", 18)
        for project in projects:
            if isinstance(project, dict):
                add(str(project.get("name") or ""), 12, "#151515", 8)
                add(str(project.get("detail") or ""))
            elif isinstance(project, str):
                add(project, before=6)

    for field, title in (("internships","实习经历"),("awards","竞赛与证书"),("portfolio","作品及链接")):
        value = content.get("extras",{}).get(field)
        if value:
            add(title,14,"#234c73",18)
            add(value,before=4)
    output = BytesIO()
    pdf = Canvas(output, pagesize=A4, pageCompression=1)
    pdf.setTitle(resume["title"])
    page, used = 1, 0
    for text, size, color, before in rows:
        advance = before + size + 6
        if used + advance > maximum:
            pdf.showPage()
            page, used = page + 1, 0
        if (one_page and page > 1) or page > 2 or (page == 2 and used + advance > height / 2 - margin):
            raise ResumeOverflow("简历内容超过 1.5 页。请缩短简介或项目描述后再导出。")
        used += advance
        pdf.setFont(FONT, size)
        pdf.setFillColor(HexColor(color))
        pdf.drawString(margin, height - margin - used, text)
    pdf.save()
    return output.getvalue()
