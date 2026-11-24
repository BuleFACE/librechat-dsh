import { useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { Constants } from 'librechat-data-provider';
import { useToastContext } from '@librechat/client';
import {
  useDshPlugins,
  useDshMySessions,
  useDshConversationSession,
  useDshSessionPlugins,
  useDshSessionPluginsMutation,
  ENDPOINT_RUNTIME_MODE,
  type DshBoundPlugin,
  type DshPlugin,
} from '~/data-provider';
import store from '~/store';
import { Badge, StateBlock, truncate } from '~/components/DshAdmin/shared';

/**
 * 会话内插件面板（契约 4.2 / 4.3，A5）。
 *
 * 定位顺序：
 *  1. 用当前会话 conversationId 调 `/api/dsh/conversations/:cid/session` 取平台会话；
 *  2. 取不到（新会话 / 未映射）时退化为 `/api/dsh/sessions/mine`，由用户在“我的会话”里选择作用对象。
 *
 * 启停真实落到平台 bind 链（`/api/dsh/sessions/:sid/plugins` → 平台 `POST /v1/sessions/:sid/plugins`），
 * 不做纯前端假状态；主体身份由门户服务端从 JWT 注入，面板不传 principal。
 */
export default function SessionPluginsPanel() {
  const { showToast } = useToastContext();
  const convo = useRecoilValue(store.conversationByIndex(0));
  const conversationId = convo?.conversationId;
  const hasRealConvo = Boolean(conversationId) && conversationId !== Constants.NEW_CONVO;
  const isChatDirect =
    convo?.endpoint != null && ENDPOINT_RUNTIME_MODE[convo.endpoint] === 'chat';

  const pluginsQuery = useDshPlugins();
  const mineQuery = useDshMySessions();
  const conversationSessionQuery = useDshConversationSession(conversationId ?? undefined, hasRealConvo);
  const sessionPluginsMutation = useDshSessionPluginsMutation();

  const [fallbackSid, setFallbackSid] = useState<string | null>(null);

  const registry = useMemo(() => {
    const map = new Map<string, DshPlugin>();
    for (const plugin of pluginsQuery.data ?? []) {
      map.set(plugin.pluginId, plugin);
    }
    return map;
  }, [pluginsQuery.data]);

  const mineSessions = mineQuery.data ?? [];

  /** 优先会话映射；未命中则用“我的会话”选择器（默认第一项）。 */
  const mappedSessionId =
    hasRealConvo && conversationSessionQuery.data?.sessionId
      ? conversationSessionQuery.data.sessionId
      : null;
  const resolvedSessionId = mappedSessionId ?? fallbackSid ?? mineSessions[0]?.sessionId ?? null;
  const scopeSource: 'conversation' | 'mine' = mappedSessionId ? 'conversation' : 'mine';

  const sessionPluginsQuery = useDshSessionPlugins(resolvedSessionId, Boolean(resolvedSessionId));
  const bound = useMemo(() => sessionPluginsQuery.data ?? [], [sessionPluginsQuery.data]);

  const boundMap = useMemo(() => {
    const map = new Map<string, DshBoundPlugin>();
    for (const item of bound) {
      map.set(item.pluginId, item);
    }
    return map;
  }, [bound]);

  /** 展示行：注册表条目 ∪ 已绑定但不在注册表的条目。 */
  const rows = useMemo(() => {
    const list: Array<{ pluginId: string; name: string; kind?: DshPlugin['kind']; enabled: boolean }> = [];
    const seen = new Set<string>();
    for (const plugin of pluginsQuery.data ?? []) {
      seen.add(plugin.pluginId);
      const entry = boundMap.get(plugin.pluginId);
      list.push({
        pluginId: plugin.pluginId,
        name: plugin.name,
        kind: plugin.kind,
        enabled: entry?.enabled === true,
      });
    }
    for (const item of bound) {
      if (seen.has(item.pluginId)) continue;
      const plugin = registry.get(item.pluginId);
      list.push({
        pluginId: item.pluginId,
        name: plugin?.name ?? item.pluginId,
        kind: plugin?.kind,
        enabled: item.enabled === true,
      });
    }
    return list;
  }, [pluginsQuery.data, bound, boundMap, registry]);

  const onToggle = (pluginId: string, currentEnabled: boolean) => {
    if (!resolvedSessionId) {
      showToast({ status: 'warning', message: '尚未选择可操作的平台会话' });
      return;
    }
    const next: DshBoundPlugin[] = bound.map((item) =>
      item.pluginId === pluginId ? { ...item, enabled: !currentEnabled } : item,
    );
    if (!boundMap.has(pluginId)) {
      next.push({ pluginId, enabled: !currentEnabled, tools: [] });
    }
    sessionPluginsMutation.mutate(
      { sessionId: resolvedSessionId, plugins: next },
      {
        onSuccess: () => {
          showToast({ status: 'success', message: '会话插件绑定已更新' });
        },
        onError: (err) =>
          showToast({ status: 'error', message: err instanceof Error ? err.message : '绑定更新失败' }),
      },
    );
  };

  const scopeTitle =
    scopeSource === 'conversation'
      ? `当前会话：${truncate(convo?.title || conversationId || resolvedSessionId || '', 32)}`
      : '当前会话未映射平台会话，以下为我的会话';

  const mineOptions = mineSessions.map((session) => ({
    value: session.sessionId,
    label: session.title || session.sessionId,
  }));

  if (isChatDirect) {
    return (
      <div className="flex h-full min-h-0 flex-col p-3">
        <h2 className="text-text-primary text-sm font-semibold">会话插件</h2>
        <p className="text-text-secondary mt-2 text-xs">
          对话模式直连模型，不启用 DSH 能力（不含会话插件绑定）
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-border-light border-b px-3 py-2.5">
        <h2 className="text-text-primary text-sm font-semibold">会话插件</h2>
        <p className="text-text-secondary mt-0.5 text-xs">{scopeTitle}</p>
        {scopeSource === 'mine' && mineOptions.length > 0 ? (
          <select
            aria-label="选择我的会话"
            value={resolvedSessionId ?? ''}
            onChange={(e) => setFallbackSid(e.target.value)}
            className="border-border-control bg-surface-primary text-text-primary mt-2 w-full rounded-lg border px-2 py-1.5 text-xs"
          >
            {mineOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {truncate(option.label, 40)}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <StateBlock
          loading={sessionPluginsQuery.isLoading || pluginsQuery.isLoading}
          error={sessionPluginsQuery.error || pluginsQuery.error}
          empty={rows.length === 0}
          emptyText="当前会话无可绑定插件"
        >
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <li
                key={row.pluginId}
                className="bg-surface-secondary border-border-control flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-text-primary truncate text-sm font-medium">{row.name}</div>
                  <div className="text-text-secondary mt-0.5 flex items-center gap-1.5 text-xs">
                    <span className="font-mono">{row.pluginId}</span>
                    {row.kind ? <Badge tone={row.kind === 'mcp' ? 'amber' : 'gray'}>{row.kind}</Badge> : null}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={sessionPluginsMutation.isLoading || !resolvedSessionId}
                  onClick={() => onToggle(row.pluginId, row.enabled)}
                  className={`rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50 ${
                    row.enabled
                      ? 'text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400'
                      : 'text-text-secondary hover:bg-surface-tertiary'
                  }`}
                >
                  {row.enabled ? '已启用' : '已停用'}
                </button>
              </li>
            ))}
          </ul>
        </StateBlock>
      </div>
    </div>
  );
}
