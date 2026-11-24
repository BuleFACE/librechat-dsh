import { CheckCircle2 } from 'lucide-react';
import { EModelEndpoint } from 'librechat-data-provider';
import { useDshPresets, ENDPOINT_RUNTIME_MODE } from '~/data-provider';
import { useChatContext } from '~/Providers';
import { CustomMenuItem as MenuItem } from '../CustomMenu';
import { useModelSelectorContext } from '../ModelSelectorContext';

/**
 * 预设分区（契约 4.4）：数据源 `/api/dsh/presets`；选中后把会话模型置为对应
 * `modelId`（`dsh-preset-<presetId>`），落到自定义端点。预设别名同时经平台
 * `/v1/models` 出现在模型列表中，两处指向同一模型 id。
 *
 * 对话态（直连模型，绕过 DSH）下不展示预设，并置灰说明原因，避免出现假开关。
 */
export function PresetSection() {
  const { conversation } = useChatContext();
  const { mappedEndpoints, endpointsConfig, handleSelectModel, selectedValues } =
    useModelSelectorContext();
  const { data: presets } = useDshPresets();

  const currentMode = conversation?.endpoint
    ? ENDPOINT_RUNTIME_MODE[conversation.endpoint]
    : undefined;
  if (currentMode === 'chat') {
    return (
      <div className="text-text-secondary px-2 py-2 text-xs">
        对话模式直连模型，不启用 DSH 能力（不含 Agent 预设）
      </div>
    );
  }

  // 自定义端点在 endpointsConfig 里以 yaml 配置名为键，type 才是 custom；
  // 不能按 value === EModelEndpoint.custom 匹配。
  const customEndpoint = (mappedEndpoints ?? []).find(
    (endpoint) => endpointsConfig?.[endpoint.value]?.type === EModelEndpoint.custom,
  );
  const visiblePresets = (presets ?? []).filter((preset) => preset.enabled !== false);

  if (!customEndpoint || visiblePresets.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-0.5 py-1">
      <div className="text-text-secondary px-2 py-1 text-2xs font-medium uppercase tracking-wide">
        预设
      </div>
      {visiblePresets.map((preset) => {
        const isSelected = selectedValues.model === preset.modelId;
        return (
          <MenuItem
            key={preset.presetId}
            name={preset.modelId}
            value={preset.modelId}
            aria-selected={isSelected || undefined}
            onClick={() => handleSelectModel(customEndpoint, preset.modelId)}
            className="group flex w-full cursor-pointer items-center justify-between rounded-lg px-2 text-sm"
          >
            <div className="min-w-0 px-1 py-1">
              <div className="text-text-primary truncate">{preset.name}</div>
              {preset.description ? (
                <div className="text-text-secondary truncate text-xs">{preset.description}</div>
              ) : null}
            </div>
            {isSelected && (
              <CheckCircle2 className="text-text-primary size-4 shrink-0" aria-hidden="true" />
            )}
          </MenuItem>
        );
      })}
    </div>
  );
}

export default PresetSection;
