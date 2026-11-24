import { useMemo, useState } from 'react';
import { useToastContext } from '@librechat/client';
import {
  useDshPlugins,
  useDshMySessions,
  useDshPluginStateMutation,
  type DshPlugin,
} from '~/data-provider';
import { useAuthContext } from '~/hooks';
import BrandMark from '~/components/Nav/BrandMark';
import { Badge, Card, DataTable, StateBlock, truncate } from '~/components/DshAdmin/shared';

const KIND_LABEL: Record<DshPlugin['kind'], string> = {
  'dsh-plugin': 'DSH 插件',
  mcp: 'MCP',
};

/**
 * 全局插件页（契约 4.2 / 4.3，普通用户可进）。
 * 列表数据来自 `/api/dsh/plugins`；全局启停仅 ADMIN 可见可点，服务端二次守卫。
 * “我的会话绑定”概览来自 `/api/dsh/sessions/mine`，仅用于展示，不做越权操作。
 */
export default function PluginsPage() {
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const pluginsQuery = useDshPlugins();
  const sessionsQuery = useDshMySessions();
  const stateMutation = useDshPluginStateMutation();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  /** pluginId → 当前用户会话中绑定（enabled）的会话数。 */
  const boundCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const session of sessionsQuery.data ?? []) {
      for (const bound of session.plugins ?? []) {
        if (!bound.enabled) continue;
        map.set(bound.pluginId, (map.get(bound.pluginId) ?? 0) + 1);
      }
    }
    return map;
  }, [sessionsQuery.data]);

  const onToggleGlobal = (plugin: DshPlugin) => {
    const next = !plugin.globallyEnabled;
    setPendingId(plugin.pluginId);
    stateMutation.mutate(
      { pluginId: plugin.pluginId, globallyEnabled: next },
      {
        onSuccess: () => {
          showToast({ status: 'success', message: `插件「${plugin.name}」已${next ? '全局启用' : '全局停用'}` });
        },
        onError: (err) =>
          showToast({ status: 'error', message: err instanceof Error ? err.message : '操作失败' }),
        onSettled: () => setPendingId(null),
      },
    );
  };

  const plugins = pluginsQuery.data ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="border-border-light border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-6 object-contain" />
          <h1 className="text-text-primary text-base font-semibold">插件</h1>
        </div>
        <p className="text-text-secondary mt-0.5 text-xs">
          DSH 插件与 MCP 工具注册表；全局启停仅管理员可操作，会话内绑定在对话侧栏面板调整。
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <StateBlock
          loading={pluginsQuery.isLoading}
          error={pluginsQuery.error}
          empty={plugins.length === 0}
          emptyText="暂无插件条目"
        >
          <Card
            title="插件注册表"
            description="名称 / 版本 / 能力 / 来源 / 全局状态 / 当前用户会话绑定概览，均来自平台接口"
          >
            <DataTable
              columns={['名称', '版本', '能力', '来源', '全局状态', '我的会话绑定', '操作']}
              rows={plugins.map((plugin) => [
                <div>
                  <div className="text-text-primary font-medium">{plugin.name}</div>
                  {plugin.description ? (
                    <div className="text-text-secondary mt-0.5 text-xs">{truncate(plugin.description, 60)}</div>
                  ) : null}
                </div>,
                plugin.version ?? '—',
                <span className="text-text-secondary text-xs">{(plugin.capabilities ?? []).join('、') || '—'}</span>,
                <Badge tone={plugin.kind === 'mcp' ? 'amber' : 'gray'}>
                  {KIND_LABEL[plugin.kind] ?? plugin.kind}
                </Badge>,
                plugin.globallyEnabled ? <Badge tone="green">已启用</Badge> : <Badge tone="red">已停用</Badge>,
                `${boundCount.get(plugin.pluginId) ?? 0} 个会话`,
                isAdmin ? (
                  <button
                    type="button"
                    disabled={pendingId === plugin.pluginId || stateMutation.isLoading}
                    onClick={() => onToggleGlobal(plugin)}
                    className={`rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50 ${
                      plugin.globallyEnabled
                        ? 'text-text-destructive hover:bg-rose-500/10'
                        : 'text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400'
                    }`}
                  >
                    {pendingId === plugin.pluginId ? '提交中…' : plugin.globallyEnabled ? '全局停用' : '全局启用'}
                  </button>
                ) : (
                  <span className="text-text-secondary text-xs">仅管理员可操作</span>
                ),
              ])}
            />
          </Card>
        </StateBlock>
      </div>
    </div>
  );
}
