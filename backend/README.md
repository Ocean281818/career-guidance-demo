# 大海大海浪浪浪后端

后端使用 FastAPI 和 SQLite，提供邀请码注册、学生档案、岗位分析、简历、文字模拟面试、教师推荐和管理员配置接口。

## 本地运行

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env
set -a && source .env && set +a
.venv/bin/uvicorn app.main:app --reload --port 8000
```

首次启动会创建管理员账号。请通过环境变量设置管理员密码，敏感配置不要提交到 Git。

## 重要配置

- 应用密钥和管理员密码只放在本地环境变量或私有配置文件中
- AI 服务通过后端环境变量配置，可以使用兼容 OpenAI API 的服务
- `DATABASE_PATH` 指向持久化 SQLite 文件
- 未配置 AI 服务时，开发环境可以使用本地 mock fallback

## 主要接口

- `POST /api/auth/register` 使用一次性邀请码注册
- `POST /api/auth/login` 登录
- `POST /api/admin/invites/generate` 生成邀请码
- `GET /api/admin/invites` 查看邀请码状态
- `POST /api/jobs` 创建岗位并分析岗位描述
- `PUT /api/profile` 保存学生档案
- `POST /api/resumes/generate` 生成岗位定制简历
- `POST /api/interviews` 创建文字面试
- `POST /api/interviews/{id}/turn` 提交回答并获得追问
- `POST /api/interviews/{id}/finish` 生成面试报告

完整接口可以通过 `/docs` 查看。
