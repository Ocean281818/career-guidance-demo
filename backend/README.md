# 大海大海浪浪浪 Demo 后端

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

首次启动会创建管理员账号。账号默认是 `2818185169`。请通过 `ADMIN_PASSWORD` 提供密码。没有提供时，系统会生成随机密码并写入本地的 `admin-bootstrap.txt`，该文件已被 Git 忽略。

## 重要配置

- `SUB2API_BASE_URL` 指向现有 Sub2API 的 OpenAI 兼容接口。
- `SUB2API_API_KEY` 只放在服务器环境变量或私有 `.env` 文件中。
- `SUB2API_MODEL` 是当前使用的模型名称。
- `DATABASE_PATH` 指向持久化 SQLite 文件。

未配置 API Key 时，AI 接口使用本地 mock fallback，便于页面开发和测试。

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

完整接口可通过 `/docs` 查看。
