# 私有备份、上传与部署

## 这份仓库的用途

默认用途是私有 GitHub 备份与受邀协作。`.github/workflows/deploy-pages.yml` 会在推送到 `main` 时自动发布到 GitHub Pages；如果不希望公开，把 Pages 关掉或在仓库 Settings → Pages 里停用即可。上传包排除了原站点 `.git` 历史与 `.openai` 托管身份配置；现有线上画室继续使用原来的部署。

## 首次上传

1. 解压上传包，确认目录内直接包含 README.md、dist、docs 和隐藏目录 .github。
2. 在 GitHub 新建仓库，建议名称 `mellow-studio`，可见性选择 **Private**。
3. 不勾选自动生成 README、.gitignore 或许可证，避免首次推送发生无关合并。
4. 在解压目录打开终端，按以下顺序执行。将占位地址替换为自己新建仓库页面提供的地址。

```sh
git init -b main
git add .
git status --short
git commit -m "docs: initialize private Mellow Studio backup"
git remote add origin https://github.com/YOUR_USERNAME/mellow-studio.git
git push -u origin main
```

凭据通过 Git 的正常登录方式提供，不要把 token 写入 URL、脚本或文档。这组命令仅适用于新的解压目录；不要在现有 Sites 工作目录重新初始化仓库或覆盖 origin。

也可以通过 GitHub Desktop 添加解压目录、完成初次提交并发布为私有仓库。上传的是解压后的内容，不是把整个 ZIP 当作单一文件提交。

## 后续备份与协作

修改后先查看 `git diff` 和 `git status`，只提交项目源码、必要资源和说明。提交中不要包含用户照片、工程文件或密钥。协作人员通过仓库访问设置单独邀请；功能变更建议用分支和 PR，合并前完成相关验证。

仓库源码和用户作品是两种备份：源码使用 Git，作品另存 `.mellow`。更换托管地址后，原地址的浏览器作品不会自动迁移。

## Supabase 账号配置

登录使用 Supabase Auth，页面本身仍是纯静态，不需要任何后端。

1. 在 <https://supabase.com> 创建项目（免费计划即可）。
2. 进入 Project Settings → API，复制 **Project URL** 与 **anon public** key（新版控制台叫 publishable key）。
3. 密钥**不写进源码**，而是放在被 `.gitignore` 忽略的注入文件里。本地开发时在 `dist/` 下新建 `supabase-config.local.js`：

```js
globalThis.MELLOW_SUPABASE = {
  url: 'https://你的项目编号.supabase.co',
  key: '你的 anon public / publishable key'
};
```

`dist/supabase-config.js` 只是一个读取器，源码里不含任何密钥，可以安全提交：

```js
const injected = globalThis.MELLOW_SUPABASE || {};
export const SUPABASE_URL = injected.url || '';
export const SUPABASE_ANON_KEY = injected.key || '';
```

线上部署时，GitHub Actions 会用仓库的 Variables / Secrets 生成同一个 `supabase-config.local.js`（见下文“GitHub Pages 部署”），因此线上与本地用的是同一套读取逻辑。

4. 进入 Authentication → Providers → Email，确认邮箱密码登录已启用。
5. 设置 **Confirm email**（确认邮件）开关：

   - 关闭：注册后立即登录，适合本地调试；
   - 开启（新项目默认）：注册后需到邮箱点击确认链接，再回来登录。

6. 进入 Authentication → URL Configuration：

   - **Site URL** 填生产地址，例如 `https://<用户名>.github.io/<仓库名>/`；
   - **Redirect URLs** 同时加入生产地址与本机地址，例如 `http://localhost:4173/**`、`http://127.0.0.1:4173/**`（端口按实际使用填写）。

7. 若开启确认邮件，Supabase 内置邮件服务有发送频率限制；正式使用建议在 Authentication → Emails 配置自有 SMTP。

说明：

- `anon key` 是公开密钥，可以放在前端；不要使用 `service_role` key，它不能出现在浏览器里。本项目只使用 Auth，不读写数据库表。
- 页面使用 PKCE 流程：确认邮件最好在注册时的同一浏览器打开；在其他设备确认也能完成验证，只是需要回到页面重新登录。
- 会话时长、刷新令牌有效期在 Authentication → Sessions 中调整，SDK 会自动刷新令牌。
- 忘记密码目前没有自助入口；管理员可以在 Authentication → Users 中重置密码或删除账号。

## 本地预览与静态托管

按 README 用 Python 或任意静态服务器打开 `dist/`。托管服务应正确提供 JS、WASM、ONNX、字体和图片等文件。应用使用 hash 路由，不需要 SPA rewrite。

GitHub Pages 部署：

1. 仓库 Settings → Secrets and variables → Actions：
   - **Variables** 新建 `SUPABASE_URL`（例如 `https://xxxx.supabase.co`）；
   - **Secrets** 新建 `SUPABASE_ANON_KEY`（publishable / anon key）。
2. 仓库 Settings → Pages → **Source** 选 **GitHub Actions**。
3. 推送到 `main`（或在 Actions 页手动 Run workflow），`.github/workflows/deploy-pages.yml` 会：
   - 检查 `dist/supabase-config.js` 里没有硬编码密钥，有就直接失败；
   - 用 Variables / Secrets 生成 `dist/supabase-config.local.js`，缺值则失败并提示；
   - 上传 `dist/` 并用官方 Pages 动作发布。
4. 部署完成后得到 `https://<用户名>.github.io/<仓库名>/`，把它填进 Supabase 的 Site URL 与 Redirect URLs。
5. 确认 `assets/supabase.min.js`、`supabase-config.js` 可访问；`dist/supabase-config.local.js` 由 CI 生成，不需要提交。
6. Pages 默认 HTTPS，Supabase 登录和手势画室的摄像头权限都能正常使用；更换自定义域名后要同步更新 Supabase 的 URL 配置。

从 `git` 命令行的等价“构建命令”其实是空的——本项目没有编译步骤，工作流做的就是注入配置 + 上传 `dist/`：

```sh
# 本地自检（可选，与 CI 的注入逻辑等价）
printf "globalThis.MELLOW_SUPABASE = { url: '%s', key: '%s' };\n" "$SUPABASE_URL" "$SUPABASE_ANON_KEY" > dist/supabase-config.local.js
```

如果私有仓库要开 Pages，需要 GitHub Pro/Team 等付费计划；公开仓库免费。

> ⚠️ anon / publishable key 是**前端公开密钥**，它出现在浏览器里是正常的，真正的访问控制由 RLS 策略负责。
> 之所以仍要“不硬编码进源码”，是为了避免密钥进入 Git 历史后难以轮换、以及被误当成机密管理。
> **绝对不要**把 `service_role` key 放进前端代码。
> 如果此前 `dist/supabase-config.js` 曾把真实 key 提交过，即使现在删掉，历史里仍然存在，建议在 Supabase 控制台轮换一次 key。

## 发布前与回滚

1. 本地验证修改功能、导入导出和移动布局。
2. 检查资源版本与 Service Worker 缓存版本一致。
3. 保留第三方许可证、字体许可证和素材来源说明。
4. 记录发布提交；部署完成检查页面与资源请求。
5. 回滚时部署已确认可用的提交，避免随意重写共享 Git 历史；浏览器缓存仍需考虑版本更新。

官方参考：[导入现有代码](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github) · [GitHub Pages 自定义工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。
