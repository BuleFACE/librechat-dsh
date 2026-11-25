import type { ReactNode } from 'react';

/** 管理页通用展示件：样式与门户既有 Tailwind 主题令牌对齐，不含外网资源。 */

export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function truncate(value: string | undefined | null, max = 80): string {
  if (value === undefined || value === null || value === '') return '—';
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function Badge({ tone, children }: { tone: 'green' | 'red' | 'gray' | 'amber'; children: ReactNode }) {
  const toneClass = {
    green: 'border-status-success-border bg-status-success-subtle text-status-success',
    red: 'border-status-error-border bg-status-error-subtle text-status-error',
    gray: 'bg-surface-tertiary text-text-secondary',
    amber: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
  }[tone];
  return (
    <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${toneClass}`}>
      {children}
    </span>
  );
}

export function Card({
  title,
  description,
  children,
  actions,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="bg-surface-secondary border-border-control rounded-xl border">
      <header className="border-border-light flex items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-text-primary text-sm font-semibold">{title}</h2>
          {description ? <p className="text-text-secondary mt-0.5 text-xs">{description}</p> : null}
        </div>
        {actions}
      </header>
      <div className="overflow-x-auto p-4">{children}</div>
    </section>
  );
}

export function StateBlock({
  loading,
  error,
  empty,
  emptyText = '暂无数据',
  children,
}: {
  loading: boolean;
  error: unknown;
  empty: boolean;
  emptyText?: string;
  children: ReactNode;
}) {
  if (loading) {
    return <div className="text-text-secondary p-6 text-sm">加载中…</div>;
  }
  if (error) {
    return (
      <div className="text-text-destructive p-6 text-sm">
        加载失败：{error instanceof Error ? error.message : String(error)}
      </div>
    );
  }
  if (empty) {
    return <div className="text-text-secondary p-6 text-sm">{emptyText}</div>;
  }
  return <>{children}</>;
}

export function DataTable({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-border-light bg-surface-primary text-text-secondary text-2xs border-b">
          {columns.map((column) => (
            <th key={column} className="py-2 pe-3 text-start font-medium tracking-wide uppercase">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index} className="border-border-light hover:bg-surface-secondary border-b last:border-0">
            {row.map((cell, cellIndex) => (
              <td key={cellIndex} className="text-text-primary py-2 pe-3 align-top">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function JsonCell({ value }: { value: unknown }) {
  if (value === undefined || value === null) return <span className="text-text-secondary">—</span>;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return <span className="text-text-secondary font-mono text-xs break-all">{truncate(text, 120)}</span>;
}
