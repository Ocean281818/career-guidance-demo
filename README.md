# 大海大海浪浪浪

面向高校学生的职业成长与求职指导开源项目。项目把岗位探索、技能画像、简历完善、模拟面试和长期成长路线放在同一个工作台中，支持学生、教师、校友和管理员等使用角色。

## 界面预览

![工作台界面](./public/images/dashboard-overview-redacted.png)

截图中的个人姓名已经做隐私遮挡。界面采用浅色像素风，适配桌面端、iPad 和手机端。

## 主要功能

### 学生端

- 邀请码注册、登录和个人资料管理
- 岗位浏览、收藏、比较和职业目标设置
- 技能自评、能力测评和综合能力画像
- 人岗匹配、技能差距分析和个性化成长路线
- 四周实践任务，以及后续阶段的项目和岗位建议
- 简历编辑、AI 辅助完善、版本记录和 PDF 导出
- 文字模拟面试和浏览器语音面试
- 面试历史、复盘报告和阶段成果记录

### 教师端

- 班级学情和技能缺口查看
- 学生人才推荐和岗位匹配
- 班级技能需求汇总
- 基于市场样本的教学建议
- 岗位趋势、紧缺技能和市场状态分析

### 校友端

- 校友身份邀请码注册
- 岗位录入和岗位分析
- 匿名职业经历分享

### 管理员端

- 学生、教师和校友邀请码管理
- 注册用户和使用记录查看
- AI 服务状态配置
- 岗位同步与人工核验

## 技术栈

- 前端使用 React、TypeScript 和 Vite
- 后端使用 Python、FastAPI 和 SQLite
- 使用 Docker Compose 运行前后端服务
- 使用 GitHub Actions 执行构建、测试和发布检查
- 使用响应式 CSS 和像素风设计系统

## 本地运行

### 1. 启动后端

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

编辑 `backend/.env`，至少填写应用密钥、管理员密码和 AI 服务连接信息。敏感配置只放在本地环境变量或私有配置文件中。

```bash
uvicorn app.main:app --reload
```

### 2. 启动前端

```bash
npm install
npm run dev
```

前端开发服务器默认通过 `/api` 访问后端接口。生产环境可以使用 Nginx、Caddy 或其他反向代理转发前端和 API 请求。

## Docker 运行

```bash
docker compose up -d --build
```

运行前请准备私有环境配置，并为数据库目录保留持久化存储。生产部署建议启用 HTTPS、限制跨域来源，并定期备份 SQLite 数据库。

## 测试与检查

前端检查和构建

```bash
npm run lint
npm run build
```

后端测试

```bash
PYTHONPATH=backend python -m unittest discover -s backend/tests -p 'test_*.py' -v
```

项目还提供试用验收测试，用于检查邀请码注册、核心流程和小规模并发场景。

## 项目结构

```text
src/              前端页面、组件和样式
backend/app/      后端 API、业务逻辑和数据访问
backend/tests/    后端测试
deploy/           容器和自动更新配置
docs/             试用说明和功能文档
public/           公共静态资源
```

## 隐私与安全

- 不要提交 API 密钥、管理员密码、邀请码、数据库文件和真实用户资料
- 截图、演示数据和日志应去除姓名、联系方式和其他个人信息
- 生产环境应使用独立密钥，并限制跨域来源
- 语音功能需要用户主动授权麦克风，系统只保存面试文字和报告
- 岗位公开信息需要在展示前核对来源和有效期

## 开源许可

本项目采用 MIT License。第三方组件和素材的许可信息见 [`THIRD_PARTY_NOTICES`](./THIRD_PARTY_NOTICES)。

## 当前定位

这是一个面向课程试用、产品演示和小规模用户验证的开源 Demo。项目重点是完整展示职业成长服务流程，生产环境使用前应根据实际学校、企业和隐私要求补充鉴权、审计、数据备份和运维策略。
