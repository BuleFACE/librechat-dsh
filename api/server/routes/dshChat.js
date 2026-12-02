/**
 * DSH Agent 轻量对话页（22 批 · 对话化闭环，B-lite 哲学：同源轻量 HTML＋服务端代理）。
 *
 * 安全边界（与 dshAdmin.js 一致的服务端强制）：
 * - 页面壳 GET /api/dsh-chat/ 本身不含任何数据；页内 JS 用既有 refresh cookie 换取 JWT，
 *   换不到即跳转 /login（登录保护在前端引导＋数据路由服务端守卫双重生效）；
 * - 所有数据路由在 requireJwtAuth + ACCESS_ADMIN 能力守卫之下；
 * - 门户 → platform-core 的 x-internal-token / C7 令牌只在服务端注入，绝不下发浏览器；
 * - 不新增 npm 依赖：出站用 Node 全局 fetch；turn 流用 Web ReadableStream 管道转 SSE，不缓冲。
 *
 * 环境变量：
 *   DSH_PLATFORM_BASEURL        platform-core 地址；未配置时 fail-closed 503
 *   DSH_PLATFORM_INTERNAL_TOKEN 与 platform-core archive.internalToken 同值（创建会话/发送 turn 用）
 *   DSH_C7_INTERNAL_TOKEN       与 platform-core c7.internalToken 同值（历史重建用）
 *   DSH_PLATFORM_TIMEOUT_MS     非流式上游超时（默认 10000）
 */
const express = require('express');
const crypto = require('node:crypto');
const { SystemCapabilities } = require('@librechat/data-schemas');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const REQUEST_TIMEOUT_MS = Number(process.env.DSH_PLATFORM_TIMEOUT_MS ?? 10000);
const MAX_TURN_TEXT = 8000;

/** 读取上游配置；缺任何一项即返回 missing 列表（fail-closed，不猜测默认值）。 */
function resolveChatConfig() {
  const baseUrl = (process.env.DSH_PLATFORM_BASEURL || '').trim().replace(/\/+$/, '');
  const internalToken = (process.env.DSH_PLATFORM_INTERNAL_TOKEN || '').trim();
  const c7Token = (process.env.DSH_C7_INTERNAL_TOKEN || '').trim();
  const missing = [];
  if (!baseUrl) missing.push('DSH_PLATFORM_BASEURL');
  if (!internalToken) missing.push('DSH_PLATFORM_INTERNAL_TOKEN');
  if (!c7Token) missing.push('DSH_C7_INTERNAL_TOKEN');
  return { baseUrl, internalToken, c7Token, missing };
}

function configMissingResponse(res, missing) {
  return res
    .status(503)
    .json({ error: { code: 'CONFIG_MISSING', message: `对话代理配置缺失：${missing.join(' / ')}` } });
}

/**
 * NDJSON → SSE 行分割器（纯函数式，便于单测）。
 * push(text) 返回可写给浏览器的 SSE 片段；跨 chunk 的半行保留在内部缓冲；
 * flush() 处理上游结束时残留的最后一行（NDJSON 末行可能无换行符）。
 */
function createNdjsonToSseSplitter() {
  let buffer = '';
  const toSse = (line) => `data: ${line}\n\n`;
  return {
    push(text) {
      buffer += text;
      let out = '';
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '').trim();
        buffer = buffer.slice(idx + 1);
        if (line) out += toSse(line);
      }
      return out;
    },
    flush() {
      const line = buffer.replace(/\r$/, '').trim();
      buffer = '';
      return line ? toSse(line) : '';
    },
  };
}

/**
 * 从 C7 AG-UI 事件投影重建对话（纯函数，便于单测）。
 * 只取文本类 delta：TEXT_MESSAGE_START 开气泡 → TEXT_MESSAGE_CONTENT.delta 追加 →
 * TEXT_MESSAGE_END 收口；忽略其他事件类型与空消息。
 */
function rebuildHistory(aguiEvents) {
  const messages = [];
  const byId = new Map();
  for (const raw of Array.isArray(aguiEvents) ? aguiEvents : []) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.type === 'TEXT_MESSAGE_START') {
      const msg = { messageId: String(raw.messageId || ''), role: String(raw.role || 'assistant'), text: typeof raw.text === 'string' ? raw.text : '' };
      byId.set(msg.messageId, msg);
      messages.push(msg);
    } else if (raw.type === 'TEXT_MESSAGE_CONTENT') {
      const msg = byId.get(String(raw.messageId || ''));
      if (msg && typeof raw.delta === 'string') msg.text += raw.delta;
    } else if (raw.type === 'TEXT_MESSAGE_END') {
      /* 收口无需动作，保留结构以便将来扩展 */
    }
  }
  return messages.filter((m) => m.text.length > 0);
}

async function fetchJsonWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const raw = await resp.text();
    let payload;
    try {
      payload = raw ? JSON.parse(raw) : {};
    } catch {
      payload = { raw };
    }
    return { status: resp.status, payload };
  } finally {
    clearTimeout(timer);
  }
}

/* ===== 页面壳（先于守卫注册：HTML 本身不含数据，鉴权由页内 token 引导＋数据路由守卫承担） ===== */
function renderChatPage() {
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSH Agent · 对话</title>
<style>
body{font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;margin:0;background:#0b0f14;color:#d6e2f0;display:flex;flex-direction:column;height:100vh}
header{padding:10px 16px;border-bottom:1px solid #21303f;background:#0f1620}
header h1{font-size:15px;margin:0}
.meta{color:#8b98a5;font-size:12px;margin-top:4px}
#st{color:#e3b341}
#log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.row{display:flex}
.row.user{justify-content:flex-end}
.bub{max-width:76%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;word-break:break-word}
.row.user .bub{background:#1f6feb;color:#fff;border-bottom-right-radius:4px}
.row.assistant .bub{background:#1c2733;border:1px solid #2b3a4b;border-bottom-left-radius:4px}
form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #21303f;background:#0f1620}
#txt{flex:1;padding:10px;border-radius:8px;border:1px solid #2b3a4b;background:#0b0f14;color:#d6e2f0;font:inherit}
#send{padding:10px 22px;border-radius:8px;border:0;background:#238636;color:#fff;font:inherit;cursor:pointer}
#send:disabled{opacity:.5;cursor:not-allowed}
</style></head>
<body>
<header><h1>DSH Agent · 对话（B-lite 轻量聊天页）</h1>
<div class="meta">sessionId: <b id="sid">（初始化…）</b> · 状态 <span id="st">未连接</span></div></header>
<div id="log"></div>
<form id="f"><input id="txt" placeholder="输入消息，Enter 发送…" autocomplete="off"><button id="send" type="submit">发送</button></form>
<script>
(function(){
  var base='/api/dsh-chat';
  var log=document.getElementById('log'), st=document.getElementById('st'), sidEl=document.getElementById('sid');
  var form=document.getElementById('f'), txt=document.getElementById('txt'), send=document.getElementById('send');
  var token=null, sid=null, busy=false;
  function setStatus(t,color){ st.textContent=t; if(color) st.style.color=color; }
  function addBubble(role,text){ var r=document.createElement('div'); r.className='row '+role;
    var b=document.createElement('div'); b.className='bub'; b.textContent=text||''; r.appendChild(b); log.appendChild(r);
    log.scrollTop=log.scrollHeight; return b; }
  function authHeaders(extra){ return Object.assign({authorization:'Bearer '+token}, extra||{}); }
  async function bootstrap(){
    setStatus('登录校验中…','#e3b341');
    try{
      var r=await fetch('/api/auth/refresh',{method:'POST',credentials:'include'});
      var j=await r.json();
      if(!r.ok||!j.token){ location.href='/login?redirect='+encodeURIComponent('/api/dsh-chat/'); return false; }
      token=j.token;
    }catch(e){ location.href='/login?redirect='+encodeURIComponent('/api/dsh-chat/'); return false; }
    var q=new URLSearchParams(location.search).get('sid');
    if(q){ sid=q; sidEl.textContent=sid; setStatus('已恢复会话，拉取历史…','#58a6ff');
      try{ var h=await fetch(base+'/sessions/'+encodeURIComponent(sid)+'/history',{headers:authHeaders()});
        var hj=await h.json();
        if(h.ok&&Array.isArray(hj.messages)){ hj.messages.forEach(function(m){ addBubble(m.role==='user'?'user':'assistant', m.text); }); }
      }catch(e){}
    }else{
      setStatus('创建会话中…','#e3b341');
      try{
        var c=await fetch(base+'/sessions',{method:'POST',headers:authHeaders({'content-type':'application/json'}),body:'{}'});
        var cj=await c.json();
        if(!c.ok||!cj.sessionId){ setStatus('创建会话失败 HTTP '+c.status+'：'+JSON.stringify(cj).slice(0,200),'#ff7b72'); return false; }
        sid=cj.sessionId; sidEl.textContent=sid;
        /* 25 批历史修复：新会话 sid 写回地址栏，刷新后按 ?sid= 拉取 C7 历史，气泡不丢 */
        try{ history.replaceState(null,'',location.pathname+'?sid='+encodeURIComponent(sid)); }catch(e){}
      }catch(e){ setStatus('创建会话异常：'+e,'#ff7b72'); return false; }
    }
    setStatus('就绪，可发送消息','#7ee787'); send.disabled=false; return true;
  }
  function handleEvent(ev, holder){
    if(ev.type==='stream.delta'&&ev.kind!=='thinking'){ holder.text+= (ev.text||''); holder.el.textContent=holder.text; log.scrollTop=log.scrollHeight; setStatus('流式接收中…','#58a6ff'); }
    else if(ev.type==='stream.done'){ setStatus('本轮完成（finishReason='+(ev.finishReason||'?')+'）','#7ee787'); }
    else if(ev.type==='error'){ setStatus('引擎错误：'+(ev.message||JSON.stringify(ev)),'#ff7b72'); }
  }
  async function sendTurn(text){
    busy=true; send.disabled=true; addBubble('user',text);
    var holder={el:addBubble('assistant',''),text:''};
    setStatus('发送中…','#e3b341');
    try{
      var resp=await fetch(base+'/sessions/'+encodeURIComponent(sid)+'/turns',{method:'POST',
        headers:authHeaders({'content-type':'application/json'}), body:JSON.stringify({text:text})});
      if(!resp.ok){ var t=await resp.text(); setStatus('turn 失败 HTTP '+resp.status+'：'+t.slice(0,200),'#ff7b72');
        holder.el.textContent='（本轮失败）'; return; }
      var reader=resp.body.getReader(), dec=new TextDecoder(), buf='';
      while(true){
        var r=await reader.read(); if(r.done) break;
        buf+=dec.decode(r.value,{stream:true});
        var idx;
        while((idx=buf.indexOf('\\n'))>=0){
          var line=buf.slice(0,idx).trim(); buf=buf.slice(idx+1);
          if(line.indexOf('data:')===0){ try{ handleEvent(JSON.parse(line.slice(5).trim()), holder); }catch(e){} }
        }
      }
      if(!holder.text) holder.el.textContent='（本轮无文本输出）';
      if(st.style.color!=='rgb(255, 123, 114)') setStatus('就绪，可发送消息','#7ee787');
    }catch(e){ setStatus('请求异常：'+e,'#ff7b72'); }
    finally{ busy=false; send.disabled=false; txt.focus(); }
  }
  form.addEventListener('submit',function(e){ e.preventDefault();
    var v=txt.value.trim(); if(!v||busy||!sid) return; txt.value=''; sendTurn(v); });
  bootstrap();
})();
</script></body></html>`;
}

router.get('/', (req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.status(200).send(renderChatPage());
});

/* ===== 数据路由：JWT + ADMIN 守卫（服务端强制） ===== */
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
router.use(requireJwtAuth, requireAdminAccess);

/* ① 创建会话：门户 → platform-core POST /internal/sessions（服务端注入 x-internal-token） */
router.post('/sessions', async (req, res) => {
  const cfg = resolveChatConfig();
  if (cfg.missing.length) return configMissingResponse(res, cfg.missing);
  const userId = String((req.user && req.user.id) || '');
  if (!userId) return res.status(401).json({ error: { code: 'NO_USER', message: '无法确定登录用户' } });
  /* 显式下发 sessionId：dsh-bridge 用平台 sid 作为 canonical 事件键，C7 历史才能按 sid 重建
   *（20 批已验证桥遵循显式 sessionId；不传则桥自生 UUID，历史投影失联）。
   * 只允许 [a-z0-9-]，长度 ≤64，满足 C7 safeIdentifier 约束。 */
  const requested = String((req.body && req.body.sessionId) || '').trim().toLowerCase();
  const sessionId = /^[a-z0-9-]{1,64}$/.test(requested)
    ? requested
    : `chat-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    const { status, payload } = await fetchJsonWithTimeout(`${cfg.baseUrl}/internal/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-internal-token': cfg.internalToken },
      body: JSON.stringify({ userId, sessionId }),
    });
    return res.status(status).json(payload);
  } catch (error) {
    const message =
      error && error.name === 'AbortError' ? '平台上游超时' : `平台上游不可达：${String((error && error.message) || error)}`;
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message } });
  }
});

/* ② 发送 turn：上游 NDJSON 事件流 → 浏览器 SSE（ReadableStream 管道，不缓冲） */
router.post('/sessions/:sessionId/turns', async (req, res) => {
  const cfg = resolveChatConfig();
  if (cfg.missing.length) return configMissingResponse(res, cfg.missing);
  const text = typeof (req.body && req.body.text) === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: { code: 'EMPTY_TEXT', message: '消息内容不能为空' } });
  if (text.length > MAX_TURN_TEXT) {
    return res.status(400).json({ error: { code: 'TEXT_TOO_LONG', message: `消息过长（上限 ${MAX_TURN_TEXT} 字符）` } });
  }
  const sid = encodeURIComponent(req.params.sessionId);
  const upstreamUrl = `${cfg.baseUrl}/internal/sessions/${sid}/turns`;
  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/x-ndjson',
        'x-internal-token': cfg.internalToken,
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: text }] }),
    });
  } catch (error) {
    return res
      .status(502)
      .json({ error: { code: 'UPSTREAM_ERROR', message: `平台上游不可达：${String((error && error.message) || error)}` } });
  }
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    return res
      .status(upstream.status || 502)
      .json({ error: { code: 'UPSTREAM_STATUS', message: 'turn 上游返回非 2xx 或无响应体', detail: detail.slice(0, 300) } });
  }
  res.status(200);
  res.setHeader('content-type', 'text/event-stream; charset=utf-8');
  res.setHeader('cache-control', 'no-cache, no-transform');
  res.setHeader('connection', 'keep-alive');
  res.setHeader('x-accel-buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const splitter = createNdjsonToSseSplitter();
  let closed = false;
  req.on('close', () => {
    closed = true;
    reader.cancel().catch(() => {});
  });
  (async () => {
    try {
      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        const sse = splitter.push(decoder.decode(value, { stream: true }));
        if (sse) res.write(sse);
      }
      if (!closed) {
        const tail = splitter.flush();
        if (tail) res.write(tail);
      }
    } catch {
      /* 客户端断开或上游中断：忽略 */
    } finally {
      if (!closed) res.end();
    }
  })();
});

/* ③ 历史重建：C7 AG-UI 事件投影 → 助手气泡（只取文本 delta） */
router.get('/sessions/:sessionId/history', async (req, res) => {
  const cfg = resolveChatConfig();
  if (cfg.missing.length) return configMissingResponse(res, cfg.missing);
  const sid = encodeURIComponent(req.params.sessionId);
  let result;
  try {
    result = await fetchJsonWithTimeout(`${cfg.baseUrl}/v1/sessions/${sid}/agui/events?limit=500`, {
      method: 'GET',
      headers: { accept: 'application/json', 'x-internal-token': cfg.c7Token },
    });
  } catch (error) {
    const message =
      error && error.name === 'AbortError' ? 'C7 上游超时' : `C7 上游不可达：${String((error && error.message) || error)}`;
    return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message } });
  }
  if (result.status !== 200) return res.status(result.status).json(result.payload);
  const events = (result.payload && result.payload.events) || [];
  return res.status(200).json({ sessionId: req.params.sessionId, messages: rebuildHistory(events), sourceEventCount: events.length });
});

/* 单测出口：纯函数与配置解析挂在 router 上导出（不新增依赖、不引入 supertest） */
router.resolveChatConfig = resolveChatConfig;
router.createNdjsonToSseSplitter = createNdjsonToSseSplitter;
router.rebuildHistory = rebuildHistory;
router.renderChatPage = renderChatPage;

module.exports = router;
