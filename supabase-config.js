// Supabase 项目配置读取器（本文件不含任何密钥，可安全提交）
//
// 取值来源（按优先级）：
//   1) globalThis.MELLOW_SUPABASE —— 由 supabase-config.local.js 提供
//   2) 全局词法绑定 SUPABASE_URL / SUPABASE_ANON_KEY
//      —— 兼容 supabase-config.local.js 里直接 `const SUPABASE_URL = '...'` 的写法
//   3) 空字符串 —— 未配置，页面会提示"还没有配置 Supabase"
//
// 本地开发：dist/supabase-config.local.js（已 gitignore）
// 线上部署：.github/workflows/deploy-pages.yml 在构建时用仓库 Variables / Secrets 生成同名文件

const injected = globalThis.MELLOW_SUPABASE || {};

// 通过 Function 在全局作用域读取，避免与下方 export 的同名绑定冲突（TDZ）
function readGlobalBinding(name) {
  try {
    const value = Function(`return (typeof ${name} !== 'undefined') ? ${name} : '';`)();
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

export const SUPABASE_URL = injected.url || readGlobalBinding('SUPABASE_URL');
export const SUPABASE_ANON_KEY = injected.key || readGlobalBinding('SUPABASE_ANON_KEY');
