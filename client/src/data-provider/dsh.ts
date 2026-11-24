import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getTokenHeader } from 'librechat-data-provider';

/**
 * DSH 平台用户侧数据接入（契约 2.1 / 4.3）。
 * 前端只调本门户 `/api/dsh/*`；JWT 由浏览器会话自带，平台令牌只在门户服务端持有，
 * 前端不接触上游 baseUrl / 内部令牌 / 管理令牌。
 */

const API_BASE = '/api/dsh';

async function request<T>(path: string, options?: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown }): Promise<T> {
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

/** 会话产物元数据（平台 listArtifacts 口径；createdAt 上游未回显时缺省）。 */
export interface DshWorkspaceArtifact {
  relPath: string;
  checksum: string;
  size: number;
  ref?: string;
  createdAt?: string;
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

/* ---------- 运行形态三态（local / cloud / chat） ---------- */

export type RuntimeMode = 'local' | 'cloud' | 'chat';

/** 形态 → custom endpoint 名（与 librechat.yaml 三个 endpoint 的 name 严格一致）。 */
export const RUNTIME_ENDPOINTS: Record<RuntimeMode, string> = {
  local: 'DSH 本地',
  cloud: 'DSH 云主机',
  chat: '直连模型',
};

/** custom endpoint 名 → 形态（反向映射；未命中返回 undefined）。 */
export const ENDPOINT_RUNTIME_MODE: Record<string, RuntimeMode> = Object.fromEntries(
  Object.entries(RUNTIME_ENDPOINTS).map(([mode, endpoint]) => [endpoint, mode]),
) as Record<string, RuntimeMode>;

/** 各形态新会话的默认模型 id（与 librechat.yaml 各 endpoint models.default 首项对齐）。 */
export const RUNTIME_DEFAULT_MODELS: Record<RuntimeMode, string> = {
  local: 'dsh-default',
  cloud: 'dsh-default',
  chat: 'doubao-seed-evolving',
};

export const RUNTIME_MODE_LABELS: Record<RuntimeMode, string> = {
  local: '本地',
  cloud: '云主机',
  chat: '对话',
};

export interface RuntimeProbe {
  up: boolean;
  configured: boolean;
  latencyMs: number | null;
  reason: string;
}

export interface RuntimeStatus {
  local: RuntimeProbe;
  cloud: RuntimeProbe;
  direct: RuntimeProbe;
}

export interface RuntimeModeResponse {
  mode: RuntimeMode;
  updatedAt: string | null;
}

export function useDshRuntimeMode() {
  return useQuery<RuntimeModeResponse>({
    queryKey: ['dsh', 'runtime', 'mode'],
    queryFn: () => request<RuntimeModeResponse>('/runtime/mode'),
  });
}

export function useDshRuntimeModeStatus() {
  return useQuery<RuntimeStatus>({
    queryKey: ['dsh', 'runtime', 'status'],
    queryFn: () => request<RuntimeStatus>('/runtime/status'),
    // 探活结果不需要长缓存；默认 staleTime 短一些，控件状态点随会话刷新。
    staleTime: 15_000,
  });
}

export function useDshRuntimeModeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mode: RuntimeMode) =>
      request<RuntimeModeResponse>('/runtime/mode', { method: 'PUT', body: { mode } }),
    onSuccess: (data) => {
      void queryClient.setQueryData(['dsh', 'runtime', 'mode'], data);
      void queryClient.invalidateQueries({ queryKey: ['dsh', 'runtime', 'status'] });
    },
  });
}

/* ---------- 工作区产物下载 ---------- */

/** 会话产物清单（门户代理；归属由服务端按 JWT 校验）。 */
export function useDshWorkspaceArtifacts(conversationId?: string, enabled = true) {
  return useQuery<{ artifacts: DshWorkspaceArtifact[] }>({
    queryKey: ['dsh', 'workspace', 'artifacts', conversationId ?? ''],
    enabled: enabled && Boolean(conversationId),
    queryFn: () => {
      const q = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
      return request<{ artifacts: DshWorkspaceArtifact[] }>(`/workspace/artifacts${q}`);
    },
  });
}

/** 单文件 / 整包 ZIP 下载地址（走门户代理，不拼 MinIO/对象存储直链）。 */
export function workspaceArtifactUrl(conversationId: string, checksum?: string): string {
  const q = `conversationId=${encodeURIComponent(conversationId)}`;
  return checksum
    ? `/api/dsh/workspace/artifacts/${checksum}?${q}`
    : `/api/dsh/workspace/zip?${q}`;
}

/* ---------- 用户外观偏好（主题模式，服务端持久化，不只存 localStorage） ---------- */

export type DshThemeMode =
  | 'light'
  | 'dark'
  | 'system'
  | 'high-contrast-light'
  | 'high-contrast-dark';

export interface DshPreferences {
  themeMode: DshThemeMode | null;
  updatedAt: string | null;
}

/** 读取当前用户服务端保存的主题模式；null 表示未设置，前端回落系统/缺省。 */
export function useDshPreferences(enabled = true) {
  return useQuery<DshPreferences>({
    queryKey: ['dsh', 'preferences'],
    enabled,
    queryFn: () => request<DshPreferences>('/preferences'),
    staleTime: 5 * 60_000,
  });
}

/** 写入主题模式；非阻塞，失败不打断本地主题切换。 */
export function useDshPreferencesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (themeMode: DshThemeMode) =>
      request<DshPreferences>('/preferences', { method: 'PUT', body: { themeMode } }),
    onSuccess: (data) => {
      void queryClient.setQueryData(['dsh', 'preferences'], data);
    },
  });
}
