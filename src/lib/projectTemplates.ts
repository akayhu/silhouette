/** 新增專案時可以選的起手範本：除了畫面比例，還會先放好背景和音樂波形 */
import { DEFAULT_VIZ } from './visualizer';
import type { Aspect, ProjectData, StickerItem } from './types';

export interface ProjectTemplate {
  id: string;
  name: string;
  sub: string;
  /** 選這個範本時建議的畫面比例（使用者之後還是能改） */
  aspect: Aspect;
  /** 要先放進專案的內容；沒有就是空白專案 */
  start?: (aspect: Aspect) => Partial<ProjectData>;
}

const viz = (id: string, style: 'bars' | 'mirror' | 'dots', y: number, scale: number, seconds: number): StickerItem => ({
  id,
  stickerId: `viz:${style}`,
  viz: { ...DEFAULT_VIZ, style, color: '#ffffff' },
  start: 0,
  end: seconds,
  x: 0.5,
  y,
  scale,
  rotation: 0,
  opacity: 1,
  animation: 'none',
});

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  { id: 'blank', name: '空白專案', sub: '從頭開始', aspect: '9:16' },
  {
    id: 'music',
    name: '音樂短片',
    sub: '深色漸層背景，下方一排跟著音樂跳的長條',
    aspect: '9:16',
    start: () => ({ backdrop: { style: 'gradient', color: '#1f1d2b', color2: '#5b2f7a' }, stickers: [viz('tpl-viz', 'bars', 0.84, 0.75, 60)] }),
  },
  {
    id: 'podcast',
    name: 'Podcast 影片',
    sub: '方形、深藍背景，中間上下對稱的波形',
    aspect: '1:1',
    start: () => ({ backdrop: { style: 'gradient', color: '#16171b', color2: '#2d3b55' }, stickers: [viz('tpl-viz', 'mirror', 0.5, 0.55, 120)] }),
  },
  {
    id: 'mv',
    name: '橫式音樂 MV',
    sub: '16:9、暗色背景，底部波形',
    aspect: '16:9',
    start: () => ({ backdrop: { style: 'solid', color: '#14151a' }, stickers: [viz('tpl-viz', 'bars', 0.88, 0.8, 90)] }),
  },
];

/** 把範本內容合進新專案的資料 */
export function applyTemplate(base: ProjectData, template: ProjectTemplate | undefined, aspect: Aspect): ProjectData {
  const extra = template?.start?.(aspect);
  return extra ? { ...base, ...extra, aspect } : base;
}
