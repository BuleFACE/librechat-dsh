import { useMemo, useState } from 'react';
import { useDshFourlibOverview } from '~/data-provider';
import { Badge, Card, DataTable, StateBlock, formatDateTime, truncate } from './shared';

const SCOPES = ['platform', 'assistant', 'user', 'project'] as const;
const RESOURCE_TYPES = ['memory', 'knowledge', 'rule', 'param'] as const;

const selectClass =
  'border-border-control bg-surface-primary text-text-secondary focus-visible:border-border-heavy h-9 rounded-lg border px-3 text-sm';

export default function FourlibPage() {
  const { data, isLoading, error } = useDshFourlibOverview();
  const [scope, setScope] = useState<string>('all');
  const [resourceType, setResourceType] = useState<string>('all');

  const resources = useMemo(() => {
    const list = data?.resources ?? [];
    return list.filter(
      (item) =>
        (scope === 'all' || item.scope === scope) &&
        (resourceType === 'all' || item.resourceType === resourceType),
    );
  }, [data, scope, resourceType]);

  return (
    <StateBlock loading={isLoading} error={error} empty={false}>
      <div className="flex flex-col gap-4 p-4">
        <Card
          title="四库作用域资源台账"
          description="platform / assistant / user / project 四作用域只读视图；写入仍走既有会话与网关链路"
          actions={
            <div className="flex items-center gap-2">
              <select className={selectClass} value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="all">全部作用域</option>
                {SCOPES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
              <select className={selectClass} value={resourceType} onChange={(e) => setResourceType(e.target.value)}>
                <option value="all">全部类型</option>
                {RESOURCE_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <DataTable
            columns={['资源类型', '作用域', '作用域 ID', '键', '标签', '值', '更新时间']}
            rows={resources.map((item) => [
              <Badge tone="gray">{item.resourceType}</Badge>,
              <Badge tone="amber">{item.scope}</Badge>,
              item.scopeId ?? <span className="text-text-secondary">—</span>,
              <span className="font-mono text-xs">{item.key}</span>,
              item.label ?? '—',
              truncate(item.value, 60),
              formatDateTime(item.updatedAt),
            ])}
          />
          {resources.length === 0 ? (
            <div className="text-text-secondary p-4 text-sm">未配置四库来源，或当前过滤条件下暂无资源</div>
          ) : null}
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="助手归属" description="assistant ∈ user">
            <DataTable
              columns={['助手 ID', '用户 ID']}
              rows={(data?.ownership.assistants ?? []).map((item) => [
                <span className="font-mono text-xs">{item.assistantId}</span>,
                <span className="font-mono text-xs">{item.userId}</span>,
              ])}
            />
            {(data?.ownership.assistants ?? []).length === 0 ? (
              <div className="text-text-secondary p-4 text-sm">暂无助手归属记录</div>
            ) : null}
          </Card>

          <Card title="项目归属" description="project ∈ user，可挂在助手之下">
            <DataTable
              columns={['项目 ID', '用户 ID', '助手 ID']}
              rows={(data?.ownership.projects ?? []).map((item) => [
                <span className="font-mono text-xs">{item.projectId}</span>,
                <span className="font-mono text-xs">{item.userId}</span>,
                item.assistantId ? <span className="font-mono text-xs">{item.assistantId}</span> : <span className="text-text-secondary">—</span>,
              ])}
            />
            {(data?.ownership.projects ?? []).length === 0 ? (
              <div className="text-text-secondary p-4 text-sm">暂无项目归属记录</div>
            ) : null}
          </Card>
        </div>
      </div>
    </StateBlock>
  );
}
