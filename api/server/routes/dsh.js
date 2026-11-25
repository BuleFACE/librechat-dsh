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
 *
 * 运行形态三态（local / cloud / chat）环境变量：
 *   DSH_LOCAL_BASEURL / DSH_LOCAL_APIKEY     本地 platform-core facade（OpenAI 兼容，含 /v1）
 *   DSH_CLOUD_BASEURL / DSH_CLOUD_APIKEY     云主机 platform-core facade
 *   DIRECT_BASEURL / DIRECT_APIKEY           直连大模型（对话态，绕过 DSH）；
 *                                             DIRECT_APIKEY 未配置时回退 DOUBAO_API_KEY
 *   DSH_PLATFORM_AUDIT_TOKEN                 切换审计上报 X-Audit-Token；未配置回退内部令牌
 */
const express = require('express');
const mongoose = require('mongoose');
const { Readable } = require('node:stream');
const { ZipStoreWriter } = require('~/server/workspace/zip-store');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const REQUEST_TIMEOUT_MS = Number(process.env.DSH_PLATFORM_TIMEOUT_MS ?? 10000);

/** 运行形态合法取值；与客户端 data-provider/dsh.ts 的 RUNTIME_MODES 对齐。 */
const RUNTIME_MODES = ['local', 'cloud', 'chat'];

/** 会话 id / 产物摘要合法字符集（与平台 archive.types.ts 口径一致）。 */
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const CHECKSUM_RE = /^[a-f0-9]{64}$/u;

/** 运行形态持久化集合：按 userId 存一条小文档（原生 Mongo 集合，不新增 schema/model，
 *  避免改动只读 dist 下的 packages 模型定义；选型理由见 _probe 文档）。 */
function modeCollection() {
  return mongoose.connection.db.collection('dsh_runtime_mode');
}

/** 外观主题合法取值；与 packages/client ThemeProvider 的 themeModes 对齐。 */
const THEME_MODES = [
  'light',
  'dark',
  'system',
  'high-contrast-light',
  'high-contrast-dark',
];

/** 用户级外观偏好持久化集合：按 userId 存一条小文档（原生 Mongo 集合，不新增 schema/model）。 */
function preferencesCollection() {
  return mongoose.connection.db.collection('dsh_user_preferences');
}

function platformConfig() {
  const baseUrl = (process.env.DSH_PLATFORM_BASEURL || '').trim().replace(/\/+$/, '');
  const facadeKey = (process.env.DSH_FACADE_APIKEY || '').trim();
  const adminToken = (process.env.DSH_PLATFORM_ADMIN_TOKEN || '').trim();
  const internalToken =
    (process.env.DSH_PLATFORM_INTERNAL_TOKEN || '').trim() || adminToken;
  const auditToken =
    (process.env.DSH_PLATFORM_AUDIT_TOKEN || '').trim() || internalToken;
  return { baseUrl, facadeKey, adminToken, internalToken, auditToken };
}

/** 三态各自的上游配置；地址/密钥只在服务端读取，绝不下发浏览器。 */
function runtimeTargets() {
  const directApiKey =
    (process.env.DIRECT_APIKEY || '').trim() || (process.env.DOUBAO_API_KEY || '').trim();
  return {
    local: {
      baseUrl: (process.env.DSH_LOCAL_BASEURL || '').trim(),
      apiKey: (process.env.DSH_LOCAL_APIKEY || '').trim(),
    },
    cloud: {
      baseUrl: (process.env.DSH_CLOUD_BASEURL || '').trim(),
      apiKey: (process.env.DSH_CLOUD_APIKEY || '').trim(),
    },
    direct: {
      baseUrl: (process.env.DIRECT_BASEURL || '').trim(),
      apiKey: directApiKey,
    },
  };
}

/** 门户用户主体标识：只取 JWT 落库身份，忽略前端传入。 */
function principalOf(req) {
  const user = req.user || {};
  return String(user.id ?? user._id ?? '');
}

/** 审计 actor：优先邮箱，回退门户用户 id（均来自 JWT，不接受前端传入）。 */
function auditActorOf(req) {
  const user = req.user || {};
  return String(user.email ?? user.username ?? user.id ?? user._id ?? '');
}

/** 判断地址是否仍是未解析的 ${VAR} 字面量（env 未注入时 extractEnvVariable 的兜底值）。 */
function isUnresolved(value) {
  return !value || value.includes('${');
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

/* ---------- 运行形态：探活 / 持久化 / 审计 ---------- */

/** 把 OpenAI 兼容 baseURL（可能含 /v1）还原为根地址，用于探测 /healthz。 */
function rootOf(baseUrl) {
  return baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
}

async function probeWithTimeout(url, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    clearTimeout(timer);
    return { status: res.status, latencyMs: Date.now() - started };
  } catch (error) {
    clearTimeout(timer);
    const aborted = error && error.name === 'AbortError';
    throw new Error(aborted ? 'timeout' : String(error && error.message || 'network'));
  }
}

/**
 * 探活 DSH facade：GET <root>/healthz。
 * 返回 up/down + 耗时 + 原因（未配置 / 状态码 / 超时 / 不可达）。
 */
async function probeFacade(target) {
  if (isUnresolved(target.baseUrl)) {
    return { up: false, configured: false, latencyMs: null, reason: '未配置地址' };
  }
  const root = rootOf(target.baseUrl);
  const headers = target.apiKey ? { authorization: `Bearer ${target.apiKey}` } : {};
  try {
    const { status, latencyMs } = await probeWithTimeout(`${root}/healthz`, headers, REQUEST_TIMEOUT_MS);
    if (status >= 200 && status < 300) {
      return { up: true, configured: true, latencyMs, reason: '' };
    }
    return { up: false, configured: true, latencyMs, reason: `HTTP ${status}` };
  } catch (error) {
    const reason = error.message === 'timeout' ? '上游超时' : '上游不可达';
    return { up: false, configured: true, latencyMs: null, reason };
  }
}

/**
 * 探活直连上游：GET <baseURL>/models（OpenAI 兼容模型清单）。
 * 401/403 归类为「上游 key 无效」；其余非 2xx 给状态码；连接失败归类不可达。
 */
async function probeDirect(target) {
  if (isUnresolved(target.baseUrl)) {
    return { up: false, configured: false, latencyMs: null, reason: '未配置地址' };
  }
  if (!target.apiKey) {
    return { up: false, configured: true, latencyMs: null, reason: '上游 key 未配置' };
  }
  try {
    const { status, latencyMs } = await probeWithTimeout(
      `${target.baseUrl.replace(/\/+$/, '')}/models`,
      { authorization: `Bearer ${target.apiKey}` },
      REQUEST_TIMEOUT_MS,
    );
    if (status >= 200 && status < 300) {
      return { up: true, configured: true, latencyMs, reason: '' };
    }
    if (status === 401 || status === 403) {
      return { up: false, configured: true, latencyMs, reason: '上游 key 无效' };
    }
    return { up: false, configured: true, latencyMs, reason: `HTTP ${status}` };
  } catch (error) {
    const reason = error.message === 'timeout' ? '上游超时' : '上游不可达';
    return { up: false, configured: true, latencyMs: null, reason };
  }
}

/**
 * 切换审计归并上报：POST <platform>/internal/audit/events（X-Audit-Token）。
 * 审计写失败不阻断切换，仅落服务端日志。事件 action=runtime.mode.switch，
 * scope=user，payload 带 from/to。
 */
async function reportModeSwitchAudit(req, fromMode, toMode) {
  const { baseUrl, auditToken } = platformConfig();
  if (!baseUrl) {
    console.error('[dsh audit] 平台地址未配置，跳过 runtime.mode.switch 审计上报');
    return;
  }
  const event = {
    actor: auditActorOf(req),
    scope: 'user',
    action: 'runtime.mode.switch',
    resourceType: 'runtime-mode',
    status: 'success',
    payload: { from: fromMode, to: toMode },
  };
  try {
    await fetch(`${baseUrl}/internal/audit/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(auditToken ? { 'x-audit-token': auditToken } : {}),
      },
      body: JSON.stringify({ events: [event] }),
    });
  } catch (error) {
    console.error(
      `[dsh audit] runtime.mode.switch 上报失败（不阻断切换）：${String(error && error.message || error)}`,
    );
  }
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

/* 7. 读取当前用户运行形态（服务端 Mongo 持久化；缺省 local） */
router.get('/runtime/mode', async (req, res) => {
  const userId = principalOf(req);
  try {
    const doc = await modeCollection().findOne({ _id: userId });
    const mode = doc && RUNTIME_MODES.includes(doc.mode) ? doc.mode : 'local';
    return res.json({ mode, updatedAt: doc?.updatedAt ?? null });
  } catch (error) {
    console.error('[dsh runtime] 读取运行形态失败：', String(error && error.message || error));
    return res.status(500).json({ error: { code: 'DB_ERROR', message: '读取运行形态失败' } });
  }
});

/* 8. 写入当前用户运行形态（仅作用于新会话；历史会话 endpoint 落库不改写） */
router.put('/runtime/mode', async (req, res) => {
  const userId = principalOf(req);
  const nextMode = req.body?.mode;
  if (!RUNTIME_MODES.includes(nextMode)) {
    return res.status(400).json({
      error: { code: 'INVALID_MODE', message: `运行形态必须为 ${RUNTIME_MODES.join(' / ')}` },
    });
  }

  let prevMode = 'local';
  try {
    const collection = modeCollection();
    const prev = await collection.findOne({ _id: userId });
    prevMode = prev && RUNTIME_MODES.includes(prev.mode) ? prev.mode : 'local';
    const now = new Date().toISOString();
    await collection.updateOne(
      { _id: userId },
      { $set: { mode: nextMode, updatedAt: now } },
      { upsert: true },
    );

    if (prevMode !== nextMode) {
      // 审计归并上报：失败不阻断切换，report 内部已落日志。
      await reportModeSwitchAudit(req, prevMode, nextMode);
    }
    return res.json({ mode: nextMode, previous: prevMode, changed: prevMode !== nextMode, updatedAt: now });
  } catch (error) {
    console.error('[dsh runtime] 写入运行形态失败：', String(error && error.message || error));
    return res.status(500).json({ error: { code: 'DB_ERROR', message: '写入运行形态失败' } });
  }
});

/* 8.1 读取当前用户外观偏好（主题模式；服务端 Mongo 持久化，缺省 null 由前端回落 system） */
router.get('/preferences', async (req, res) => {
  const userId = principalOf(req);
  try {
    const doc = await preferencesCollection().findOne({ _id: userId });
    const themeMode = doc && THEME_MODES.includes(doc.themeMode) ? doc.themeMode : null;
    return res.json({ themeMode, updatedAt: doc?.updatedAt ?? null });
  } catch (error) {
    console.error('[dsh preferences] 读取外观偏好失败：', String(error && error.message || error));
    return res.status(500).json({ error: { code: 'DB_ERROR', message: '读取外观偏好失败' } });
  }
});

/* 8.2 写入当前用户外观偏好（仅主题模式；作用域当前 JWT 用户，前端不传主体） */
router.put('/preferences', async (req, res) => {
  const userId = principalOf(req);
  const themeMode = req.body?.themeMode;
  if (!THEME_MODES.includes(themeMode)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_THEME_MODE',
        message: `主题模式必须为 ${THEME_MODES.join(' / ')}`,
      },
    });
  }

  try {
    const now = new Date().toISOString();
    await preferencesCollection().updateOne(
      { _id: userId },
      { $set: { themeMode, updatedAt: now } },
      { upsert: true },
    );
    return res.json({ themeMode, updatedAt: now });
  } catch (error) {
    console.error('[dsh preferences] 写入外观偏好失败：', String(error && error.message || error));
    return res.status(500).json({ error: { code: 'DB_ERROR', message: '写入外观偏好失败' } });
  }
});

/* 9. 三态可达性探活：local/cloud 探 facade /healthz；direct 探上游 /models */
router.get('/runtime/status', async (req, res) => {
  const targets = runtimeTargets();
  const [local, cloud, direct] = await Promise.all([
    probeFacade(targets.local),
    probeFacade(targets.cloud),
    probeDirect(targets.direct),
  ]);
  return res.json({ local, cloud, direct });
});

/* 10. 工作区产物下载（会话归属强校验；internal token 只在服务端，绝不下发浏览器） */

/** 上游 GET JSON（不直接写 res），供归属回查与清单解析复用。 */
async function upstreamGetJson(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const upstream = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    const text = await upstream.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { raw: text };
    }
    return { status: upstream.status, payload };
  } catch (error) {
    // 网络不可达 / 超时：按既有中文错误口径返回 503，避免冒泡成全局 500 英文通用错误。
    const message =
      error && error.name === 'AbortError'
        ? '归档暂不可用：平台上游响应超时'
        : `归档暂不可用：平台上游网络不可达（${String(error && error.message || error)}）`;
    return { status: 503, payload: { error: { code: 'ARCHIVE_UNAVAILABLE', message } } };
  } finally {
    clearTimeout(timer);
  }
}

/** 上游错误体里的中文 message 透传；缺省回退调用方给的默认文案。 */
function upstreamErrorMessage(status, payload, fallback) {
  const detail =
    payload && payload.error && typeof payload.error.message === 'string'
      ? payload.error.message
      : '';
  return detail || fallback;
}

/** 上游错误 → 门户中文错误映射。 */
function upstreamWorkspaceError(status) {
  if (status === 401 || status === 403) {
    return { status: 403, code: 'FORBIDDEN', message: '无权访问该会话产物' };
  }
  if (status === 404) {
    return { status: 404, code: 'NOT_FOUND', message: '产物不存在或已被清理' };
  }
  if (status === 503) {
    return { status: 503, code: 'ARCHIVE_UNAVAILABLE', message: '归档未开启或暂不可用' };
  }
  return { status: 502, code: 'UPSTREAM_ERROR', message: `平台上游错误（HTTP ${status}）` };
}

/** 清单解包：兼容 `{artifacts:[]}` / 裸数组 / 单条对象。 */
function unwrapArtifacts(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.artifacts)) return payload.artifacts;
    if (typeof payload.checksum === 'string') return [payload];
  }
  return [];
}

/**
 * 下发前剥离存储直链（file:// / s3:// 等 ref）：前端只走门户代理，
 * 不暴露后端存储路径，也不允许拼直链绕权限。
 */
function sanitizeArtifactMeta(item) {
  if (!item || typeof item !== 'object') return null;
  const meta = {
    relPath: typeof item.relPath === 'string' ? item.relPath : '',
    checksum: typeof item.checksum === 'string' ? item.checksum : '',
    size: typeof item.size === 'number' ? item.size : 0,
  };
  if (typeof item.createdAt === 'string') meta.createdAt = item.createdAt;
  return meta.relPath && meta.checksum ? meta : null;
}

/**
 * 规范化 ZIP 条目路径：拒绝 `..` / 绝对路径 / 反斜杠 / NUL；跳过隐藏文件与隐藏目录。
 * 非法返回 null（调用方跳过该条目）。
 */
function sanitizeEntryName(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return null;
  const normalized = relPath.trim().replace(/\\/g, '/');
  if (normalized.startsWith('/')) return null;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((seg) => seg === '..' || seg === '.' || seg.includes('\0'))) return null;
  if (parts.some((seg) => seg.startsWith('.'))) return null;
  return parts.join('/');
}

/**
 * 解析并校验当前 JWT 用户可访问的平台会话。
 *
 * 归属口径（禁止只凭客户端传 sid 拿别人文件）：
 *  - 优先按 conversationId 调平台 `/v1/conversations/:cid/session` 推导 sid；
 *  - 平台会话映射不按主体过滤，因此拿到 sid 后必须再查 `/v1/sessions/mine` 回查归属；
 *  - 只传 sid 时同样必须出现在我的会话清单里；
 *  - conversationId 与 sid 同时给出且不一致 → 403。
 * 解析失败时已写 res，返回 null；成功返回 sid。
 */
async function resolveWorkspaceSession(req, res, { conversationId, sessionId }) {
  const { baseUrl, internalToken } = platformConfig();
  if (!baseUrl) {
    return res.status(503).json({ error: { code: 'CONFIG_MISSING', message: '平台地址未配置（DSH_PLATFORM_BASEURL）' } }) && null;
  }
  if (!internalToken) {
    return res.status(503).json({ error: { code: 'CONFIG_MISSING', message: '内部令牌未配置（DSH_PLATFORM_INTERNAL_TOKEN / DSH_PLATFORM_ADMIN_TOKEN）' } }) && null;
  }

  const headers = { 'x-internal-token': internalToken, 'x-dsh-principal': principalOf(req) };
  const cid = String(conversationId || '').trim();
  const qsid = String(sessionId || '').trim();
  let sid = '';

  if (cid) {
    const mapped = await upstreamGetJson(
      `${baseUrl}/v1/conversations/${encodeURIComponent(cid)}/session`,
      headers,
    );
    if (mapped.status === 401 || mapped.status === 403) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: '无权访问该会话产物' } }) && null;
    }
    if (mapped.status >= 400) {
      const fallback = `会话映射查询失败（HTTP ${mapped.status}）`;
      const message = upstreamErrorMessage(mapped.status, mapped.payload, fallback);
      const code = mapped.status >= 500 ? 'ARCHIVE_UNAVAILABLE' : 'UPSTREAM_ERROR';
      const status = mapped.status >= 500 ? 503 : 502;
      return res.status(status).json({ error: { code, message } }) && null;
    }
    const mappedSid = typeof mapped.payload.sessionId === 'string' ? mapped.payload.sessionId : '';
    if (!mappedSid) {
      return res.status(404).json({ error: { code: 'NO_SESSION_MAPPED', message: '当前会话尚未关联 DSH 会话，暂无产物' } }) && null;
    }
    if (qsid && qsid !== mappedSid) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: '会话与产物归属不一致，拒绝访问' } }) && null;
    }
    sid = mappedSid;
  } else if (qsid) {
    if (!SESSION_ID_RE.test(qsid)) {
      return res.status(400).json({ error: { code: 'INVALID_SESSION', message: '会话标识非法' } }) && null;
    }
    sid = qsid;
  } else {
    return res.status(400).json({ error: { code: 'MISSING_SCOPE', message: '缺少会话标识（conversationId 或 sessionId）' } }) && null;
  }

  // 归属回查：sid 必须在当前 JWT 用户的我的会话清单内。
  const mine = await upstreamGetJson(`${baseUrl}/v1/sessions/mine`, headers);
  if (mine.status === 401 || mine.status === 403) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: '无权访问该会话产物' } }) && null;
  }
  if (mine.status >= 400) {
    const fallback = `会话归属查询失败（HTTP ${mine.status}）`;
    const message = upstreamErrorMessage(mine.status, mine.payload, fallback);
    const code = mine.status >= 500 ? 'ARCHIVE_UNAVAILABLE' : 'UPSTREAM_ERROR';
    const status = mine.status >= 500 ? 503 : 502;
    return res.status(status).json({ error: { code, message } }) && null;
  }
  const mineList = Array.isArray(mine.payload.sessions) ? mine.payload.sessions : [];
  const owned = mineList.some((item) => item && item.sessionId === sid);
  if (!owned) {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: '无权访问该会话产物（会话不属于当前用户）' } }) && null;
  }
  return sid;
}

/** 拉取单条产物字节；不存在/失败返回 null。 */
async function fetchArtifactBytes(baseUrl, internalToken, sid, checksum) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const upstream = await fetch(
      `${baseUrl}/internal/workspace/artifacts/${encodeURIComponent(sid)}/${checksum}`,
      { headers: { 'x-internal-token': internalToken }, signal: controller.signal },
    );
    if (!upstream.ok) return null;
    return Buffer.from(await upstream.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 产物清单（门户代理，归属已校验）。 */
router.get('/workspace/artifacts', async (req, res) => {
  const sid = await resolveWorkspaceSession(req, res, {
    conversationId: req.query.conversationId,
    sessionId: req.query.sessionId,
  });
  if (!sid) return;
  const { baseUrl, internalToken } = platformConfig();
  const list = await upstreamGetJson(
    `${baseUrl}/internal/workspace/artifacts/${encodeURIComponent(sid)}`,
    { 'x-internal-token': internalToken },
  );
  if (list.status >= 400) {
    const err = upstreamWorkspaceError(list.status);
    const message = upstreamErrorMessage(list.status, list.payload, err.message);
    return res.status(err.status).json({ error: { code: err.code, message } });
  }
  const artifacts = unwrapArtifacts(list.payload).map(sanitizeArtifactMeta).filter(Boolean);
  res.json({ artifacts });
});

/** 单文件下载（流式回传；文件名取清单 relPath basename）。 */
router.get('/workspace/artifacts/:checksum', async (req, res) => {
  const checksum = req.params.checksum;
  if (!CHECKSUM_RE.test(checksum)) {
    return res.status(400).json({ error: { code: 'INVALID_CHECKSUM', message: '产物标识非法' } });
  }
  const sid = await resolveWorkspaceSession(req, res, {
    conversationId: req.query.conversationId,
    sessionId: req.query.sessionId,
  });
  if (!sid) return;
  const { baseUrl, internalToken } = platformConfig();

  // 取清单以还原原始文件名（清单不含载荷字节）。
  const list = await upstreamGetJson(
    `${baseUrl}/internal/workspace/artifacts/${encodeURIComponent(sid)}`,
    { 'x-internal-token': internalToken },
  );
  const meta = unwrapArtifacts(list.payload).find((item) => item && item.checksum === checksum);
  const safeName = meta?.relPath ? sanitizeEntryName(meta.relPath) : null;
  const basename = safeName ? safeName.split('/').pop() : null;
  const filename = basename || checksum;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let upstream;
  try {
    upstream = await fetch(
      `${baseUrl}/internal/workspace/artifacts/${encodeURIComponent(sid)}/${checksum}`,
      { headers: { 'x-internal-token': internalToken }, signal: controller.signal },
    );
  } catch (error) {
    clearTimeout(timer);
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message: `产物下载失败：${String(error && error.message || error)}` } });
  }
  clearTimeout(timer);

  if (!upstream.ok) {
    const err = upstreamWorkspaceError(upstream.status);
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }

  res.setHeader('content-type', upstream.headers.get('content-type') || 'application/octet-stream');
  const length = upstream.headers.get('content-length');
  if (length) res.setHeader('content-length', length);
  res.setHeader(
    'content-disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  Readable.fromWeb(upstream.body).pipe(res);
});

/** 整包 ZIP 下载：服务端逐条拉取、流式打包（STORE），不一次性读进内存。 */
router.get('/workspace/zip', async (req, res) => {
  const sid = await resolveWorkspaceSession(req, res, {
    conversationId: req.query.conversationId,
    sessionId: req.query.sessionId,
  });
  if (!sid) return;
  const { baseUrl, internalToken } = platformConfig();

  const list = await upstreamGetJson(
    `${baseUrl}/internal/workspace/artifacts/${encodeURIComponent(sid)}`,
    { 'x-internal-token': internalToken },
  );
  if (list.status >= 400) {
    const err = upstreamWorkspaceError(list.status);
    const message = upstreamErrorMessage(list.status, list.payload, err.message);
    return res.status(err.status).json({ error: { code: err.code, message } });
  }

  const metas = unwrapArtifacts(list.payload).filter(
    (item) => item && typeof item.checksum === 'string' && CHECKSUM_RE.test(item.checksum),
  );
  const entries = [];
  for (const meta of metas) {
    const name = sanitizeEntryName(meta.relPath);
    if (name) entries.push({ name, checksum: meta.checksum });
  }
  if (entries.length === 0) {
    return res.status(404).json({ error: { code: 'EMPTY_ARTIFACTS', message: '本会话暂无产物可打包' } });
  }

  const zipName = `${sid}-产物.zip`;
  res.setHeader('content-type', 'application/zip');
  res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`);

  const writer = new ZipStoreWriter(res);
  try {
    for (const entry of entries) {
      const data = await fetchArtifactBytes(baseUrl, internalToken, sid, entry.checksum);
      if (!data) continue;
      await writer.addEntry(entry.name, data);
    }
    await writer.finalize();
    res.end();
  } catch (error) {
    if (!res.headersSent) {
      res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message: `打包产物失败：${String(error && error.message || error)}` } });
    } else {
      res.destroy();
    }
  }
});

module.exports = router;
