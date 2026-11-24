import { useRecoilValue } from 'recoil';
import { Download, FolderOpen, Archive } from 'lucide-react';
import { Constants, getTokenHeader } from 'librechat-data-provider';
import { useToastContext } from '@librechat/client';
import {
  ENDPOINT_RUNTIME_MODE,
  useDshWorkspaceArtifacts,
  workspaceArtifactUrl,
  type DshWorkspaceArtifact,
} from '~/data-provider';
import store from '~/store';
import { StateBlock, truncate } from '~/components/DshAdmin/shared';

/**
 * 会话内「文件」面板：列出当前会话在平台侧归档的产物（out/ 文件），
 * 支持单文件下载与整包 ZIP 下载。
 *
 * - 清单与字节一律走门户 `/api/dsh/workspace/*` 代理，不拼 MinIO / 对象存储直链；
 * - 会话归属由服务端按 JWT 校验（conversation → session 映射 + 我的会话回查），面板不传 sid；
 * - 对话态（直连模型）不启用 DSH 能力，产物面板置灰说明。
 */

function formatSize(bytes?: number): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(1)} ${units[index]}`;
}

function extOf(relPath: string): string {
  const base = relPath.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toUpperCase() : 'FILE';
}

function basenameOf(relPath: string): string {
  return relPath.split('/').pop() ?? relPath;
}

/** 经门户代理下载（带 JWT），blob 落本地后触发浏览器保存。 */
async function downloadArtifact(url: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = {};
  const auth = getTokenHeader();
  if (auth) {
    headers.authorization = auth;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let message = `下载失败（HTTP ${res.status}）`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? message;
    } catch {
      /* 保留默认文案 */
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition');
  const match = disposition?.match(/filename\*=UTF-8''([^;]+)/);
  const name = match ? decodeURIComponent(match[1]) : fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export default function WorkspaceFilesPanel() {
  const { showToast } = useToastContext();
  const convo = useRecoilValue(store.conversationByIndex(0));
  const conversationId = convo?.conversationId;
  const hasRealConvo = Boolean(conversationId) && conversationId !== Constants.NEW_CONVO;
  const isChatDirect =
    convo?.endpoint != null && ENDPOINT_RUNTIME_MODE[convo.endpoint] === 'chat';

  const artifactsQuery = useDshWorkspaceArtifacts(conversationId ?? undefined, hasRealConvo);
  const artifacts = artifactsQuery.data?.artifacts ?? [];

  const onDownloadOne = async (artifact: DshWorkspaceArtifact) => {
    if (!conversationId) return;
    try {
      await downloadArtifact(
        workspaceArtifactUrl(conversationId, artifact.checksum),
        basenameOf(artifact.relPath),
      );
    } catch (error) {
      showToast({ status: 'error', message: error instanceof Error ? error.message : '单文件下载失败' });
    }
  };

  const onDownloadZip = async () => {
    if (!conversationId || artifacts.length === 0) return;
    try {
      await downloadArtifact(workspaceArtifactUrl(conversationId), `${conversationId}-产物.zip`);
    } catch (error) {
      showToast({ status: 'error', message: error instanceof Error ? error.message : '整包下载失败' });
    }
  };

  if (isChatDirect) {
    return (
      <div className="flex h-full min-h-0 flex-col p-3">
        <h2 className="text-text-primary text-sm font-semibold">文件</h2>
        <p className="text-text-secondary mt-2 text-xs">
          对话模式直连模型，不启用 DSH 能力（不含工作区产物）
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-border-light border-b px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-text-primary text-sm font-semibold">文件</h2>
            <p className="text-text-secondary mt-0.5 text-xs">
              {hasRealConvo
                ? truncate(convo?.title || conversationId || '', 32)
                : '新会话暂无平台会话，产物将在会话产生后列出'}
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={artifacts.length === 0 || artifactsQuery.isLoading}
            className="border-border-control text-text-secondary inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium disabled:opacity-50"
            title="打包下载本会话全部产物（ZIP）"
          >
            <Archive className="size-3.5" />
            整包下载
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <StateBlock
          loading={artifactsQuery.isLoading}
          error={artifactsQuery.error}
          empty={artifacts.length === 0}
          emptyText="本会话暂无产物"
        >
          <ul className="flex flex-col gap-2">
            {artifacts.map((artifact) => (
              <li
                key={artifact.checksum}
                className="bg-surface-secondary border-border-control flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-text-primary flex items-center gap-1.5 truncate text-sm font-medium">
                    <FolderOpen className="text-text-secondary size-3.5 shrink-0" />
                    <span className="truncate">{basenameOf(artifact.relPath)}</span>
                  </div>
                  <div className="text-text-secondary mt-0.5 flex items-center gap-2 text-xs">
                    <span>{formatSize(artifact.size)}</span>
                    <span className="rounded bg-surface-tertiary px-1.5 py-0.5">{extOf(artifact.relPath)}</span>
                    <span>时间：—</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDownloadOne(artifact)}
                  className="text-text-secondary hover:bg-surface-tertiary inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium"
                  title="下载该文件"
                >
                  <Download className="size-3.5" />
                  下载
                </button>
              </li>
            ))}
          </ul>
        </StateBlock>
      </div>
    </div>
  );
}
