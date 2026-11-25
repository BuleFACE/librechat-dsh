import { useState } from 'react';
import { useDshAuditEvents } from '~/data-provider';
import { Card, DataTable, JsonCell, StateBlock, formatDateTime, truncate } from './shared';

interface FilterState {
  sessionId: string;
  action: string;
  actor: string;
  resourceType: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: FilterState = { sessionId: '', action: '', actor: '', resourceType: '', from: '', to: '' };

function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

const inputClass =
  'border-border-control bg-surface-primary text-text-primary placeholder:text-text-secondary focus-visible:border-border-heavy h-9 w-full rounded-lg border px-3 text-sm';

export default function AuditPage() {
  const [draft, setDraft] = useState<FilterState>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterState>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const { data, isLoading, error, isFetching } = useDshAuditEvents({
    sessionId: applied.sessionId || undefined,
    action: applied.action || undefined,
    actor: applied.actor || undefined,
    resourceType: applied.resourceType || undefined,
    from: toIso(applied.from),
    to: toIso(applied.to),
    page,
    pageSize,
  });

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const applyFilters = () => {
    setApplied(draft);
    setPage(1);
  };

  const resetFilters = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  return (
    <StateBlock loading={isLoading} error={error} empty={false}>
      <div className="flex flex-col gap-4 p-4">
        <Card title="审计检索" description="按会话 / 动作 / 操作人 / 资源类型 / 时间范围过滤；分页读取 platform-core 审计台账">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">会话 ID</span>
              <input
                className={inputClass}
                value={draft.sessionId}
                onChange={(e) => setDraft({ ...draft, sessionId: e.target.value })}
                placeholder="sessionId"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">动作</span>
              <input
                className={inputClass}
                value={draft.action}
                onChange={(e) => setDraft({ ...draft, action: e.target.value })}
                placeholder="session.open / scheduler.allocate …"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">操作人</span>
              <input
                className={inputClass}
                value={draft.actor}
                onChange={(e) => setDraft({ ...draft, actor: e.target.value })}
                placeholder="actor"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">资源类型</span>
              <input
                className={inputClass}
                value={draft.resourceType}
                onChange={(e) => setDraft({ ...draft, resourceType: e.target.value })}
                placeholder="session / memory …"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">开始时间</span>
              <input
                type="datetime-local"
                className={inputClass}
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-secondary text-xs">结束时间</span>
              <input
                type="datetime-local"
                className={inputClass}
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={applyFilters}
              className="bg-accent-primary text-white hover:bg-accent-primary/90 rounded-lg px-3 py-1.5 text-sm font-medium"
            >
              查询
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="border-border-control text-text-secondary hover:bg-surface-secondary rounded-lg border px-3 py-1.5 text-sm"
            >
              重置
            </button>
            {isFetching ? <span className="text-text-secondary text-xs">查询中…</span> : null}
          </div>
        </Card>

        <Card
          title="审计记录"
          description={`共 ${total} 条；第 ${page} / ${totalPages} 页`}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="border-border-control text-text-secondary hover:bg-surface-secondary rounded-lg border px-2.5 py-1 text-xs disabled:opacity-50"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="border-border-control text-text-secondary hover:bg-surface-secondary rounded-lg border px-2.5 py-1 text-xs disabled:opacity-50"
              >
                下一页
              </button>
            </div>
          }
        >
          <DataTable
            columns={['时间', '操作人', '作用域', '动作', '资源类型', '资源 ID', '会话 ID', '结果', '耗时 ms', '载荷']}
            rows={(data?.items ?? []).map((event) => [
              formatDateTime(event.ts),
              event.actor || '—',
              event.scope || '—',
              <span className="font-mono text-xs">{event.action}</span>,
              event.resourceType || '—',
              truncate(event.resourceId, 32),
              event.sessionId ? <span className="font-mono text-xs">{event.sessionId}</span> : '—',
              event.status === 'success' ? (
                <span className="text-status-success text-xs">成功</span>
              ) : (
                <span className="text-status-error text-xs">{event.status || '未知'}</span>
              ),
              event.latencyMs ?? '—',
              <JsonCell value={event.payload} />,
            ])}
          />
          {(data?.items ?? []).length === 0 ? (
            <div className="text-text-secondary p-4 text-sm">
              暂无审计记录。本地未启用审计库（audit.pg.enabled=false）时，事件仅留存内存环形缓冲，重启后清空；如有查询条件，请先放宽过滤。
            </div>
          ) : null}
        </Card>
      </div>
    </StateBlock>
  );
}
