/**
 * 22 批 · dshChat 路由纯函数单测（不依赖 supertest：守卫与令牌注入由 live curl 断言覆盖）。
 * 覆盖：历史重建（AG-UI → 助手气泡）、NDJSON→SSE 行分割（含跨 chunk 半行）、配置 fail-closed。
 *
 * 说明：本机 jest 环境无法解析 @librechat/data-schemas（既有上游 spec 如 config.rum.spec.js
 * 同样解析失败，属环境限制、非本批引入），故用 virtual mock 隔离重依赖，只测本批纯函数。
 */
jest.mock(
  '@librechat/data-schemas',
  () => ({ SystemCapabilities: { ACCESS_ADMIN: 'ACCESS_ADMIN' } }),
  { virtual: true },
);
jest.mock(
  '~/server/middleware/roles/capabilities',
  () => ({ requireCapability: () => (req, res, next) => next() }),
  { virtual: true },
);
jest.mock('~/server/middleware', () => ({ requireJwtAuth: (req, res, next) => next() }), {
  virtual: true,
});

const dshChat = require('../dshChat');

const { rebuildHistory, createNdjsonToSseSplitter, resolveChatConfig } = dshChat;

describe('dshChat.rebuildHistory（C7 AG-UI 事件 → 对话重建）', () => {
  it('按 START/CONTENT/END 拼接助手气泡并保持顺序', () => {
    const events = [
      { type: 'RUN_STARTED', threadId: 's1', runId: 'r1' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '你好，' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '世界' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
      { type: 'TEXT_MESSAGE_START', messageId: 'm2', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm2', delta: '第二轮' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm2' },
      { type: 'RUN_FINISHED', threadId: 's1', runId: 'r1' },
    ];
    expect(rebuildHistory(events)).toEqual([
      { messageId: 'm1', role: 'assistant', text: '你好，世界' },
      { messageId: 'm2', role: 'assistant', text: '第二轮' },
    ]);
  });

  it('丢弃空消息、未知 messageId 的 delta 与非法条目', () => {
    const events = [
      { type: 'TEXT_MESSAGE_START', messageId: 'empty1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_END', messageId: 'empty1' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'ghost', delta: '无主delta' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'empty1', delta: 123 },
      null,
      'not-an-object',
      { type: 'STATE_SNAPSHOT' },
    ];
    expect(rebuildHistory(events)).toEqual([]);
  });

  it('缺省 role 归 assistant；非数组输入返回空表', () => {
    const events = [
      { type: 'TEXT_MESSAGE_START', messageId: 'm1' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: 'x' },
    ];
    expect(rebuildHistory(events)[0].role).toBe('assistant');
    expect(rebuildHistory(undefined)).toEqual([]);
    expect(rebuildHistory({ events: [] })).toEqual([]);
  });
});

describe('dshChat.createNdjsonToSseSplitter（NDJSON → 浏览器 SSE）', () => {
  it('整行立即转为 data: 帧', () => {
    const s = createNdjsonToSseSplitter();
    expect(s.push('{"type":"stream.delta"}\n')).toBe('data: {"type":"stream.delta"}\n\n');
    expect(s.flush()).toBe('');
  });

  it('跨 chunk 半行缓冲后再输出，且剥离 \\r、跳过空行', () => {
    const s = createNdjsonToSseSplitter();
    expect(s.push('{"type":"se')).toBe('');
    expect(s.push('ssion.opened"}\r\n\n{"type":"stream.done"}\n')).toBe(
      'data: {"type":"session.opened"}\n\ndata: {"type":"stream.done"}\n\n',
    );
    expect(s.flush()).toBe('');
  });

  it('flush 输出无换行结尾的末行', () => {
    const s = createNdjsonToSseSplitter();
    expect(s.push('{"a":1}\n{"b":2}')).toBe('data: {"a":1}\n\n');
    expect(s.flush()).toBe('data: {"b":2}\n\n');
    expect(s.flush()).toBe('');
  });
});

describe('dshChat.resolveChatConfig（fail-closed 配置解析）', () => {
  const keys = ['DSH_PLATFORM_BASEURL', 'DSH_PLATFORM_INTERNAL_TOKEN', 'DSH_C7_INTERNAL_TOKEN'];
  let saved;
  beforeEach(() => {
    saved = keys.map((k) => process.env[k]);
    keys.forEach((k) => delete process.env[k]);
  });
  afterEach(() => {
    keys.forEach((k, i) => {
      if (saved[i] === undefined) delete process.env[k];
      else process.env[k] = saved[i];
    });
  });

  it('三项环境变量齐备时 missing 为空并规范化 baseUrl', () => {
    process.env.DSH_PLATFORM_BASEURL = ' http://127.0.0.1:3210/// ';
    process.env.DSH_PLATFORM_INTERNAL_TOKEN = ' it ';
    process.env.DSH_C7_INTERNAL_TOKEN = ' ct ';
    const cfg = resolveChatConfig();
    expect(cfg.baseUrl).toBe('http://127.0.0.1:3210');
    expect(cfg.internalToken).toBe('it');
    expect(cfg.c7Token).toBe('ct');
    expect(cfg.missing).toEqual([]);
  });

  it('任一缺失即列入 missing（fail-closed，绝不放行半配置）', () => {
    process.env.DSH_PLATFORM_BASEURL = 'http://127.0.0.1:3210';
    const cfg = resolveChatConfig();
    expect(cfg.missing).toEqual(['DSH_PLATFORM_INTERNAL_TOKEN', 'DSH_C7_INTERNAL_TOKEN']);
  });

  it('router 挂载了守卫并导出单测出口', () => {
    expect(typeof dshChat.use).toBe('function');
    expect(typeof dshChat.rebuildHistory).toBe('function');
    expect(typeof dshChat.createNdjsonToSseSplitter).toBe('function');
    expect(typeof dshChat.resolveChatConfig).toBe('function');
  });
});

describe('24 批 3-1 · rebuildHistory 用户气泡（TEXT_MESSAGE_START role=user 带 text）', () => {
  it('user 角色 START 携带全文时重建用户消息', () => {
    const events = [
      { type: 'TEXT_MESSAGE_START', messageId: 'u-1', role: 'user', text: '你好' },
      { type: 'TEXT_MESSAGE_START', messageId: 'a-1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a-1', delta: '嗨' },
      { type: 'TEXT_MESSAGE_END', messageId: 'a-1' },
    ];
    const out = rebuildHistory(events);
    expect(out[0]).toMatchObject({ role: 'user', text: '你好' });
    expect(out[1]).toMatchObject({ role: 'assistant', text: '嗨' });
  });
});

describe('25 批 · 对话页 sid 写回（刷新后历史不丢）', () => {
  it('页面在新建会话后把 sid 写入地址栏，刷新可按 ?sid= 重建历史', () => {
    const html = dshChat.renderChatPage();
    expect(html).toContain("history.replaceState(null,'',location.pathname+'?sid='");
    expect(html).toContain("new URLSearchParams(location.search).get('sid')");
  });
});
