import { useState } from 'react';
import { useToastContext } from '@librechat/client';
import {
  useDshRuntimeStatus,
  useDshReleaseSessionMutation,
  type LocalHandleView,
  type RuntimeSession,
} from '~/data-provider';
import { Badge, Card, DataTable, JsonCell, StateBlock, formatDateTime, truncate } from './shared';

interface JoinedSession {
  sessionId: string;
  pod?: string;
  userId?: string;
  projectId?: string;
  status?: string;
  createdAt?: string;
  engineRef?: string;
  busy?: boolean;
  source: 'scheduler' | 'local' | 'both';
}

function StatTile({ label, value, tone }: { label: string; value: string | number; tone?: 'green' | 'amber' | 'red' | 'gray' }) {
  return (
    <div className="bg-surface-primary border-border-control rounded-lg border px-3 py-2.5">
      <div className="text-text-secondary text-xs">{label}</div>
      <div className="text-text-primary mt-1 flex items-center gap-2 text-lg font-semibold">
        {value}
        {tone ? <Badge tone={tone}>{tone === 'green' ? '正常' : tone}</Badge> : null}
      </div>
    </div>
  );
}

export default function RuntimePage() {
  const { data, isLoading, error } = useDshRuntimeStatus();
  const releaseMutation = useDshReleaseSessionMutation();
  const { showToast } = useToastContext();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const scheduler = data?.scheduler;
  const pool = scheduler?.pool;

  const joined: JoinedSession[] = (() => {
    const map = new Map<string, JoinedSession>();
    for (const handle of data?.localHandles ?? []) {
      map.set(handle.sessionId, {
        sessionId: handle.sessionId,
        userId: handle.userId,
        projectId: handle.projectId,
        status: handle.status,
        createdAt: handle.createdAt,
        engineRef: handle.engineRef,
        source: 'local',
      });
    }
    for (const session of scheduler?.sessions ?? []) {
      const prev = map.get(session.sessionId);
      map.set(session.sessionId, {
        ...prev,
        sessionId: session.sessionId,
        pod: session.pod,
        busy: session.busy,
        userId: session.userId ?? prev?.userId,
        source: prev ? 'both' : 'scheduler',
      });
    }
    return [...map.values()];
  })();

  const onRelease = (row: JoinedSession) => {
    const confirmed = window.confirm(`确认强制回收会话 ${row.sessionId}？将释放其调度器槽位并摘除本地登记。`);
    if (!confirmed) return;
    setPendingId(row.sessionId);
    releaseMutation.mutate(
      { sessionId: row.sessionId, reason: 'admin-panel-force-release' },
      {
        // CR-021：按三态分级呈现，禁止把 local-only / failed 弹成“已回收”成功提示。
        onSuccess: (data) => {
          if (data.outcome === 'released') {
            showToast({ status: 'success', message: `会话 ${row.sessionId} 已回收` });
          } else if (data.outcome === 'local-only') {
            showToast({
              status: 'warning',
              message: `会话 ${row.sessionId}：本地登记已摘除，调度器未确认释放，需人工核对`,
            });
          } else {
            showToast({
              status: 'error',
              message: `会话 ${row.sessionId} 回收失败：调度器拒绝释放（${data.scheduler.status}）`,
            });
          }
        },
        onError: (err) => showToast({ status: 'error', message: err instanceof Error ? err.message : '回收失败' }),
        onSettled: () => setPendingId(null),
      },
    );
  };

  return (
    <StateBlock loading={isLoading} error={error} empty={false}>
      <div className="flex flex-col gap-4 p-4">
        <Card title="容量概览" description="来自调度器实时状态（ready/active/busy/queued）；static 解析未接调度器时以下方降级说明为准">
          {scheduler && !scheduler.configured ? (
            <div className="text-text-secondary text-sm">{scheduler.degradedReason ?? '未配置调度器'}</div>
          ) : scheduler && !scheduler.reachable ? (
            <div className="text-text-destructive text-sm">
              调度器不可达：{scheduler.error ?? scheduler.degradedReason ?? '未知错误'}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile label="就绪 ready" value={pool?.ready ?? '—'} tone="green" />
              <StatTile label="占用 active" value={pool?.active ?? '—'} tone={pool?.active ? 'amber' : 'gray'} />
              <StatTile label="忙锁 busy" value={pool?.busy ?? '—'} />
              <StatTile label="排队 queued" value={pool?.queued ?? '—'} tone={pool?.queued ? 'red' : 'gray'} />
              <StatTile label="池范围 min–max" value={`${pool?.min ?? '—'}–${pool?.max ?? '—'}`} />
              <StatTile label="全局上限" value={pool?.globalMax ?? '—'} />
              <StatTile label="期望副本" value={pool?.desiredReplicas ?? '—'} />
              <StatTile label="扩缩容" value={pool?.autoscaler?.action ?? '—'} />
            </div>
          )}
          {pool?.autoscaler?.reason ? (
            <p className="text-text-secondary mt-3 text-xs">扩容原因：{pool.autoscaler.reason}</p>
          ) : null}
        </Card>

        <Card title="在线会话" description="调度器会话与本地登记句柄合并展示；“强制回收”为受控动作，回收调度器槽位并摘除本地登记">
          <DataTable
            columns={['会话 ID', '占用实例 / 引擎引用', '用户', '项目', '状态', '建立时间', '操作']}
            rows={joined.map((row) => [
              <span className="font-mono text-xs">{row.sessionId}</span>,
              truncate(row.pod ?? row.engineRef, 48),
              row.userId ?? '—',
              row.projectId ?? '—',
              row.status ? <Badge tone={row.busy ? 'amber' : 'gray'}>{row.status}</Badge> : row.busy ? <Badge tone="amber">忙锁</Badge> : '—',
              formatDateTime(row.createdAt),
              <button
                type="button"
                disabled={pendingId === row.sessionId || releaseMutation.isLoading}
                onClick={() => onRelease(row)}
                className="text-text-destructive hover:bg-status-error-subtle rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
              >
                {pendingId === row.sessionId ? '回收中…' : '强制回收'}
              </button>,
            ])}
          />
          {joined.length === 0 ? <div className="text-text-secondary p-4 text-sm">当前无在线会话</div> : null}
        </Card>

        <Card title="暖池实例" description="调度器在册实例及其归档状态">
          <DataTable
            columns={['Pod', '归档状态']}
            rows={(scheduler?.instances ?? []).map((instance) => [
              <span className="font-mono text-xs">{instance.pod}</span>,
              instance.archiveStatus ?? '—',
            ])}
          />
          {(scheduler?.instances ?? []).length === 0 ? <div className="text-text-secondary p-4 text-sm">暂无实例记录</div> : null}
        </Card>

        <Card title="调度器审计尾" description="最近的 allocate / release / busy / 扩缩容事件">
          <DataTable
            columns={['时间', '类型', '消息', '会话 ID', 'Pod', '明细']}
            rows={(scheduler?.audit ?? []).map((entry) => [
              formatDateTime(entry.ts),
              <Badge tone={entry.type === 'release' ? 'green' : entry.type === 'busy' ? 'amber' : 'gray'}>{entry.type}</Badge>,
              entry.message ?? '—',
              entry.sessionId ? <span className="font-mono text-xs">{entry.sessionId}</span> : '—',
              entry.pod ?? '—',
              <JsonCell value={entry.detail} />,
            ])}
          />
          {(scheduler?.audit ?? []).length === 0 ? <div className="text-text-secondary p-4 text-sm">暂无调度器事件</div> : null}
        </Card>
      </div>
    </StateBlock>
  );
}
