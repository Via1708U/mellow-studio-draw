# 开发说明

## 工程方式

本项目为无构建步骤的静态应用，`dist/` 同时保存可编辑源文件和发布资源。没有 package.json，也不需要 npm install。使用 README 中的 Python 服务启动；修改后刷新浏览器。

## 模块职责

| 模块 | 修改范围 |
| --- | --- |
| index.html | 页面、工具栏、弹层骨架及资源版本引用 |
| styles.css / studio-design.css | 基础布局、品牌样式、响应式、交互过渡 |
| app.js | 编辑状态、Fabric 对象、工具事件、导入导出、声音和作品库 |
| experience.js | 首页示意动画、移动导航、信息弹层和工具切换反馈 |
| paper-designs.js / patterns.js | 画纸、SVG 变体和练习 |
| storage.js | 数据库 mellow-studio，projects 对象仓库 |
| cutout.js / cutout-worker.js | 图片处理、Worker 推理与结果修整 |
| gesture-studio.js / gesture-studio.css | 本地手势识别、摄像头覆层与手势工具面板 |
| auth.js / login.js / auth.css | Supabase 会话、路由守卫、登录注册表单与账号入口样式 |
| supabase-config.js | Supabase Project URL 与 anon key，部署前填写 |
| assets/supabase.min.js | supabase-js 2.119.2 UMD 包，随页面本地加载 |
| tour.js / tour.css | 五步导览、重播与显示偏好 |
| sw.js | CORE 列表、缓存版本与网络优先读取 |

新增画纸时保持记录结构 `f`（分类）、`n`（名称）、`t`（标签）、`d`（提示）、`v`（SVG 变体数组）。请检查旧工程能否继续恢复；不要直接重排已有条目而忽略工程中保存的索引。

## 账号与路由守卫

- 需要登录的页面为 `gallery`（我的作品）与 `studio`（创作画布）；`home`、`practice`、`login`、`register` 公开。新增受保护页面时，同时修改 `auth.js` 的 `PROTECTED` 与 `app.js` 的 `navigate` / `hashchange` 路由名单。
- 未登录进入受保护页面会写入目标页并跳转 `#login`；登录成功后回到记录的页面，默认进入“我的作品”。创建、打开工程、导入工程等入口在点击时也会检查登录状态。
- 账号完全由 Supabase Auth 提供，前端不保存密码、不调用自建接口。`auth.js` 通过 `globalThis.supabase.createClient()` 创建客户端，配置读取自 `supabase-config.js`；页面引入的是本地 `assets/supabase.min.js`，不依赖 CDN。
- 会话由 SDK 持久化在浏览器，`restore()` 调用 `getSession()`；`onAuthStateChange` 处理登录、退出与令牌刷新，只有用户身份发生变化时才通知界面。邮箱确认链接使用 PKCE 流程，`emailRedirectTo` 指向当前页面地址。
- 注册时把称呼写入 `user_metadata.display_name`；没有称呼时用邮箱前缀显示。登录状态只影响页面访问，作品仍保存在 IndexedDB，不随账号同步。
- 修改 `supabase-config.js` 或升级 SDK 后，需同步更新 `sw.js` 的 `CACHE` 版本与 `index.html` 中的版本号，避免 Service Worker 继续返回旧文件。
- Supabase 后台还需配置 Site URL 与 Redirect URLs（本地与生产都要加），否则确认邮件会跳回错误地址。具体步骤见[部署说明](DEPLOYMENT.md)。

## 视觉约定

采用淡粉、浅杏、奶油色与纸白，保留文字对比度。使用纸片、笔迹、细线植物等与创作有关的元素，减少无语义星芒、Emoji 和无目的循环动画。保留现有抽象猫与画笔渐变 Logo、霞鹜文楷及其许可证。

交互过渡宜短而轻；工具切换动画只响应工具变化，不应在每次笔宽输入时重播。必须兼容减少动态效果偏好、触摸和键盘焦点。颜色选择器用于作品创作的色值，不必与界面淡彩色值相同。

## 缓存更新

编辑静态资源时，同步检查 index.html 的查询版本和 sw.js 的 CORE 引用；发布新缓存时递增 CACHE。无需修改数据库版本来刷新界面。不要通过删除 IndexedDB 解决样式缓存问题。

## 验证清单

- 首页布局、拖动与重置、导航和移动菜单。
- 导览退出、下一步、完成偏好及设置中重播。
- 16 款画纸及各自 3 个变体，开始创作和起稿显示。
- 照片导入、抠图及修整、文字修改、图层前后关系。
- 画笔、对称、撤销重做、工具切换不丢内容。
- 手势入口的启动/停止、摄像头拒绝降级、捏合绘画、拼贴拖动、撤销、整笔橡皮与拍照后抠图。
- 保存后重新打开；PNG/JPG 导出；工程导出后重新导入。
- 未登录访问“我的作品”与创作入口会进入登录页；注册、登录、刷新后保持登录、退出登录与服务停止时的提示。
- 约 390px 手机、768px 平板和桌面宽度；减少动态效果；键盘操作。
- 控制台错误、模型/字体加载及断网后的降级表现。

按修改范围选择检查，不必每次执行全部。当前没有自动化端到端测试套件。若已安装 Node.js，可执行 `node --input-type=module --check < dist/experience.js` 进行语法检查；它不替代浏览器验证。

## 手势资源

手势画室采用本地 MediaPipe Hand Landmarker 资源。发布前运行 `bash scripts/fetch-gesture-assets.sh`，将下载后的文件保留在 `dist/assets/gesture/`；该目录中的说明文件与 `THIRD_PARTY.md` 记录了来源和许可。不要把摄像头帧、截图或用户作品上传到该资源目录。功能必须在 HTTPS 或 localhost 环境验证，并应在页面隐藏、离开画室或用户关闭时停止视频轨道。

## 未来 AI 接入

当前不需要密钥。以后接入时，密钥应放在受控服务端或部署平台的密钥管理中，不能写进 dist、浏览器存储或 Git。实施前先明确照片和提示词的传输范围、成本限制及用户授权方式。
