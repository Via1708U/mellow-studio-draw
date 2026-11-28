# 变更记录

本记录从仓库资料整理开始，不反推未经核验的历史版本号。

## 未发布的仓库整理

- 增加账号功能：登录与注册页、Supabase Auth 邮箱密码登录、登录状态保持、路由守卫与退出登录。
- 前端保持纯静态：使用官方 supabase-js 2.119.2（本地引入），项目地址与 anon key 写在 `dist/supabase-config.js`，`dist/` 可直接部署到 GitHub Pages。
- 移除临时的 Node 账号服务方案，不再需要自建后端或账号数据库。
- 补充中文主 README、英文介绍、使用、开发、部署与数据说明。
- 增加私有协作规范、权利说明、安全反馈和 Issue/PR 模板。
- 准备独立 GitHub 上传包，排除原托管身份配置与 Git 历史。
- 接入本地手势画室：按需开启摄像头、手势绘画与拼贴、整笔橡皮/撤销/删除确认、镜头拍摄后进入既有抠图流程。
- 云端作品同步：登录用户可把本地作品 upsert 到 Supabase Postgres（RLS 绑定 owner_id），画廊新增"本地作品 / 云端同步作品"双标签，离线可用，未登录完全不碰 Supabase。
- 好友与协同创作：双向确认好友；创建房间、生成分享链接、**只能 accepted 好友加入**；Fabric op 实时同步；普通成员只能撤销自己的操作，房主有额外的房间级撤销；房主可踢出成员、关闭房间；房主每 30s 自动存快照 + 关闭时强制存。
- Supabase schema 脚本 `supabase/schema.sql`：6 张表（profiles / cloud_projects / friendships / collab_rooms / collab_room_members / collab_events）+ pgcrypto 扩展 + handle_new_user 触发器 + are_friends 辅助函数 + 完整 RLS。
- 新增 dist/cloud.js、dist/friends.js、dist/collab.js、dist/gallery-cloud.js、dist/cloud.css；sw.js 升到 v16。

## 2026-11-08 · 界面更新基线

- 将首页放射星芒替换为淡色笔迹和纸签，卡片装饰调整为细线植物。
- 增加按钮反馈、工具切换、弹层与 FAQ 内容进入过渡。
- 动效兼容系统减少动态效果偏好。
- 基线已有 8 款曼陀罗与 8 款缠绕画，每款 3 个变体，以及导览重播功能。

本节表示此次整理时的功能状态，不代表所有功能都在该日首次实现。
