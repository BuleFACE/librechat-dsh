import { useState } from 'react';
import { useToastContext } from '@librechat/client';
import {
  useDshRuntimeStatus,
  useDshReleaseSessionMutation,
  type LocalHandleView,
  type RuntimeSession,
  type RuntimeSnapshot,
} from '~/data-provider';
import { Badge, Card, DataTable, JsonCell, StateBlock, formatDateTime, truncate } from './shared';

/**
 * B27-I08 后端契约的附加发布信息（imageTags / builds）。
 * data-provider 在本 issue 白名单外，`RuntimeSnapshot` 尚未收录这两个字段；
 * 故在页面内做窄类型断言读取，不改动 `~/data-provider` 类型层（取舍说明见 PR 描述）。
 */
interface ReleaseImageTags {
  'platform-core': string | null;
  'engine-bridge': string | null;
  portal: string | null;
}

interface ReleaseBuilds {
  gitSha: string;
}

interface ReleaseInfo {
  imageTags: ReleaseImageTags | null;
  builds: ReleaseBuilds | null;
  /** 可选：快照上次同步时间（ISO 字符串）；上游未下发时展示“—”。 */
  updatedAt?: string | null;
}

type RuntimeReleaseView = RuntimeSnapshot & ReleaseInfo;

const RELEASE_COMPONENTS: Array<{ key: keyof ReleaseImageTags; label: string }> = [
  { key: 'platform-core', label: '平台核心 platform-core' },
  { key: 'engine-bridge', label: '引擎桥 engine-bridge' },
  { key: 'portal', label: '门户 portal' },
];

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

/** 版本信息瓦片：取不到值时红字 + 红 Badge 展示“未知”，不抛错、不白屏。 */
function VersionTile({
  label,
  value,
  missing,
  title,
}: {
  label: string;
  value: string;
  missing: boolean;
  title?: string;
}) {
  return (
    <div className="bg-surface-primary border-border-control rounded-lg border px-3 py-2.5">
      <div className="text-text-secondary text-xs">{label}</div>
      <div className="mt-1 flex items-center gap-2 text-lg font-semibold" title={title}>
        <span className={missing ? 'text-text-destructive' : 'text-text-primary'}>{value}</span>
        {missing ? <Badge tone="red">未知</Badge> : null}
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

  // 窄断言读取 B27-I08 附加字段；data-provider 类型层未收录，页面内兜底为 null/未知。
  const release = data as RuntimeReleaseView | undefined;
  const imageTags = release?.imageTags ?? null;
  const builds = release?.builds ?? null;
  const gitSha = builds?.gitSha?.trim() || null;
  const gitShaShort = gitSha ? gitSha.slice(0, 7) : null;
  const tagEntries = RELEASE_COMPONENTS.map(({ key, label }) => ({
    key,
    label,
    tag: imageTags?.[key]?.trim() || null,
  }));
  const tagsMissing = tagEntries.some((entry) => !entry.tag);
  const shaMissing = !gitSha;
  const releaseUnavailable = imageTags === null && builds === null;
  let releaseWarning: string | null = null;
  if (releaseUnavailable) {
    releaseWarning =
      '版本信息不可用：接口未返回 imageTags / builds（上游读取失败已在后端降级为 null）。';
  } else if (tagsMissing || shaMissing) {
    releaseWarning =
      '部分版本信息缺失：标红项为“未知”，请核对发布清单或 Deployment 镜像与构建环境变量。';
  }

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
        <Card
          title="运行时版本"
          description="三组件当前镜像 tag 与构建号（B27-I08 发布信息汇总）；字段取不到时显示“未知”，不影响其余台账"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tagEntries.map((entry) => (
              <VersionTile
                key={entry.key}
                label={entry.label}
                value={entry.tag ?? '未知'}
                missing={!entry.tag}
                title={entry.tag ?? undefined}
              />
            ))}
            <VersionTile
              label="构建号 gitSha"
              value={gitShaShort ?? '未知'}
              missing={shaMissing}
              title={gitSha ?? undefined}
            />
            <div className="bg-surface-primary border-border-control rounded-lg border px-3 py-2.5">
              <div className="text-text-secondary text-xs">上次同步时间</div>
              <div className="text-text-primary mt-1 text-lg font-semibold">
                {formatDateTime(release?.updatedAt)}
              </div>
            </div>
          </div>
          {releaseWarning ? (
            <p className="text-text-destructive mt-3 text-xs">{releaseWarning}</p>
          ) : null}
        </Card>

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
                className="text-text-destructive hover:bg-rose-500/10 rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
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
