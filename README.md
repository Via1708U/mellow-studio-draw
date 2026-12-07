<p align="center"><img src="dist/assets/art/abstract-brush-gradient-transparent.png" alt="慢慢画室 Logo" width="112"></p>

# 慢慢画室 · Mellow Studio

把今天，慢慢拼起来。

一个以淡彩、纸张和手绘线条为视觉语言的数字创作画室。通过照片拼贴、自由绘画、曼陀罗和缠绕画练习，给日常留下一点创作的时间。面向桌面、手机和平板浏览器设计。

**私有项目 · 用于备份与受邀协作 · 未授予项目整体开源许可**

[English](README.en.md) · [使用指南](docs/USER_GUIDE.md) · [开发说明](docs/DEVELOPMENT.md) · [备份与部署](docs/DEPLOYMENT.md) · [协作规范](CONTRIBUTING.md)

![画室首页](docs/images/home.png)

## 可以做什么

| 创作空间 | 已实现的功能 |
| --- | --- |
| 我的桌面 | 拖动和摆放首页拼贴，记住桌面位置，重置布局 |
| 01 拼贴时光 | 导入照片、本机自动抠图、边缘擦除与恢复、文字样式、素材与图层排序 |
| 02 一笔一画 | 8 款曼陀罗、8 款缠绕画，每款 3 个变体，共 48 个选项 |
| 03 随心涂画 | 多种笔触预设、颜色/大小/透明度、平滑、停笔成形、对称辅助、撤销与重做 |
| 04 灵感小助手 | 输入一句中文描述，由 AI 生成可放入拼贴与绘画的素材；每个账号每天最多 5 张，需先部署 Supabase Edge Function |
| 手势画室 | 用户主动开启摄像头后，可捏合虚空绘画、移动拼贴、选色、调粗细、切换整笔橡皮、撤销与拍照加入拼贴 |
| 慢练习 | 跟随分步提示创作，也可以随时退出 |
| 我的作品 | IndexedDB 本地保存、重新打开、PNG/JPG 导出、`.mellow` 工程导入导出 |
| 账号 | 使用 Supabase Auth 的邮箱密码注册、登录、退出；我的作品与创作画布在未登录时会跳转到登录页 |
| 听见慢慢 | 雨声、海浪与合成旋律，音量调节与定时停止 |
| 画室导览 | 五步使用指引、完成后选择不再显示、设置中重新体验 |

交互包含轻柔的按钮反馈、工具切换和弹层过渡；支持系统“减少动态效果”偏好。

## 快速启动

需要 Python 3 或任意静态文件服务器。进入仓库根目录执行：

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

打开 <http://127.0.0.1:4173>。按 `Ctrl+C` 停止服务。

项目是纯静态页面，没有构建步骤，也不需要自己的后端。登录使用 Supabase Auth：第一次测试登录前，请按[部署说明](docs/DEPLOYMENT.md)创建 Supabase 项目，并把 Project URL 与 anon key 写进 `dist/supabase-config.local.js`（该文件已被 `.gitignore` 忽略，源码中不保存密钥）。未配置时，首页与练习页仍可正常浏览，登录页会提示“还没有配置 Supabase”。

请通过 HTTP 打开，避免双击 `index.html` 使用 `file://`。

## 画纸收藏

- **曼陀罗**：花瓣初开、银杏折扇、星芒折纸、拱窗回廊、月牙环舞、涟漪水轮、种子星盘、丝带旋结。
- **缠绕画**：潮汐小窗、叶脉手记、卵石小径、织带交错、梯田等高线、鱼鳞小扇、碎瓷留白、蕨芽旋纹。

这些是产品内的图案创作练习，不表示提供认证课程或专业治疗服务。

## 数据与隐私

照片编辑与自动抠图在浏览器中进行；抠图首次运行需要加载仓库内的模型与运行时文件。应用当前没有作品上传后端、云同步或访客分析脚本。静态托管服务可能产生访问日志，具体取决于部署方。

作品保存在当前浏览器的 IndexedDB。**备份代码不等于备份作品**：请另外导出 `.mellow` 工程文件。清理浏览器数据、使用无痕窗口、更换浏览器或站点地址，可能导致原有作品不可见或丢失。详情见[数据说明](docs/PRIVACY.md)。

账号只用于访问控制，由 Supabase Auth 托管：项目里只保存邮箱、密码哈希和可选的称呼，照片与作品仍只留在此设备浏览器。浏览器持有 Supabase 签发的会话令牌；退出登录只清除登录状态，不删除作品。

## 当前边界

- 灵感小助手依赖单独部署的 Supabase Edge Function（`supabase/functions/generate-art`），需要配置 `SILICONFLOW_API_KEY`；未部署或未配置时面板会提示服务未就绪。每个账号每天最多生成 5 张、全站每天最多 10 张（UTC 自然日，可用 `AI_DAILY_LIMIT` / `AI_GLOBAL_DAILY_LIMIT` 调整）。
- 手势画室需要 HTTPS 或 localhost、摄像头权限与本地 MediaPipe 资源；首次需运行 `bash scripts/fetch-gesture-assets.sh`。视频流只用于当前浏览器会话，关闭后会停止。
- 不支持真实 Apple Pencil 压感；笔触采用用户设置的宽度。
- 绘画橡皮为整笔擦除；抠图修整支持像素级擦除与恢复。
- 自动抠图对发丝、透明物体及复杂背景可能不够准确。
- 离线缓存不等于完整离线保障；需先成功加载相关资源。
- 手机、平板布局与触摸操作已实现，尚未完成全面机型兼容验证。
- 当前是独立网页应用，不是已发布的 React/Vue 组件库。
- 账号依赖 Supabase 项目：需要自行创建项目并把 URL 与 key 写进 `dist/supabase-config.local.js`（线上由 CI 注入）；未配置时只能浏览公开页面。当前没有找回密码和第三方登录入口，邮箱确认开关由 Supabase 后台决定。

## 项目结构

```text
dist/                    可直接部署的网页与静态资源
  index.html             页面、编辑器与弹层结构
  app.js                 Fabric 画布、工具与创作流程
  studio-design.css      视觉样式与动效
  experience.js          导航、示意动画与工具切换反馈
  auth.js                登录状态、Supabase 会话与路由守卫
  supabase-config.js     Supabase 配置读取器（不含密钥，密钥由本地文件 / CI 注入）
  login.js               登录与注册表单交互
  auth.css               登录页与账号入口样式
  paper-designs.js        16 款画纸与变体
  patterns.js            纹样与练习
  storage.js             IndexedDB 项目存储
  cutout*.js             本机抠图与 Worker
  tour.js / tour.css      新手导览与设置
  sw.js                  静态资源缓存
  assets/                字体、插画、声音、模型、运行时与 Supabase SDK
  licenses/              第三方许可证
  THIRD_PARTY.md         第三方组件与素材来源
docs/                    产品、开发、数据与部署说明
.github/                 Issue 与 Pull Request 模板
```

## 技术与素材

原生 HTML/CSS/JavaScript、Fabric.js 6.6.1、ONNX Runtime Web 1.20.1、U²-NetP、IndexedDB、Web Worker 和 Service Worker；账号使用 Supabase Auth 与官方 supabase-js 2.119.2（随仓库本地提供，不需要构建）。界面使用自托管霞鹜文楷；图标来自 Phosphor Icons。部分插画及 Logo 使用图像生成工具制作，声音为程序合成。

参见[第三方声明](dist/THIRD_PARTY.md)与[权利说明](RIGHTS.md)。仓库用于私有备份与受邀协作；公开发布、再分发或更改授权须由项目所有者另行决定。

## 协作与计划

修改前阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，通过仓库 Issue 记录问题和建议，通过 PR 描述变更与验证结果。[路线图](docs/ROADMAP.md)是规划，不代表已交付功能；[变更记录](CHANGELOG.md)记录当前整理基线。
