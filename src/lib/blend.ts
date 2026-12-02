/** 疊加片段的混合模式：用畫布的合成方式，預覽和匯出畫出來一樣 */
export type BlendMode = 'screen' | 'multiply' | 'overlay' | 'lighter' | 'soft-light' | 'lighten' | 'darken' | 'difference';

export const BLEND_MODES: { id: BlendMode; label: string; hint: string }[] = [
  { id: 'screen', label: '濾色', hint: '黑色變透明、亮的地方疊上去，適合光暈、火花、粒子、漏光素材。' },
  { id: 'lighter', label: '加亮', hint: '顏色直接相加，比濾色更亮更強烈，適合光線、爆炸、閃光。' },
  { id: 'multiply', label: '正片疊底', hint: '白色變透明、暗的地方壓上去，適合紙張紋理、陰影、手繪線條。' },
  { id: 'overlay', label: '覆蓋', hint: '增強下層的明暗對比，適合質感紋理和調色。' },
  { id: 'soft-light', label: '柔光', hint: '輕柔地疊上顏色和光影，比覆蓋溫和。' },
  { id: 'lighten', label: '變亮', hint: '每個位置取兩層中比較亮的那個。' },
  { id: 'darken', label: '變暗', hint: '每個位置取兩層中比較暗的那個。' },
  { id: 'difference', label: '差異', hint: '兩層相減，做出反相、負片般的特殊效果。' },
];

/** 專案檔或舊資料裡不認得的值一律當成正常 */
export const blendOf = (v: unknown): BlendMode | undefined => (BLEND_MODES.some((b) => b.id === v) ? (v as BlendMode) : undefined);
