"""Learning records shared only through explicit class membership."""

import json
import secrets
import re
import unicodedata
from collections import Counter

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .profile_insight import build_profile_insight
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
    "RAG 与评测": [
        (
            "课程问答答错了。检索返回的五段资料没有一段包含正确答案，应先做哪项排查？",
            ["调高生成温度再试", "核对正确段落是否入库，并检查检索能否找到它", "从同一个模型多次采样，投票选择答案"],
            1,
            "模型没有拿到依据时，先找出入库或检索的问题，才能判断生成环节是否有问题。",
            "选 5 道课程题，标出各自的答案段落。逐题记录正确段落是否进入前 5 个结果，检查漏掉的段落。",
        ),
        (
            "固定一套题后，将文档分段从 200 字调到 500 字。怎样判断这次变化有没有帮助？",
            ["沿用同一批文档、题目和生成设置，比较检索命中与引用正确性", "给每种分段各换一批题，把答得最好的几道拿来比较", "只比较两种做法的输出字数"],
            0,
            "一次只改变分段方式，才能把变化归因于分段，而不是题目难度或模型设置。",
            "用相同问题集跑两次，把「检索命中」「引用是否支持结论」和一个失败案例写进对照表。",
        ),
        (
            "同学问的是上学期的补考时间，知识库只有本学期通知。助手应怎样回应？",
            ["把本学期日期当作推测答案", "引用日期最接近的通知，让同学自行判断", "说明资料缺失，并指向负责发布通知的渠道"],
            2,
            "先明确缺少上学期的可靠依据。引用存在但不相关的通知，仍会误导用户。",
            "在题集中加入 3 道资料无法回答的问题，检查回答是否说明缺少依据，并记录误答。",
        ),
        (
            "问答助手会带引用，但出现了「引用段落真实存在，结论和原文相反」。哪项检查能发现这个问题？",
            ["统计回答带了多少个引用", "逐条对照关键结论和引用原句，判断引用是否支持结论", "只检查引用链接能不能打开"],
            1,
            "链接存在只证明能找到文档。引用质量要看段落是否支持答案的关键事实。",
            "抽取最近 5 条问答，给每条关键结论标注「支持」「无关」或「矛盾」，优先修复矛盾案例。",
        ),
    ],
    "工程实践": [
        (
            "测试版页面有时加载失败。要区分本地网络问题和服务请求失败，应该先留下什么？",
            ["记录时间、操作步骤、请求状态和可用于追踪的编号", "记下使用了什么操作系统", "只截一张空白页面"],
            0,
            "可复现的操作和请求状态能把浏览器现象与服务日志对应起来。分享记录前应去掉账号或令牌。",
            "在自己的测试环境触发一次请求失败，记录期待结果、实际结果、请求状态与复现步骤。",
        ),
        (
            "点保存后一直没有响应。用户可能再按一次，服务却已经写入了第一条记录。哪种做法能防止重复记录？",
            ["延长按钮的禁用时间", "由服务端为一次提交去重，同一次重试返回已有结果", "让手机端延迟五秒再提交"],
            1,
            "客户端提示可以减少误触，服务端去重才能覆盖多个标签页和超时后重试。",
            "给一次保存设计可重复使用的请求编号，写出「双击保存」和「超时后重试」的预期结果。",
        ),
        (
            "修复了岗位搜索漏掉带空格的关键词。发布前怎样判断修复可靠？",
            ["打开首页确认能显示", "只跑一次正常搜索", "补上旧问题的复现用例，同时回归正常、空输入和无结果场景"],
            2,
            "旧问题用例证明修复有效，邻近用例能发现修复对原有行为产生的影响。",
            "为一个自己做过的搜索框设计 4 个输入用例，给每个用例写上可检查的预期结果。",
        ),
        (
            "现场演示依赖的模型暂时超时，学生刚输入的项目介绍还在页面上。哪个处理最合适？",
            ["保留输入，说明未生成，提供重试或先保存草稿", "清空表单后提示稍后访问", "把默认示例标记为该学生的生成结果"],
            0,
            "用户需要看到请求状态、保留已投入的工作，并能选择下一步。默认示例应明确标识其来源。",
            "模拟一次接口超时，检查草稿是否保留、失败提示是否清楚、重试是否会重复保存。",
        ),
    ],
    "项目沟通": [
        (
            "课程助手临近演示，老师临时提出再加三个功能。团队只剩半天，如何安排？",
            ["按顺序做完三个新功能，再统一测试", "约定本轮验收的核心任务，确认取舍并把其余需求列入后续", "由每位成员各接一个新功能，演示时再合并"],
            1,
            "先让团队和需求方对上线范围达成一致，给关键流程留出联调与验证时间。",
            "挑一个自己的项目，把待办划为「本轮必做」「有时间再做」「后续做」，并写一句取舍理由。",
        ),
        (
            "同学反馈「简历操作不直观」。准备修改前，怎样问能得到可用的信息？",
            ["请同学描述当时在做的任务、点过的按钮和停住的那一步", "问他最喜欢哪个网站的配色", "问他是不是觉得按钮太多"],
            0,
            "从具体任务和卡点追问，可找到阻碍操作的原因。带有预设答案的问题容易影响反馈。",
            "邀请同学完成一项页面任务。记录用时、停住的位置和一句原话，再提出一项可验证的修改。",
        ),
        (
            "接口晚一天才能交付，手机页面和联调演示都依赖它。同步消息至少应包含什么？",
            ["只告诉大家接口还在做", "只发新预计完成时间", "说明影响、可先用的替代方案、负责人和下次反馈时间"],
            2,
            "成员要据此调整安排。给出影响与临时方案可以让其他人继续推进，明确下次反馈时间便于再决策。",
            "用四句话模拟发一条进度消息，依次写出现状、影响、替代安排和下一个检查点。",
        ),
        (
            "面试官问「项目效果提高 20% 是你做的吗？」如何答得准确？",
            ["直接把 20% 写成个人贡献", "区分团队指标和个人改动，交代数据口径与对照结果", "只讲所用框架和负责页面"],
            1,
            "可核对的个人贡献应连到具体动作和证据。团队指标可以说明背景，但需要明确测量对象和比较条件。",
            "准备一个 60 秒的项目说明，写下你负责的动作、结果出自哪次测试、还有哪些限制。",
        ),
    ],
}


class Submission(BaseModel):
    topic: str
    answers: list[int] = Field(min_length=4, max_length=4)


def assessment(db, student, request):
    questions = TOPICS.get(request.topic)
    if (
        not questions
        or len(request.answers) != len(questions)
        or any(not 0 <= answer < len(question[1]) for question, answer in zip(questions, request.answers))
    ):
        raise HTTPException(422, "请完成所有题目")
    score = sum(q[2] == a for q, a in zip(questions, request.answers))
    db.execute(
        "INSERT INTO assessments(student,topic,score,total) VALUES(?,?,?,?)",
        (student, request.topic, score, len(questions)),
    )
    feedback = []
    for _, _, correct_answer, explanation, *practice in questions:
        item = {"answer": correct_answer, "why": explanation}
        if practice:
            item["practice"] = practice[0]
        feedback.append(item)
    return {"score": score, "feedback": feedback}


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


class ProfileSharing(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    enabled: bool
    project_summary: str = Field(default="", max_length=400)


_CONTACT = re.compile(
    r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}|"
    r"(?<!\d)(?:\+?\d[ .()\-]*){7,}(?!\d)|"
    r"(?:微信|wechat|qq|手机号|电话|邮箱)\s*[:：号]?\s*[@A-Za-z0-9_+].*",
    re.I,
)


def share_class_profile(db, class_id, student, request):
    summary = unicodedata.normalize("NFKC", request.project_summary) if request.enabled else ""
    if _CONTACT.search(summary) or remove_contacts(summary) != summary:
        raise HTTPException(422, "项目摘要请移除联系方式，只填写项目内容、个人贡献和成果")
    updated = db.execute(
        "UPDATE members SET profile_shared=?,project_summary=? WHERE class_id=? AND student=?",
        (int(request.enabled), summary, class_id, student),
    )
    if not updated.rowcount:
        raise HTTPException(404, "你尚未加入此班级")


def new_class(db, owner, name):
    code = secrets.token_hex(6).upper()
    db.execute("INSERT INTO classes(owner,name,code) VALUES(?,?,?)", (owner, name, code))
    return {"code": code}


def classroom(db, class_id, owner):
    if not db.execute("SELECT 1 FROM classes WHERE id=? AND owner=?", (class_id, owner)).fetchone():
        raise HTTPException(404, "班级不存在")
    rows = db.execute(
        """SELECT u.display_name,m.student,m.note,m.profile_shared,p.skills_json,p.extra_json,
                  g.state_json,j.title,j.analysis_json
        FROM members m JOIN users u ON m.student=u.id
        LEFT JOIN student_profiles p ON p.user_id=m.student LEFT JOIN growth g ON g.student_id=m.student
        LEFT JOIN targets t ON t.student=m.student LEFT JOIN jobs j ON j.id=t.job
        WHERE m.class_id=? ORDER BY u.display_name""",
        (class_id,),
    )
    people = []
    demands, gaps, unknown, levels = Counter(), Counter(), Counter(), Counter()
    shared = 0
    active_growth = 0
    for r in rows:
        skills = json.loads(r["skills_json"] or "[]")
        growth = json.loads(r["state_json"] or "{}")
        target = r["title"] or json.loads(r["extra_json"] or "{}").get("target") or growth.get("direction", "")
        required = json.loads(r["analysis_json"] or "{}")
        breakdown = compare_profile(required, {"skills": skills}).get("breakdown", [])
        for row in breakdown:
            name = row["skill"]
            demands[name] += 1
            if row["level"] <= 0:
                unknown[name] += 1
            elif row["level"] < row["target"]:
                gaps[name] += 1
        for skill in skills:
            levels[skill["level"]] += 1
        people.append(
            dict(
                id=r["student"],
                name=r["display_name"],
                target=remove_contacts(target),
                skills=remove_contacts(skills),
                missing=remove_contacts([row["skill"] for row in breakdown if row["level"] < row["target"]]),
                profile_shared=bool(r["profile_shared"]),
                note=r["note"],
            )
        )
        if r["profile_shared"]:
            shared += 1
            active_growth += int(
                any((growth.get("progress") or {}).values())
                or any((growth.get("milestones") or {}).values())
            )
    assessed = db.execute(
        """SELECT COUNT(DISTINCT a.student) FROM assessments a
           JOIN members m ON m.student=a.student WHERE m.class_id=? AND m.profile_shared=1""",
        (class_id,),
    ).fetchone()[0]
    return dict(
        students=people,
        gaps=[
            dict(name=remove_contacts(name), missing=gaps[name] + unknown[name], total=demands[name],
                 below=gaps[name], unknown=unknown[name], meets=demands[name] - gaps[name] - unknown[name])
            for name in sorted(demands, key=lambda name: (-(gaps[name] + unknown[name]), -demands[name], name))[:8]
        ],
        targets=Counter(p["target"] for p in people if p["target"]),
        insights={
            "shared": shared,
            "assessed": assessed,
            "active_growth": active_growth,
            "levels": [{"level": level, "count": count} for level, count in sorted(levels.items())],
        },
    )


def class_profile(db, class_id, teacher, student):
    membership = db.execute(
        """SELECT m.profile_shared,m.project_summary
           FROM members m JOIN classes c ON c.id=m.class_id
           WHERE m.class_id=? AND c.owner=? AND m.student=?""",
        (class_id, teacher, student),
    ).fetchone()
    if not membership or not membership["profile_shared"]:
        raise HTTPException(404, "该班级暂无已授权画像")
    insight = build_profile_insight(db, student, teacher=True)
    insight["project_summary"] = membership["project_summary"]
    return insight
