import { memo } from 'react';

/**
 * DSH Agent 品牌图形标。
 *
 * 根节点携带 `.light` / `.dark` 类（见 client/index.html 首屏脚本），样式表
 * （client/src/style.css 的 `.brand-mark-*` 规则）据此在浅色绿标与深色蓝标之间
 * 切换；两个变体都留在 DOM 中，仅按主题显隐，切主题时无需等待图片重新拉取。
 *
 * 资产固定在 `/brand/` 目录，文件名与品牌规范（_probe/brand/brand-spec.md）一致；
 * 本组件只做引用，不改动品牌资产本身。
 */
function BrandMark({
  className,
  alt = 'DSH Agent',
}: {
  className?: string;
  alt?: string;
}) {
  return (
    <>
      <img
        src="/brand/logo-light.svg"
        alt={alt}
        className={`brand-mark-light ${className ?? ''}`}
      />
      <img
        src="/brand/logo-dark.svg"
        alt=""
        aria-hidden="true"
        className={`brand-mark-dark ${className ?? ''}`}
      />
    </>
  );
}

export default memo(BrandMark);
