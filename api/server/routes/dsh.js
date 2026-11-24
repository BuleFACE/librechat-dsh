/**
 * DSH 平台用户侧代理（契约 4.3 / 2.1）。
 *
 * 与 dshAdmin.js 同范式：
 * - 全部路由先过门户 JWT；平台侧令牌只在本服务端从环境变量读取，绝不下发浏览器；
 * - 用户级路由的主体身份一律取 JWT 中的门户用户身份，不接受前端传 principal / userId；
 * - 前端只调本门户 `/api/dsh/*`，不直连 platform-core；出站用 Node 全局 fetch，不新增依赖。
 *
 * 环境变量：
 *   DSH_PLATFORM_BASEURL         platform-core 地址；未配置则 fail-closed 拒绝转发
 *   DSH_FACADE_APIKEY            门面 Bearer 密钥（GET /v1/presets、/v1/plugins）
 *   DSH_PLATFORM_ADMIN_TOKEN     管理端 X-Admin-Token（POST /admin/plugins/:id/state，仅 ADMIN）
 *   DSH_PLATFORM_INTERNAL_TOKEN  内部端点 X-Internal-Token（会话/绑定类）；未配置时回退
 *                                 DSH_PLATFORM_ADMIN_TOKEN；仍为空则 fail-closed
 */
const express = require('express');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const REQUEST_TIMEOUT_MS = Number(process.env.DSH_PLATFORM_TIMEOUT_MS ?? 10000);

function platformConfig() {
  const baseUrl = (process.env.DSH_PLATFORM_BASEURL || '').trim().replace(/\/+$/, '');
  const facadeKey = (process.env.DSH_FACADE_APIKEY || '').trim();
  const adminToken = (process.env.DSH_PLATFORM_ADMIN_TOKEN || '').trim();
  const internalToken =
    (process.env.DSH_PLATFORM_INTERNAL_TOKEN || '').trim() || adminToken;
  return { baseUrl, facadeKey, adminToken, internalToken };
}

/** 门户用户主体标识：只取 JWT 落库身份，忽略前端传入。 */
function principalOf(req) {
  const user = req.user || {};
  return String(user.id ?? user._id ?? '');
}

async function forward(upstreamUrl, { method = 'GET', headers = {}, body, res, missingConfig }) {
  if (missingConfig) {
    return res.status(503).json({ error: { code: 'CONFIG_MISSING', message: missingConfig } });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const message =
      error && error.name === 'AbortError' ? '平台上游超时' : `平台上游不可达：${String(error && error.message || error)}`;
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message } });
  }
  clearTimeout(timer);

  const raw = await upstream.text();
  let payload;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = { raw };
  }
  return res.status(upstream.status).json(payload);
}

router.use(requireJwtAuth);

/* 1. 预设清单（门面 Bearer） */
router.get('/presets', (req, res) => {
  const { baseUrl, facadeKey } = platformConfig();
  forward(`${baseUrl}/v1/presets`, {
    res,
    headers: facadeKey ? { authorization: `Bearer ${facadeKey}` } : {},
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !facadeKey
        ? '门面密钥未配置（DSH_FACADE_APIKEY）'
        : undefined,
  });
});

/* 2. 插件注册表（门面 Bearer） */
router.get('/plugins', (req, res) => {
  const { baseUrl, facadeKey } = platformConfig();
  forward(`${baseUrl}/v1/plugins`, {
    res,
    headers: facadeKey ? { authorization: `Bearer ${facadeKey}` } : {},
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !facadeKey
        ? '门面密钥未配置（DSH_FACADE_APIKEY）'
        : undefined,
  });
});

/* 3. 插件全局启停（仅 ADMIN；X-Admin-Token） */
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
router.post('/plugins/:pluginId/state', requireAdminAccess, (req, res) => {
  const { baseUrl, adminToken } = platformConfig();
  const pluginId = encodeURIComponent(req.params.pluginId);
  const globallyEnabled = Boolean(req.body?.globallyEnabled);
  forward(`${baseUrl}/admin/plugins/${pluginId}/state`, {
    method: 'POST',
    res,
    headers: { 'x-admin-token': adminToken },
    body: { globallyEnabled },
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !adminToken
        ? '管理端令牌未配置（DSH_PLATFORM_ADMIN_TOKEN）'
        : undefined,
  });
});

/* 4. 我的会话（内部令牌 + JWT 主体） */
router.get('/sessions/mine', (req, res) => {
  const { baseUrl, internalToken } = platformConfig();
  forward(`${baseUrl}/v1/sessions/mine`, {
    res,
    headers: {
      'x-internal-token': internalToken,
      'x-dsh-principal': principalOf(req),
    },
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !internalToken
        ? '内部令牌未配置（DSH_PLATFORM_INTERNAL_TOKEN / DSH_PLATFORM_ADMIN_TOKEN）'
        : undefined,
  });
});

/* 5. 会话按门户会话定位（内部令牌 + JWT 主体） */
router.get('/conversations/:conversationId/session', (req, res) => {
  const { baseUrl, internalToken } = platformConfig();
  const cid = encodeURIComponent(req.params.conversationId);
  forward(`${baseUrl}/v1/conversations/${cid}/session`, {
    res,
    headers: {
      'x-internal-token': internalToken,
      'x-dsh-principal': principalOf(req),
    },
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !internalToken
        ? '内部令牌未配置（DSH_PLATFORM_INTERNAL_TOKEN / DSH_PLATFORM_ADMIN_TOKEN）'
        : undefined,
  });
});

/* 6a. 会话插件绑定快照（内部令牌 + JWT 主体）；契约平台侧 GET /v1/sessions/:sid/plugins。 */
router.get('/sessions/:sid/plugins', (req, res) => {
  const { baseUrl, internalToken } = platformConfig();
  const sid = encodeURIComponent(req.params.sid);
  forward(`${baseUrl}/v1/sessions/${sid}/plugins`, {
    res,
    headers: {
      'x-internal-token': internalToken,
      'x-dsh-principal': principalOf(req),
    },
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !internalToken
        ? '内部令牌未配置（DSH_PLATFORM_INTERNAL_TOKEN / DSH_PLATFORM_ADMIN_TOKEN）'
        : undefined,
  });
});

/* 6b. 会话插件绑定（内部令牌；主体由服务端注入，忽略前端 principal） */
router.post('/sessions/:sid/plugins', (req, res) => {
  const { baseUrl, internalToken } = platformConfig();
  const sid = encodeURIComponent(req.params.sid);
  const plugins = Array.isArray(req.body?.plugins) ? req.body.plugins : [];
  forward(`${baseUrl}/v1/sessions/${sid}/plugins`, {
    method: 'POST',
    res,
    headers: {
      'x-internal-token': internalToken,
      'x-dsh-principal': principalOf(req),
    },
    body: { principal: principalOf(req), plugins },
    missingConfig: !baseUrl
      ? '平台地址未配置（DSH_PLATFORM_BASEURL）'
      : !internalToken
        ? '内部令牌未配置（DSH_PLATFORM_INTERNAL_TOKEN / DSH_PLATFORM_ADMIN_TOKEN）'
        : undefined,
  });
});

module.exports = router;
