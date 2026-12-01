/**
 * DSH 平台管理端代理（方案 A：门户内二开）。
 *
 * - 每个路由先过门户 JWT + ACCESS_ADMIN 能力守卫（服务端强制；前端隐藏入口不算数）；
 * - 上游 platform-core 的 baseUrl 与 admin token 只在本服务端从环境变量读取，不下发浏览器；
 * - 前端只调本门户 `/api/dsh-admin/*`，不直连 platform-core / 调度器 / 四库 / Mongo；
 * - 不新增 npm 依赖；出站请求用 Node 全局 fetch。
 *
 * 环境变量：
 *   DSH_PLATFORM_BASEURL      platform-core 地址；未配置时代理拒绝转发（fail-closed）
 *   DSH_PLATFORM_ADMIN_TOKEN  与 platform-core audit.adminToken 同值；未配置时代理拒绝转发（fail-closed）
 */
const express = require('express');
const querystring = require('node:querystring');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const REQUEST_TIMEOUT_MS = Number(process.env.DSH_PLATFORM_TIMEOUT_MS ?? 10000);

function platformConfig() {
  const baseUrl = (process.env.DSH_PLATFORM_BASEURL || '').trim().replace(/\/+$/, '');
  const adminToken = (process.env.DSH_PLATFORM_ADMIN_TOKEN || '').trim();
  return { baseUrl, adminToken };
}

/**
 * 透传到 platform-core `/admin/*`。
 * 只回传上游 JSON 与状态码；不把上游响应头中的凭据写回浏览器。
 */
async function proxyUpstream(req, res, upstreamPath, options = {}) {
  const { baseUrl, adminToken } = platformConfig();
  if (!baseUrl || !adminToken) {
    return res.status(503).json({ error: { code: 'CONFIG_MISSING', message: '平台管理端地址或令牌未配置（DSH_PLATFORM_BASEURL / DSH_PLATFORM_ADMIN_TOKEN）' } });
  }

  const query = querystring.stringify(req.query || {});
  const upstreamUrl = `${baseUrl}${upstreamPath}${query ? `?${query}` : ''}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: options.method || req.method,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-admin-token': adminToken,
      },
      ...(options.method === 'POST' || req.method === 'POST'
        ? { body: JSON.stringify(req.body ?? {}) }
        : {}),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const message = error && error.name === 'AbortError' ? '平台上游超时' : `平台上游不可达：${String(error && error.message || error)}`;
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message } });
  }
  clearTimeout(timer);

  let payload;
  const raw = await upstream.text();
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = { raw };
  }
  return res.status(upstream.status).json(payload);
}

const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);

/* 24 批 3-2：浏览器直开产品级处理——未持凭据的 HTML 导航请求重定向到登录页（带 redirect 回跳），
 * 不再裸回 401 JSON；API/SSE 等非 HTML 请求仍走 requireJwtAuth 原样 401（接口契约不变）。 */
router.use((req, res, next) => {
  const hasAuth =
    Boolean(req.headers.authorization && /^Bearer .+/.test(String(req.headers.authorization))) ||
    Boolean(req.cookies && req.cookies.token);
  if (!hasAuth && req.method === 'GET' && req.accepts('html') === 'html') {
    return res.redirect(`/login?redirect=${encodeURIComponent(req.originalUrl)}`);
  }
  return next();
});

router.use(requireJwtAuth, requireAdminAccess);

/* 页面一：会话与暖池实时 */
router.get('/runtime/status', (req, res) => proxyUpstream(req, res, '/admin/runtime/status'));
router.post('/runtime/sessions/:sessionId/release', (req, res) =>
  proxyUpstream(req, res, `/admin/runtime/sessions/${encodeURIComponent(req.params.sessionId)}/release`, { method: 'POST' }),
);

/* 页面二：审计检索（复用 platform-core 既有审计管理端） */
router.get('/audit/events', (req, res) => proxyUpstream(req, res, '/admin/audit/events'));

/* 页面三：四库作用域与归属 */
router.get('/fourlib/overview', (req, res) => proxyUpstream(req, res, '/admin/fourlib/overview'));

/* 页面四：插件/MCP 绑定与 Token 生命周期 */
router.get('/mcp/binds', (req, res) => proxyUpstream(req, res, '/admin/mcp/binds'));
router.get('/mcp/tokens/main', (req, res) => proxyUpstream(req, res, '/admin/mcp/tokens/main'));
router.get('/mcp/tokens/derived', (req, res) => proxyUpstream(req, res, '/admin/mcp/tokens/derived'));
router.post('/mcp/tokens/main/:tokenId/revoke', (req, res) =>
  proxyUpstream(req, res, `/admin/mcp/tokens/main/${encodeURIComponent(req.params.tokenId)}/revoke`, { method: 'POST' }),
);
router.post('/mcp/tokens/derived/:tokenId/revoke', (req, res) =>
  proxyUpstream(req, res, `/admin/mcp/tokens/derived/${encodeURIComponent(req.params.tokenId)}/revoke`, { method: 'POST' }),
);

/* ===== B-lite（序8 授权二开）：C7 AG-UI 事件在门户同源展示 =====
 * 设计约束：
 * - 仍受上方 router.use(requireJwtAuth, requireAdminAccess) 的 ADMIN 守卫（服务端强制）；
 * - C7 内部令牌 x-internal-token 只在本服务端注入，绝不下发浏览器（与 admin token 两套凭据分离）；
 * - 浏览器仅用同源 JWT cookie 经 EventSource 连本门户代理，不直连 platform-core；
 * - 不新增 npm 依赖：出站用 Node 全局 fetch + Web ReadableStream 管道，不缓冲。
 * 环境变量：DSH_C7_INTERNAL_TOKEN（与 platform-core c7.internalToken 同值；未配置则 fail-closed 503）。
 */
function c7Config() {
  const baseUrl = (process.env.DSH_PLATFORM_BASEURL || '').trim().replace(/\/+$/, '');
  const c7Token = (process.env.DSH_C7_INTERNAL_TOKEN || '').trim();
  return { baseUrl, c7Token };
}

/* B-lite①：SSE 流式代理 → platform-core C7 /v1/sessions/:id/agui/stream */
async function proxyAguiStream(req, res) {
  const { baseUrl, c7Token } = c7Config();
  if (!baseUrl || !c7Token) {
    return res.status(503).json({ error: { code: 'CONFIG_MISSING', message: 'C7 地址或内部令牌未配置（DSH_PLATFORM_BASEURL / DSH_C7_INTERNAL_TOKEN）' } });
  }
  const sid = encodeURIComponent(req.params.sessionId);
  const upstreamUrl = `${baseUrl}/v1/sessions/${sid}/agui/stream`;
  let upstream;
  try {
    upstream = await fetch(upstreamUrl, { method: 'GET', headers: { accept: 'text/event-stream', 'x-internal-token': c7Token } });
  } catch (error) {
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message: `C7 上游不可达：${String((error && error.message) || error)}` } });
  }
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    return res.status(upstream.status || 502).json({ error: { code: 'UPSTREAM_STATUS', message: 'C7 上游返回非 2xx 或无响应体', detail: detail.slice(0, 300) } });
  }
  res.status(200);
  res.setHeader('content-type', 'text/event-stream; charset=utf-8');
  res.setHeader('cache-control', 'no-cache, no-transform');
  res.setHeader('connection', 'keep-alive');
  res.setHeader('x-accel-buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let closed = false;
  req.on('close', () => { closed = true; reader.cancel().catch(() => {}); });
  (async () => {
    try {
      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(decoder.decode(value, { stream: true }));
      }
    } catch {
      /* 客户端断开或上游中断：忽略 */
    } finally {
      if (!closed) res.end();
    }
  })();
}

/* B-lite②：门户同源轻量 HTML 事件查看页（ADMIN 守卫；事件用 textContent 渲染，防 XSS） */
function renderEventViewer(sessionId) {
  const sid = String(sessionId || '').replace(/[<>&"'`/\\]/g, '').slice(0, 128);
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSH Agent · 事件查看 ${sid}</title>
<style>body{font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;margin:16px;background:#0b0f14;color:#d6e2f0}
h1{font-size:16px;margin:0 0 8px}#st{color:#e3b341}.ev{border-bottom:1px solid #21303f;padding:4px 0;white-space:pre-wrap;word-break:break-all}
.t{color:#58a6ff}.meta{color:#8b98a5;margin-bottom:12px}</style></head>
<body><h1>DSH Agent · 会话事件查看（B-lite）</h1>
<div class="meta">sessionId: <b>${sid}</b> · 状态 <span id="st">连接中…</span></div>
<div id="log"></div>
<script>
(function(){
  var sid = "${sid}";
  var log = document.getElementById('log');
  var st = document.getElementById('st');
  var es = new EventSource('/api/dsh-admin/sessions/' + encodeURIComponent(sid) + '/agui/stream');
  es.onopen = function(){ st.textContent = '已连接（SSE 实时）'; st.style.color = '#7ee787'; };
  es.onerror = function(){ st.textContent = '连接错误 / 已关闭'; st.style.color = '#ff7b72'; };
  es.onmessage = function(e){
    var row = document.createElement('div'); row.className = 'ev';
    var txt = e.data;
    try { var o = JSON.parse(e.data); txt = (o.type || '?') + '  ' + JSON.stringify(o); } catch (_){}
    var ts = document.createElement('span'); ts.className = 't';
    ts.textContent = new Date().toISOString().slice(11, 23) + ' ';
    row.appendChild(ts);
    row.appendChild(document.createTextNode(txt));
    log.insertBefore(row, log.firstChild);
  };
})();
</script></body></html>`;
}

router.get('/sessions/:sessionId/agui/stream', proxyAguiStream);
router.get('/sessions/:sessionId/agui/view', (req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.status(200).send(renderEventViewer(req.params.sessionId));
});

module.exports = router;
