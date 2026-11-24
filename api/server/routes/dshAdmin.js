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

module.exports = router;
