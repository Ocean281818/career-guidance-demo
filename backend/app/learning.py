"""Learning records shared only through explicit class membership."""

import json
import secrets
from collections import Counter

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .privacy import remove_contacts
from .matching import compare_profile

TOPICS = {
    "Python": [
        (
            "a = [1, 2]，b = a，执行 b.append(3) 后 len(a) 是多少？",
            ["2", "3", "报错"],
            1,
            "两个变量引用同一个列表。",
        ),
        (
            "函数默认参数写成 items=[] 有什么风险？",
            ["调用间共享列表", "一定抛异常", "每次都创建新列表"],
            0,
            "默认参数在函数定义时求值。",
        ),
        (
            "要按顺序读取超过内存容量的日志，优先选什么？",
            ["readlines()", "read()", "逐行迭代文件"],
            2,
            "逐行读取可以降低峰值内存。",
        ),
        (
            "判断一个变量是不是 None，推荐哪种写法？",
            ["x is None", "not x", "x == 0"],
            0,
            "is 检查对象身份，空列表和零也可能是假值。",
        ),
    ],
    "SQL": [
        (
            "保留左表全部记录，使用哪种连接？",
            ["INNER JOIN", "LEFT JOIN", "CROSS JOIN"],
            1,
            "左外连接会保留未匹配的左表记录。",
        ),
        ("过滤聚合后的分组，使用什么？", ["HAVING", "LIMIT", "WHERE"], 0, "HAVING 用于过滤分组结果。"),
        (
            "统计订单表所有行的数量，选择哪一项？",
            ["COUNT(可空字段)", "SUM(id)", "COUNT(*)"],
            2,
            "COUNT(*) 统计所有行，包括字段为空的行。",
        ),
        (
            "按成绩从高到低排序，选择哪一项？",
            ["ORDER BY score ASC", "ORDER BY score DESC", "GROUP BY score"],
            1,
            "DESC 指定降序。",
        ),
    ],
    "机器学习": [
        (
            "验证集误差上升，训练集误差持续下降，首先怀疑什么？",
            ["过拟合", "欠拟合", "显存不足"],
            0,
            "模型对训练数据拟合过度，泛化能力下降。",
        ),
        (
            "阳性率只有 1%，若希望减少漏检，应优先关注什么？",
            ["准确率", "参数量", "阳性召回率"],
            2,
            "召回率衡量真实阳性中被正确找出的比例。",
        ),
        (
            "同一患者有多张影像，如何划分训练集与测试集？",
            ["按像素随机", "按患者分组", "增强后随机打散"],
            1,
            "按患者分组有助于防止同一人的信息泄漏。",
        ),
        (
            "标准化所需的均值和方差应基于什么计算？",
            ["训练集", "全部样本", "测试集"],
            0,
            "只在训练集上拟合预处理参数。",
        ),
    ],
    "团队协作": [
        (
            "交付时间可能延误，优先怎么做？",
            ["等待截止日期", "同步影响和替代方案", "自行降低质量"],
            1,
            "提前沟通能让团队共同调整范围和排期。",
        ),
        (
            "两种技术方案有争议，如何推进？",
            ["约定指标做小实验", "直接投票", "选最新的"],
            0,
            "相同测试条件下的结果便于比较。",
        ),
        (
            "同学无法重现实验，第一步是什么？",
            ["直接重写", "只发结果图", "共享环境、输入与复现步骤"],
            2,
            "先对齐复现条件，再排查差异。",
        ),
        (
            "如何描述团队项目中的个人贡献？",
            ["把所有成果归给自己", "说明分工、行动与可查证结果", "只写团队人数"],
            1,
            "区分个人工作和团队成果，方便面试官核实。",
        ),
    ],
}


class Submission(BaseModel):
    topic: str
    answers: list[int] = Field(min_length=4, max_length=4)


def assessment(db, student, request):
    questions = TOPICS.get(request.topic)
    if not questions or any(i not in (0, 1, 2) for i in request.answers):
        raise HTTPException(422, "请完成所有题目")
    score = sum(q[2] == a for q, a in zip(questions, request.answers))
    db.execute(
        "INSERT INTO assessments(student,topic,score,total) VALUES(?,?,?,?)",
        (student, request.topic, score, len(questions)),
    )
    return dict(score=score, feedback=[{"answer": q[2], "why": q[3]} for q in questions])


class Story(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    direction: str = Field(min_length=1, max_length=60)
    destination: str = Field(min_length=1, max_length=100)
    journey: str = Field(min_length=10, max_length=800)
    advice: str = Field(min_length=2, max_length=400)


class Classroom(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=60)


class Comment(BaseModel):
    text: str = Field(max_length=600)


def new_class(db, owner, name):
    code = secrets.token_hex(6).upper()
    db.execute("INSERT INTO classes(owner,name,code) VALUES(?,?,?)", (owner, name, code))
    return {"code": code}


def classroom(db, class_id, owner):
    if not db.execute("SELECT 1 FROM classes WHERE id=? AND owner=?", (class_id, owner)).fetchone():
        raise HTTPException(404, "班级不存在")
    rows = db.execute(
        """SELECT u.display_name,m.student,m.note,p.skills_json,p.extra_json,g.state_json,j.title,j.analysis_json
        FROM members m JOIN users u ON m.student=u.id
        LEFT JOIN student_profiles p ON p.user_id=m.student LEFT JOIN growth g ON g.student_id=m.student
        LEFT JOIN targets t ON t.student=m.student LEFT JOIN jobs j ON j.id=t.job
        WHERE m.class_id=? ORDER BY u.display_name""",
        (class_id,),
    )
    people = []
    demands, gaps = Counter(), Counter()
    for r in rows:
        skills = json.loads(r["skills_json"] or "[]")
        growth = json.loads(r["state_json"] or "{}")
        target = r["title"] or json.loads(r["extra_json"] or "{}").get("target") or growth.get("direction", "")
        required = json.loads(r["analysis_json"] or "{}")
        missing = compare_profile(required, {"skills": skills})["missing_skills"]
        for skill in required.get("required_skills", []):
            demands[skill] += 1
            if skill in missing:
                gaps[skill] += 1
        people.append(
            dict(
                id=r["student"],
                name=r["display_name"],
                target=remove_contacts(target),
                skills=remove_contacts(skills),
                missing=missing,
                note=r["note"],
            )
        )
    return dict(
        students=people,
        gaps=[dict(name=k, missing=v, total=demands[k]) for k, v in gaps.most_common(8)],
        targets=Counter(p["target"] for p in people if p["target"]),
    )
