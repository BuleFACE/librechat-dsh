import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getTokenHeader } from 'librechat-data-provider';

/**
 * DSH 平台用户侧数据接入（契约 2.1 / 4.3）。
 * 前端只调本门户 `/api/dsh/*`；JWT 由浏览器会话自带，平台令牌只在门户服务端持有，
 * 前端不接触上游 baseUrl / 内部令牌 / 管理令牌。
 */

const API_BASE = '/api/dsh';

async function request<T>(path: string, options?: { method?: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const auth = getTokenHeader();
  if (auth) {
    headers.authorization = auth;
  }
  if (options?.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 || res.status === 403) {
    const error = new Error(`拒绝访问（HTTP ${res.status}）`);
    (error as { status?: number }).status = res.status;
    throw error;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`平台接口 HTTP ${res.status}：${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/* ---------- 类型（与 platform-core 响应对齐，按契约 2.1） ---------- */

export interface DshPreset {
  presetId: string;
  name: string;
  description?: string;
  model: string;
  /** 模型选择器里使用的模型 id，形如 `dsh-preset-<presetId>` */
  modelId: string;
  tools?: string[];
  fourlibScope?: Record<string, unknown> | null;
  enabled?: boolean;
}

export type DshPluginKind = 'dsh-plugin' | 'mcp';

export interface DshPluginSessionToggle {
  pluginId: string;
  enabled: boolean;
  tools?: string[];
}

export interface DshPlugin {
  pluginId: string;
  name: string;
  version?: string;
  kind: DshPluginKind;
  description?: string;
  capabilities?: string[];
  tools?: string[];
  globallyEnabled?: boolean;
  authorization?: 'admin' | 'user';
  sessionToggle?: DshPluginSessionToggle[];
}

export interface DshBoundPlugin {
  pluginId: string;
  enabled: boolean;
  tools?: string[];
}

export interface DshSessionSummary {
  sessionId: string;
  conversationId?: string | null;
  title?: string;
  plugins?: DshBoundPlugin[];
}

export interface DshConversationSession {
  sessionId: string | null;
  conversationId?: string | null;
  plugins?: DshBoundPlugin[];
}

/* ---------- 响应解包：兼容 `{plugins:[...]}` / `{presets:[...]}` / 裸数组 ---------- */

function unwrap<T>(payload: unknown, key: string): T[] {
  if (Array.isArray(payload)) {
    return payload as T[];
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record[key])) {
      return record[key] as T[];
    }
  }
  return [];
}

/* ---------- 查询 hooks ---------- */

export function useDshPresets() {
  return useQuery<DshPreset[]>({
    queryKey: ['dsh', 'presets'],
    queryFn: async () => unwrap<DshPreset>(await request<unknown>('/presets'), 'presets'),
  });
}

export function useDshPlugins() {
  return useQuery<DshPlugin[]>({
    queryKey: ['dsh', 'plugins'],
    queryFn: async () => unwrap<DshPlugin>(await request<unknown>('/plugins'), 'plugins'),
  });
}

export function useDshMySessions() {
  return useQuery<DshSessionSummary[]>({
    queryKey: ['dsh', 'sessions', 'mine'],
    queryFn: async () => unwrap<DshSessionSummary>(await request<unknown>('/sessions/mine'), 'sessions'),
  });
}

export function useDshConversationSession(conversationId?: string, enabled = true) {
  return useQuery<DshConversationSession>({
    queryKey: ['dsh', 'conversation-session', conversationId ?? ''],
    enabled: enabled && Boolean(conversationId),
    queryFn: () =>
      request<DshConversationSession>(`/conversations/${encodeURIComponent(conversationId ?? '')}/session`),
  });
}

export function useDshSessionPlugins(sessionId?: string, enabled = true) {
  return useQuery<DshBoundPlugin[]>({
    queryKey: ['dsh', 'session-plugins', sessionId ?? ''],
    enabled: enabled && Boolean(sessionId),
    queryFn: async () => {
      const payload = await request<unknown>(`/sessions/${encodeURIComponent(sessionId ?? '')}/plugins`);
      return unwrap<DshBoundPlugin>(payload, 'plugins');
    },
  });
}

/* ---------- 受控动作 hooks ---------- */

/** 全局启停（仅 ADMIN 可点；服务端二次守卫）。 */
export function useDshPluginStateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { pluginId: string; globallyEnabled: boolean }) =>
      request<unknown>(`/plugins/${encodeURIComponent(variables.pluginId)}/state`, {
        method: 'POST',
        body: { globallyEnabled: variables.globallyEnabled },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dsh', 'plugins'] });
    },
  });
}

/** 会话绑定启停：整包回写当前会话插件清单（服务端注入 principal，前端不传主体）。 */
export function useDshSessionPluginsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { sessionId: string; plugins: DshBoundPlugin[] }) =>
      request<unknown>(`/sessions/${encodeURIComponent(variables.sessionId)}/plugins`, {
        method: 'POST',
        body: { plugins: variables.plugins },
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['dsh', 'sessions', 'mine'] });
      void queryClient.invalidateQueries({
        queryKey: ['dsh', 'session-plugins', variables.sessionId],
      });
    },
  });
}
