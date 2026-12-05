// 灵感小助手：把一句中文描述变成一张可以直接放进作品的素材。
//
// 部署：
//   supabase secrets set SILICONFLOW_API_KEY=sk-xxx
//   supabase secrets set DEEPSEEK_API_KEY=sk-xxx   （可选，用来润色提示词）
//   supabase functions deploy generate-art
//
// 密钥只存在服务端，浏览器拿不到。

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SILICONFLOW_URL = 'https://api.siliconflow.cn/v1/images/generations';
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
const IMAGE_MODEL = Deno.env.get('SILICONFLOW_MODEL') || 'Tongyi-MAI/Z-Image-Turbo';
const TEXT_MODEL = Deno.env.get('DEEPSEEK_MODEL') || 'deepseek-chat';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || '';
const DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') || 5);
const GLOBAL_DAILY_LIMIT = Number(Deno.env.get('AI_GLOBAL_DAILY_LIMIT') || 10);

// 只在服务端使用：校验登录用户、统计当天生成次数。不会返回给浏览器。
const admin =
  SUPABASE_URL && SERVICE_KEY
    ? createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
    : null;

function bearerToken(req: Request) {
  return (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
}

async function resolveUser(req: Request) {
  if (!admin) return null;
  const token = bearerToken(req);
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error ? null : data.user;
}

// 按 UTC 自然日计数，和数据库 created_at 的时区保持一致。
function todayStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// 画室的素材统一走淡彩纸张风，出图后才容易融进画面。
const STYLE_SUFFIX =
  'soft watercolor illustration, gentle paper texture, muted pastel palette, children picture book style, clean edges, plain white background, no text, no watermark';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// CDN 回传的 content-type 是 application/octet-stream，这里按文件头判断真实格式，
// 否则 data URL 会带错类型，画室导出 .mellow 时校验不通过。
function imageMime(bytes: Uint8Array) {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length > 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  return 'image/png';
}

// 有 DeepSeek key 就先把中文描述改写成一句英文提示词；没有或失败就用原句。
async function refinePrompt(prompt: string) {
  const key = Deno.env.get('DEEPSEEK_API_KEY');
  if (!key) return prompt;
  try {
    const res = await fetch(DEEPSEEK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: TEXT_MODEL,
        temperature: 0.7,
        max_tokens: 200,
        messages: [
          {
            role: 'system',
            content:
              '你是儿童美术素材的绘图提示词助手。把用户的中文描述改写成一句英文提示词：保留主体、动作和氛围，补充柔和水彩、纸张质感、纯白背景。只输出提示词本身，不要解释，不超过 60 个单词。',
          },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return prompt;
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return text || prompt;
  } catch {
    return prompt;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: '只支持 POST 请求。' }, 405);

  if (!admin) {
    return json({ error: '服务端缺少 SUPABASE_SERVICE_ROLE_KEY，暂时无法校验登录。' }, 500);
  }

  const user = await resolveUser(req);
  if (!user) return json({ error: '请先登录再使用灵感小助手。' }, 401);

  const { count, error: countError } = await admin
    .from('ai_generations')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', todayStart().toISOString());
  if (countError) {
    return json({ error: '暂时无法统计今天的生成次数，请稍后再试。' }, 500);
  }
  if ((count ?? 0) >= DAILY_LIMIT) {
    return json({ error: `今天已经画了 ${DAILY_LIMIT} 张，明天再来吧。` }, 429);
  }

  // 全站总上限：防止有人批量注册账号刷额度。
  const { count: dayTotal, error: totalError } = await admin
    .from('ai_generations')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', todayStart().toISOString());
  if (totalError) {
    return json({ error: '暂时无法统计今天的生成次数，请稍后再试。' }, 500);
  }
  if ((dayTotal ?? 0) >= GLOBAL_DAILY_LIMIT) {
    return json({ error: '今天全站的生成额度用完了，明天再来吧。' }, 429);
  }

  const apiKey = Deno.env.get('SILICONFLOW_API_KEY');
  if (!apiKey) return json({ error: '服务端还没有配置 SILICONFLOW_API_KEY。' }, 500);

  let body: { prompt?: string } = {};
  try {
    body = await req.json();
  } catch {
    // 空请求体按缺少描述处理。
  }

  const raw = String(body?.prompt || '').trim();
  if (!raw) return json({ error: '请先写一句想要什么。' }, 400);
  if (raw.length > 300) return json({ error: '描述太长了，请控制在 300 字以内。' }, 400);

  const refined = await refinePrompt(raw);

  let upstream: Response;
  try {
    upstream = await fetch(SILICONFLOW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt: `${refined}. ${STYLE_SUFFIX}`,
        image_size: '1024x1024',
      }),
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    return json({ error: '连不上生图服务，请稍后再试。' }, 502);
  }

  const result = await upstream.json().catch(() => null);
  if (!upstream.ok) {
    const message = String(result?.message || result?.error?.message || '生图服务返回了错误。');
    return json({ error: message }, 502);
  }

  const url = result?.images?.[0]?.url;
  if (!url) return json({ error: '生图服务没有返回图片。' }, 502);

  // 转成 data URL 再回传：避开跨域画布被污染，也让图片能直接存进本地工程。
  const image = await fetch(url);
  if (!image.ok) return json({ error: '图片下载失败，请再试一次。' }, 502);
  const bytes = new Uint8Array(await image.arrayBuffer());
  await admin.from('ai_generations').insert({ user_id: user.id });
  return json({ image: `data:${imageMime(bytes)};base64,${toBase64(bytes)}` });
});
