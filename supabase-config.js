// Supabase 项目配置读取器（模板文件，请勿在此写入真实 URL / anon key）
//
// 取值优先级：
//   1) globalThis.MELLOW_SUPABASE = {url, key}
//      —— 由 supabase-config.local.js（本地）或 CI（线上）注入
//   2) 环境变量注入的全局量：
//      globalThis.SUPABASE_URL / globalThis.SUPABASE_ANON_KEY
//   3) 都没有 → 空字符串，视为"未配置"
//
// 未配置时页面照常可用（本地作品、手账、心情日志都能用），
// 只有登录 / 好友 / 云端同步相关入口会提示"还没有配置 Supabase"。
//
// 本地开发：dist/supabase-config.local.js（已 gitignore）
// 线上部署：.github/workflows/deploy-pages.yml 构建时用仓库 Variables / Secrets 生成同名文件

function pickString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const injected = globalThis.MELLOW_SUPABASE || {};

export const SUPABASE_URL = pickString(
  injected.url,
  injected.URL,
  globalThis.SUPABASE_URL
);

export const SUPABASE_ANON_KEY = pickString(
  injected.key,
  injected.anonKey,
  injected.anon_key,
  globalThis.SUPABASE_ANON_KEY
);
