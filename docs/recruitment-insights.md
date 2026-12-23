# 岗位来源、市场洞察与能力画像

「岗位探索」下的「招聘渠道」展示授权范围内的岗位线索、最后同步时间和原站入口。校招宝使用免费查询，保留署名及对应站内链接。BOSS 直聘、实习僧、牛客、高校就业网、国聘和 24365 提供原站入口。企业 Greenhouse 招聘板块可按公司授权单独开启。

## CloudCone 定时同步

系统每小时检查是否到达同步时间。自动来源每六小时刷新，来源失败后按重试时间恢复。管理员可在「招聘渠道」选择手动同步。服务使用现有 API 容器和持久化数据卷。

```bash
sudo install -m 644 /opt/career-guidance-demo/current/deploy/career-demo-job-sync.service /etc/systemd/system/
sudo install -m 644 /opt/career-guidance-demo/current/deploy/career-demo-job-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now career-demo-job-sync.timer
sudo systemctl start career-demo-job-sync.service
```

本地开发可先启动 API 创建 SQLite 表，再在后端目录运行 `python -m app.job_feeds`。测试使用模拟数据源，无需调用真实招聘接口或生图模型。

## 市场统计口径

市场洞察仅统计可留存、能追溯原文、已核验的公开校招和实习岗位。样例、职业参考、自录岗位、第三方检索缓存和到期岗位从样本中排除。页面区分岗位数量、薪资披露率和独立的地区报告。趋势由可比周期样本计算，缺少同地区、同职业、同期的人才供给数据时，紧缺或饱和程度显示数据不足。

## 画像与海报

学生可在个人资料页展开每项能力的依据。自评、测评、项目与面试复盘分别展示。未提供证据的维度显示待补充。任课教师只可查看授权到本班的教学画像，按班撤回或退班后停止访问完整画像。班级教学建议使用班级汇总和公开招聘信号。

GPT 插画请求仅使用预设方向和视觉风格，海报文字、雷达图和分数由网站排版。海报默认只对学生本人开放。服务器存一份最近生成的插画，同方向、同风格可复用。服务暂不可用时可下载基础 PNG。模型和日上限由服务端 `SUB2API_IMAGE_MODEL`、`POSTER_DAILY_LIMIT` 控制。
