import { useState } from 'react';
import { useToastContext } from '@librechat/client';
import {
  useDshMcpBinds,
  useDshMainTokens,
  useDshDerivedTokens,
  useDshRevokeMainMutation,
  useDshRevokeDerivedMutation,
} from '~/data-provider';
import { Badge, Card, DataTable, JsonCell, StateBlock, formatDateTime, truncate } from './shared';

export default function McpPage() {
  const bindsQuery = useDshMcpBinds();
  const mainQuery = useDshMainTokens();
  const derivedQuery = useDshDerivedTokens();
  const revokeMain = useDshRevokeMainMutation();
  const revokeDerived = useDshRevokeDerivedMutation();
  const { showToast } = useToastContext();

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pendingMain, setPendingMain] = useState<string | null>(null);
  const [pendingDerived, setPendingDerived] = useState<string | null>(null);

  const toggle = (sessionId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  };

  const onRevokeMain = (tokenId: string) => {
    if (!window.confirm(`确认吊销主令牌 ${tokenId}？其联动派生令牌将立即失效。`)) return;
    setPendingMain(tokenId);
    revokeMain.mutate(tokenId, {
      onSuccess: () => showToast({ status: 'success', message: `主令牌 ${tokenId} 已吊销` }),
      onError: (err) => showToast({ status: 'error', message: err instanceof Error ? err.message : '吊销失败' }),
      onSettled: () => setPendingMain(null),
    });
  };

  const onRevokeDerived = (tokenId: string) => {
    if (!window.confirm(`确认吊销派生令牌 ${tokenId}？`)) return;
    setPendingDerived(tokenId);
    revokeDerived.mutate(tokenId, {
      onSuccess: () => showToast({ status: 'success', message: `派生令牌 ${tokenId} 已吊销` }),
      onError: (err) => showToast({ status: 'error', message: err instanceof Error ? err.message : '吊销失败' }),
      onSettled: () => setPendingDerived(null),
    });
  };

  const loading = bindsQuery.isLoading || mainQuery.isLoading || derivedQuery.isLoading;
  const error = bindsQuery.error ?? mainQuery.error ?? derivedQuery.error;
  const binds = bindsQuery.data?.binds ?? [];
  const mainTokens = mainQuery.data?.tokens ?? [];
  const derivedTokens = derivedQuery.data?.tokens ?? [];

  return (
    <StateBlock loading={loading} error={error} empty={false}>
      <div className="flex flex-col gap-4 p-4">
        <Card title="会话插件绑定" description="复用既有 self-built bind 链；台账只存令牌标识与引用，不含明文">
          <DataTable
            columns={['会话 ID', '主体', '片段代次', '绑定时间', '插件数', '插件明细']}
            rows={binds.flatMap((record) => {
              const pluginSummary = record.plugins
                .map((plugin) => `${plugin.pluginId}@${truncate(plugin.server, 24)}`)
                .join('，');
              const rows = [
                [
                  <button
                    type="button"
                    className="text-accent-primary font-mono text-xs hover:underline"
                    onClick={() => toggle(record.sessionId)}
                  >
                    {record.sessionId}
                  </button>,
                  truncate(record.principal, 32),
                  `v${record.patchGeneration}`,
                  formatDateTime(record.boundAt),
                  record.plugins.length,
                  truncate(pluginSummary, 60),
                ],
              ];
              if (expanded.has(record.sessionId)) {
                rows.push([
                  '',
                  '',
                  '',
                  '',
                  '',
                  <div className="flex flex-col gap-2">
                    {record.plugins.map((plugin) => (
                      <div key={plugin.pluginId} className="bg-surface-primary border-border-control rounded-lg border p-2 text-xs">
                        <div className="text-text-primary font-medium">{plugin.pluginId}</div>
                        <div className="text-text-secondary font-mono">{plugin.server}</div>
                        <div className="text-text-secondary">令牌引用：{plugin.tokenRef}</div>
                        <div className="text-text-secondary">令牌标识：{plugin.tokenId}</div>
                        <div className="text-text-secondary">
                          工具：{plugin.allowedTools.join(', ') || '—'}
                        </div>
                        <div className="text-text-secondary">
                          策略：{plugin.lazy ? '懒加载' : '常驻'} · 超时 {plugin.timeout}ms
                        </div>
                      </div>
                    ))}
                  </div>,
                ]);
              }
              return rows;
            })}
          />
          {binds.length === 0 ? (
            <div className="text-text-secondary p-4 text-sm">暂无插件 / 会话绑定；当前会话尚未绑定任何 MCP 插件</div>
          ) : null}
        </Card>

        <Card title="主令牌台账" description="不含明文 / hash / salt；吊销为受控动作">
          <DataTable
            columns={['令牌 ID', '用户', '签发时间', '最近使用', '吊销时间', '操作']}
            rows={mainTokens.map((token) => [
              <span className="font-mono text-xs">{token.tokenId}</span>,
              token.userId,
              formatDateTime(token.createdAt),
              formatDateTime(token.lastUsedAt),
              token.revokedAt ? (
                <Badge tone="red">{formatDateTime(token.revokedAt)}</Badge>
              ) : (
                <Badge tone="green">有效</Badge>
              ),
              token.revokedAt ? (
                <span className="text-text-secondary text-xs">已吊销</span>
              ) : (
                <button
                  type="button"
                  disabled={pendingMain === token.tokenId || revokeMain.isLoading}
                  onClick={() => onRevokeMain(token.tokenId)}
                  className="text-text-destructive hover:bg-status-error-subtle rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
                >
                  {pendingMain === token.tokenId ? '吊销中…' : '吊销'}
                </button>
              ),
            ])}
          />
          {mainTokens.length === 0 ? <div className="text-text-secondary p-4 text-sm">暂无主令牌</div> : null}
        </Card>

        <Card title="派生令牌台账" description="按主令牌 + 插件 + 会话派生，TTL 跟会话">
          <DataTable
            columns={['派生令牌 ID', '主令牌 ID', '用户', '插件', '会话', '服务端', '允许工具', '签发', '过期', '吊销', '操作']}
            rows={derivedTokens.map((token) => [
              <span className="font-mono text-xs">{token.tokenId}</span>,
              <span className="font-mono text-xs">{token.mainTokenId}</span>,
              token.userId,
              token.pluginId || '—',
              token.sessionId || '—',
              truncate(token.server, 24),
              <JsonCell value={token.allowedTools} />,
              formatDateTime(token.createdAt),
              formatDateTime(token.expiresAt),
              token.revokedAt ? (
                <Badge tone="red">{formatDateTime(token.revokedAt)}</Badge>
              ) : (
                <Badge tone="green">有效</Badge>
              ),
              token.revokedAt ? (
                <span className="text-text-secondary text-xs">已吊销</span>
              ) : (
                <button
                  type="button"
                  disabled={pendingDerived === token.tokenId || revokeDerived.isLoading}
                  onClick={() => onRevokeDerived(token.tokenId)}
                  className="text-text-destructive hover:bg-status-error-subtle rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
                >
                  {pendingDerived === token.tokenId ? '吊销中…' : '吊销'}
                </button>
              ),
            ])}
          />
          {derivedTokens.length === 0 ? <div className="text-text-secondary p-4 text-sm">暂无派生令牌</div> : null}
        </Card>
      </div>
    </StateBlock>
  );
}
