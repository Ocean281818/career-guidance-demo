# 职迹 AI · Career Demo

面向人工智能专业学生的职业成长与求职指导 Demo。项目包含学生端、教师端和管理员后台，使用邀请码注册，AI 能力通过服务器上的 Sub2API 接口调用。

## 功能

- 邀请码注册、账号登录和角色分配
- 岗位录入、岗位浏览和 AI 岗位分析
- 学生技能与项目档案
- 人岗匹配展示和成长建议
- 一页简历编辑与浏览器 PDF 打印
- 文字对话式模拟面试
- 教师查看推荐学生
- 管理员生成和停用邀请码
- 管理员查看 AI 配置
- SQLite 持久化和操作日志
- Docker Compose 部署
- GitHub Actions 自动部署

## 本地运行

先启动后端。

\`\`\`bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
APP_SECRET=local-secret ADMIN_PASSWORD='DemoAdmin123!' uvicorn app.main:app --reload
\`\`\`

再启动前端。

\`\`\`bash
npm install
npm run dev
\`\`\`

前端开发服务器会把 \`/api\` 请求代理到 \`http://127.0.0.1:8000\`。生产环境使用 Nginx 和 Caddy 转发同一路径。

## 默认管理员

管理员账号是 \`2818185169\`。部署时通过 \`ADMIN_PASSWORD\` 设置密码。如果未设置，后端首次启动会生成一次随机密码并写入被 Git 忽略的 \`backend/admin-bootstrap.txt\`。

## CloudCone 部署

复制 \`.env.example\` 为服务器上的 \`.env\`，填写 \`APP_SECRET\`、\`ADMIN_PASSWORD\`、\`SUB2API_API_KEY\` 和需要的模型名。

\`\`\`bash
docker compose up -d --build
\`\`\`

将 \`deploy/Caddyfile.career.example\` 的站点规则加入现有 Caddy，访问入口为 \`career.haiiocean.site\`。

## GitHub Actions

推送到 \`main\` 后，工作流会运行前端构建、后端编译检查，再通过 GitHub Secrets 更新 CloudCone。需要配置 \`CLOUDCONE_HOST\`、\`CLOUDCONE_USER\`、\`CLOUDCONE_SSH_KEY\` 和 \`CLOUDCONE_PROJECT_DIR\`。

## 隐私

不要提交 Sub2API Key、管理员密码、邀请码、数据库文件、真实用户资料或日志。项目根目录的 \`THIRD_PARTY_NOTICES\` 用于记录 VueBits 等第三方组件的许可。
