import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getTokenHeader } from 'librechat-data-provider';

/**
 * DSH 平台管理页数据接入（方案 A）。
 * 前端只调本门户 `/api/dsh-admin/*`；鉴权由门户服务端守卫 + 代理到 platform-core，
 * 前端不接触上游 baseUrl / admin token，不直连调度器 / 四库 / Mongo。
 */

const API_BASE = '/api/dsh-admin';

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
    const error = new Error(`管理端拒绝访问（HTTP ${res.status}）`);
    (error as { status?: number }).status = res.status;
    throw error;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`平台接口 HTTP ${res.status}：${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/* ---------- 类型（与 platform-core 响应对齐，只读台账） ---------- */

export interface RuntimePool {
  min?: number;
  max?: number;
  ready?: number;
  active?: number;
  busy?: number;
  queued?: number;
  globalMax?: number;
  desiredReplicas?: number;
  autoscaler?: {
    enabled?: boolean;
    action?: string;
    reason?: string;
    upStreak?: number;
    downStreak?: number;
  };
}

export interface RuntimeInstance {
  pod: string;
  archiveStatus?: string;
}

export interface RuntimeAuditEntry {
  ts: string;
  type: string;
  message?: string;
  sessionId?: string;
  pod?: string;
  detail?: Record<string, unknown>;
}

export interface RuntimeSession {
  sessionId: string;
  pod?: string;
  busy?: boolean;
  userId?: string;
  detail?: Record<string, unknown>;
}

export interface SchedulerView {
  configured: boolean;
  reachable: boolean;
  degradedReason?: string;
  error?: string;
  pool?: RuntimePool;
  sessions?: RuntimeSession[];
  instances?: RuntimeInstance[];
  queue?: unknown[];
  audit?: RuntimeAuditEntry[];
}

export interface LocalHandleView {
  sessionId: string;
  userId: string;
  projectId?: string;
  status: string;
  createdAt: string;
  engineRef: string;
}

export interface RuntimeSnapshot {
  resolver: string;
  scheduler: SchedulerView;
  localHandles: LocalHandleView[];
}

/** 强制回收三态（与 platform-core ForceReleaseResult 对齐，CR-021） */
export type ReleaseOutcome = 'released' | 'local-only' | 'failed';

export interface ForceReleaseResult {
  sessionId: string;
  outcome: ReleaseOutcome;
  /** 兼容字段：仅 `released` 为 true；false 不得按成功呈现 */
  released: boolean;
  reason?: string;
  localDropped: boolean;
  adapterDropped: boolean;
  scheduler: { configured: boolean; status: string; error?: string };
}

export interface AuditEventRecord {
  id: string;
  ts: string;
  actor: string;
  scope: string;
  action: string;
  resourceType?: string;
  resourceId?: string;
  requestId?: string;
  sessionId?: string;
  status: string;
  latencyMs?: number;
  payload?: Record<string, unknown>;
}

export interface AuditPage {
  items: AuditEventRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditQueryParams {
  sessionId?: string;
  action?: string;
  actor?: string;
  resourceType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface FourlibResource {
  resourceType: string;
  scope: string;
  scopeId: string | null;
  key: string;
  label?: string;
  value: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantOwnership {
  assistantId: string;
  userId: string;
}

export interface ProjectOwnership {
  projectId: string;
  userId: string;
  assistantId: string | null;
}

export interface FourlibOverview {
  resources: FourlibResource[];
  ownership: { assistants: AssistantOwnership[]; projects: ProjectOwnership[] };
}

export interface BoundPlugin {
  pluginId: string;
  server: string;
  tokenRef: string;
  tokenId: string;
  allowedTools: string[];
  lazy: boolean;
  timeout: number;
  boundAt: string;
}

export interface SessionBindRecord {
  sessionId: string;
  principal: string;
  plugins: BoundPlugin[];
  patchGeneration: number;
  boundAt: string;
}

export interface MainTokenRecord {
  tokenId: string;
  userId: string;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface DerivedTokenRecord {
  tokenId: string;
  mainTokenId: string;
  userId: string;
  pluginId: string;
  sessionId: string;
  server: string;
  allowedTools: string[];
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  rotatedFrom: string | null;
}

/* ---------- 查询 hooks ---------- */

export function useDshRuntimeStatus() {
  return useQuery<RuntimeSnapshot>({
    queryKey: ['dsh-admin', 'runtime'],
    queryFn: () => request<RuntimeSnapshot>('/runtime/status'),
    refetchInterval: 15000,
  });
}

/** 前端驼峰参数 → 上游 audit 接口 snake_case 查询名（与平台控制器 @Query 名一致） */
const AUDIT_QUERY_MAP: Array<[keyof AuditQueryParams, string]> = [
  ['sessionId', 'session_id'],
  ['resourceType', 'resource_type'],
  ['action', 'action'],
  ['actor', 'actor'],
  ['from', 'from'],
  ['to', 'to'],
  ['page', 'page'],
  ['pageSize', 'page_size'],
];

export function useDshAuditEvents(params: AuditQueryParams) {
  const search = new URLSearchParams();
  AUDIT_QUERY_MAP.forEach(([key, upstreamName]) => {
    const value = params[key];
    if (value !== undefined && value !== '') {
      search.set(upstreamName, String(value));
    }
  });
  const qs = search.toString();
  return useQuery<AuditPage>({
    queryKey: ['dsh-admin', 'audit', params],
    queryFn: () => request<AuditPage>(`/audit/events${qs ? `?${qs}` : ''}`),
  });
}

export function useDshFourlibOverview() {
  return useQuery<FourlibOverview>({
    queryKey: ['dsh-admin', 'fourlib'],
    queryFn: () => request<FourlibOverview>('/fourlib/overview'),
  });
}

export function useDshMcpBinds() {
  return useQuery<{ binds: SessionBindRecord[] }>({
    queryKey: ['dsh-admin', 'mcp', 'binds'],
    queryFn: () => request<{ binds: SessionBindRecord[] }>('/mcp/binds'),
  });
}

export function useDshMainTokens() {
  return useQuery<{ tokens: MainTokenRecord[] }>({
    queryKey: ['dsh-admin', 'mcp', 'main-tokens'],
    queryFn: () => request<{ tokens: MainTokenRecord[] }>('/mcp/tokens/main'),
  });
}

export function useDshDerivedTokens() {
  return useQuery<{ tokens: DerivedTokenRecord[] }>({
    queryKey: ['dsh-admin', 'mcp', 'derived-tokens'],
    queryFn: () => request<{ tokens: DerivedTokenRecord[] }>('/mcp/tokens/derived'),
  });
}

/* ---------- 受控动作 hooks ---------- */

export function useDshReleaseSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { sessionId: string; reason?: string }) =>
      request<ForceReleaseResult>(
        `/runtime/sessions/${encodeURIComponent(variables.sessionId)}/release`,
        { method: 'POST', body: { reason: variables.reason } },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dsh-admin', 'runtime'] });
    },
  });
}

export function useDshRevokeMainMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) =>
      request<{ tokenId: string; revoked: boolean }>(
        `/mcp/tokens/main/${encodeURIComponent(tokenId)}/revoke`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dsh-admin', 'mcp', 'main-tokens'] });
    },
  });
}

export function useDshRevokeDerivedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) =>
      request<{ tokenId: string; revoked: boolean }>(
        `/mcp/tokens/derived/${encodeURIComponent(tokenId)}/revoke`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dsh-admin', 'mcp', 'derived-tokens'] });
    },
  });
}
