import { useEffect, useMemo, useState } from 'react';
import { Constants, EModelEndpoint } from 'librechat-data-provider';
import { useChatContext } from '~/Providers';
import { cn } from '~/utils';
import {
  ENDPOINT_RUNTIME_MODE,
  RUNTIME_DEFAULT_MODELS,
  RUNTIME_ENDPOINTS,
  RUNTIME_MODE_LABELS,
  useDshRuntimeMode,
  useDshRuntimeModeMutation,
  useDshRuntimeModeStatus,
  type RuntimeMode,
  type RuntimeProbe,
} from '~/data-provider';

/** 形态 ↔ 探活结果键位（chat 对应直连上游 direct）。 */
const PROBE_KEY: Record<RuntimeMode, 'local' | 'cloud' | 'direct'> = {
  local: 'local',
  cloud: 'cloud',
  chat: 'direct',
};

const MODE_ORDER: RuntimeMode[] = ['local', 'cloud', 'chat'];

const MODE_HINT: Partial<Record<RuntimeMode, string>> = {
  chat: '直连模型，不经 DSH',
};

function ProbeDot({ probe }: { probe?: RuntimeProbe }) {
  if (!probe) {
    return <span className="bg-surface-tertiary size-1.5 rounded-full" aria-hidden="true" />;
  }
  const tone = probe.up
    ? 'bg-status-success'
    : probe.configured
      ? 'bg-status-error'
      : 'bg-surface-tertiary';
  return (
    <span
      className={cn('size-1.5 rounded-full', tone)}
      aria-label={probe.up ? '可达' : '不可达'}
      title={probe.up ? '可达' : probe.reason || '不可达'}
      aria-hidden="true"
    />
  );
}

/**
 * 运行形态分段控件（local / cloud / chat），固定在输入框正上方。
 *
 * 语义：
 * - 切换只写入用户级默认形态（服务端持久化），仅对【新会话】生效；
 * - 已有会话的 endpoint 落库，不在此改写；在历史会话上点切换时给出中文提示；
 * - 对话态（chat）直连大模型，完全绕过 DSH：不起会话、不分配 Pod、不走引擎适配器。
 */
export default function RuntimeModeBar() {
  const { conversation, setConversation } = useChatContext();
  const { data: modeData } = useDshRuntimeMode();
  const { data: status, isError: statusError } = useDshRuntimeModeStatus();
  const mutation = useDshRuntimeModeMutation();

  const [notice, setNotice] = useState<string | null>(null);

  const persistedMode: RuntimeMode = modeData?.mode ?? 'local';

  const conversationId = conversation?.conversationId;
  const isNewConversation =
    !conversationId || conversationId === Constants.NEW_CONVO;

  /** 当前会话实际走向（按落库 endpoint 反查形态）；未命中 DSH/直连端点时为 undefined。 */
  const currentMode = conversation?.endpoint
    ? ENDPOINT_RUNTIME_MODE[conversation.endpoint]
    : undefined;

  const probes = useMemo(
    () => ({
      local: status?.local,
      cloud: status?.cloud,
      direct: status?.direct,
    }),
    [status],
  );

  const selectedProbe = probes[PROBE_KEY[persistedMode]];
  const selectedUnreachable =
    !!selectedProbe && selectedProbe.up === false;

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const handleSelect = (mode: RuntimeMode) => {
    if (mode === persistedMode || mutation.isLoading) {
      return;
    }

    // 已有会话：只改新会话默认，不改写当前会话走向。
    if (!isNewConversation && currentMode && currentMode !== mode) {
      mutation.mutate(mode, {
        onSuccess: () => {
          setNotice(`已设为新会话默认，本会话仍走 ${RUNTIME_MODE_LABELS[currentMode]}`);
        },
      });
      return;
    }

    mutation.mutate(mode, {
      onSuccess: () => {
        // 当前仍是空白新会话：把会话端点一并切到对应形态，避免首条消息走错默认端点。
        if (isNewConversation && conversation) {
          const endpoint = RUNTIME_ENDPOINTS[mode];
          setConversation({
            ...conversation,
            endpoint: endpoint as EModelEndpoint,
            model: RUNTIME_DEFAULT_MODELS[mode],
            agent_id: undefined,
            assistant_id: undefined,
          });
        }
      },
    });
  };

  return (
    <div className="flex flex-col gap-1.5 px-1 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="运行形态"
          className="bg-surface-tertiary inline-flex h-8 items-center gap-0.5 rounded-lg p-0.5 text-sm font-medium"
        >
          {MODE_ORDER.map((mode) => {
            const active = mode === persistedMode;
            const probe = probes[PROBE_KEY[mode]];
            return (
              <button
                key={mode}
                type="button"
                onClick={() => handleSelect(mode)}
                aria-pressed={active}
                title={MODE_HINT[mode]}
                className={cn(
                  'relative flex h-7 items-center gap-1.5 rounded-md px-2.5 transition-colors',
                  active
                    ? 'bg-surface-primary text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <ProbeDot probe={statusError ? undefined : probe} />
                <span>{RUNTIME_MODE_LABELS[mode]}</span>
              </button>
            );
          })}
        </div>

        {currentMode ? (
          <span className="text-text-secondary text-xs">
            本会话：{RUNTIME_MODE_LABELS[currentMode]}
          </span>
        ) : null}
      </div>

      {notice ? (
        <div className="text-text-secondary text-xs" role="status">
          {notice}
        </div>
      ) : null}

      {selectedUnreachable ? (
        <div className="text-status-error text-xs" role="alert">
          当前形态不可达：{selectedProbe?.reason || '上游无响应'}，消息可能发送失败，请切换到其他形态。
        </div>
      ) : null}
    </div>
  );
}
