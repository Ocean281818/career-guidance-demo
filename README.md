# 大海大海浪浪浪 · Career Demo

当前默认模型是 gpt-6.2-sol，推理强度是 xhigh，上下文窗口配置为 900,000 tokens。

面向人工智能专业学生的职业成长与求职指导 Demo。项目包含学生端、教师端、校友端和管理员后台，使用邀请码注册，AI 能力通过服务器上的 Sub2API 接口调用。

## 功能

- 邀请码注册、账号登录和角色分配
- 岗位录入、岗位浏览和 AI 岗位分析
- 学生技能与项目档案
- 人岗匹配展示和成长建议
- 简历编辑、五维评价、版本回看、精简草稿与 PDF 下载
- 文字和网页语音面试，支持综合、技术一面、技术二面、HR 和自我介绍专项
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

## 50 人邀请码试用

管理员在「管理后台 → 邀请码」依次生成学生 40 个、教师 5 个、校友 5 个码。每批生成后立即下载并按角色保存，再生成下一批。注册页不要求手动选择角色，系统根据邀请码分配身份。邀请码使用一次后失效，也可设置有效期并提前停用未使用的码。

50 人是试用账户规模。并发验收按 3 人混合使用的场景设计。课堂集中体验时可分组进行 AI 和语音任务，让参与者先浏览岗位、填写资料和规划成长路线。AI 服务当前同时处理 2 个请求，排队超过 12 秒会提示稍后重试。语音名额见下方说明。

在仓库根目录安装好后端依赖后，可运行本地验收。

```bash
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_pilot_acceptance.py' -v
```

验收脚本用临时数据库和合成账号覆盖 50 人邀请码注册与防复用、3 人并发使用核心功能。AI 和语音使用本地替身。现场协调、Word 功能核对及真实用户记录模板见[试用手册](docs/pilot-trial.md)。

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

## 职业成长与推荐

- 学生可跳过短测评，自选十二个方向之一。每个方向保留独立年度路线。首月安排四周任务，第 2–3、4–6 和 7–12 月分别安排技能巩固、独立项目和岗位实践，可以提前查看并按阶段记录成果。旧路线保留原来的周任务，并补充对应方向的长期建议。输入成果并确认后才可加入个人项目。
- 匹配以技能自评对照明确岗位等级，未给等级时参考第三级。必备技能贡献 60%，项目关联贡献 20%，实习、竞赛和作品关联贡献 10%，加分技能贡献 10%。没有加分项时必备技能占 70%。文本关联按关键词和简单否定规则估计，无法证明实际能力。时间条件独立判断。
- 人才推荐默认关闭。学生开启并保存后，站内教师可查看姓名、专业年级、技能、实习时间和项目。系统分别判断必备技能及时间条件，候选人满足推荐条件时，教师可以按岗发出邀请。请勿在项目中填写联系方式。关闭后移除候选信息及待处理邀请。已分享的简历在简历页单独撤回，编辑保存后旧授权失效。下载按每批最多 20 份操作。
- 模型诊断仅提供建议，采纳后进入草稿。简历联系方式由学生选填，包含于 PDF，独立联系字段不参与 AI 请求。一般控制在 A4 一页，导出及分享前限制最多 1.5 页。
- 管理员可生成学生、教师和校友邀请码。校友可查看、录入岗位和重新分析自己录入的岗位。

## 岗位库与实践

- 初始库有 50 条带来源的公开岗位、35 条练习样例。岗位通过已核验在招、待核验、可能过期和职业参考区分状态，管理员可在岗位详情人工核验。中文摘要及练习仅供参考，请打开原链接确认是否仍在招及具体条件。招聘渠道页另有定时同步的公开线索，与主岗位库分开展示。
- 可收藏、比较岗位并将其设为职业目标。按目标分别保留每四周的实践记录。生成下一阶段会参考上期成果、最近四次测评和对应岗位最近一次面试短板。自评与练习分开。能力测评包含 12 个主题、96 道题，分基础练习与场景应用，提供逐题解析、实践建议和分卷历史。练习结果用于个人成长参考。
- 学生自愿加入班级后，教师可查看姓名、技能和目标差距并写指导留言。学生可按班级自愿提交或撤回想学的技能，教师看到的是汇总。教学建议使用班级汇总与所选市场样本，班级关系不授予简历下载权限。
- 校友可在站内发布一份不显示署名的经历，也可修改或撤下。请勿提交私人联系方式或单位保密信息。
- 旧简历版本只对本人可见，历史列表展示最近 20 个版本。精简可能省略素材，请核对后再保存。管理端使用统计按北京时间分组，导出不含用户身份信息。

## 浏览器语音面试

生产环境使用 HTTPS，配置 CORS_ORIGINS 为准确的页面来源。部署代理需转发 WebSocket 升级请求。开发时可设置 CORS_ORIGINS=http://127.0.0.1:4173 并在该地址打开 Vite。配置仅通过后端环境变量注入。VOICE_ENABLED=1 时需同时设置 VOICE_KEY、VOICE_SPEAKER、VOICE_ASR 和 VOICE_TTS，具体资源需已开通。关闭语音时将 VOICE_ENABLED 设为 0 并重建 API 容器，文字面试独立可用。

面试准备页可直接拨打语音或开始文字面试，可使用个人资料或已保存简历。浏览器获得麦克风权限后再创建语音面试，等连接就绪才开启音轨。接通后，浏览器将检测到的语音发送给后端，由豆包流式识别和合成。本站仅持久化文字和报告。麦克风授权需用户操作。建议佩戴耳机。语音与文字共用同一场面试，补充和澄清不推进主问题。切换后台时自动挂断。当前单进程最多同时连接四名学生，每人一个连接，每次最长 30 分钟。通话效果取决于设备回声消除、网络与模型响应时间。

首次升级前备份数据库。首次启动会在事务内重建两张身份相关表并检查外键。回退时应保留新数据，禁用语音可单独处理。旧版前端不认识校友身份，不应在已有校友注册后直接回退旧版前端。
