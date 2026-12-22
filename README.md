# 大海大海浪浪浪 · Career Demo

当前默认模型是 gpt-6.2-sol，推理强度是 xhigh，上下文窗口配置为 900,000 tokens。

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

服务器上的 `/opt/career-guidance-demo/.env` 只保存应用密钥、管理员密码和 Sub2API 配置，不提交到 GitHub。将仓库中的 `deploy/` 文件复制到服务器同名目录，并确保 `.env` 权限为 `0600`。

首次部署前设置 `CADDY_NETWORK` 为现有 Caddy 容器所在的 Docker 网络。`deploy/pull.py` 会从公开 GitHub API 查询 `main` 分支最新一次成功的 CI，将通过测试的提交拉取到本地，构建固定版本镜像，检查健康状态后切换运行版本。它不会把 CloudCone 登录密钥放进 GitHub，也不会覆盖 SQLite 数据卷。

将 `deploy/Caddyfile.career.example` 的站点规则加入现有 Caddy，并让 Caddy 容器加入同一个 Docker 网络。站点入口是 `https://career.haiiocean.site`。

```bash
sudo install -d -m 700 /opt/career-guidance-demo
sudo install -m 600 /path/to/private/.env /opt/career-guidance-demo/.env
sudo cp deploy/pull.py deploy/career-demo-update.service deploy/career-demo-update.timer /opt/career-guidance-demo/
printf 'CADDY_NETWORK=cliproxy-vps_cpa_net\n' | sudo tee /opt/career-guidance-demo/gateway.env >/dev/null
sudo chmod 600 /opt/career-guidance-demo/gateway.env
sudo env CADDY_NETWORK=cliproxy-vps_cpa_net /usr/bin/python3 /opt/career-guidance-demo/pull.py
```

部署脚本会在更新前备份 SQLite，使用文件锁避免并发更新，启动后检查 `/api/health` 和前端入口。失败时恢复到上一版本并保留数据。生产系统可安装 `deploy/career-demo-update.service` 和 `.timer`，每五分钟检查一次成功的 CI。

```bash
sudo cp /opt/career-guidance-demo/career-demo-update.service /etc/systemd/system/
sudo cp /opt/career-guidance-demo/career-demo-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now career-demo-update.timer
```

## GitHub Actions

推送到 `main` 或提交 Pull Request 后，工作流会运行前端构建、后端测试、部署文件测试和 Docker Compose 烟雾测试。CloudCone 由服务器定时查询公开的 workflow 结果并主动拉取成功的提交，因此 GitHub Actions 不需要 CloudCone SSH Secrets。只有受控的 `main` 分支成功 CI 才会进入部署候选。

## 隐私

不要提交 Sub2API Key、管理员密码、邀请码、数据库文件、真实用户资料或日志。项目根目录的 \`THIRD_PARTY_NOTICES\` 用于记录 VueBits 等第三方组件的许可。
