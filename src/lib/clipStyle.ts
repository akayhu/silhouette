import { copyBeauty } from './beautyTools.ts';
/** 複製、貼上「屬性」：把一個片段的外觀（濾鏡、位置大小、美肌、去背、遮罩、動畫…）套到其他片段 */
import type { ClipBeauty, ProjectData } from './types';

export type StyleKind = 'clip' | 'overlay';
export interface CopiedStyle {
  kind: StyleKind;
  values: Record<string, unknown>;
}

/** 主軌和疊加軌共通的外觀欄位 */
const COMMON = ['filter', 'beauty', 'chroma', 'mask', 'anim', 'cutout', 'cutoutFix'] as const;
/** 位置大小：兩種片段的預設值不同，只在同種類之間貼 */
const SAME_KIND = { clip: ['transform', 'motion'], overlay: ['transform', 'blend', 'opacity'] } as const;

export const styleKeys = (from: StyleKind, to: StyleKind): string[] => [...COMMON, ...(from === to ? SAME_KIND[to] : [])];

export function copyStyle(d: ProjectData, item: { type: string; id: string }): CopiedStyle | null {
  const kind: StyleKind | null = item.type === 'clip' ? 'clip' : item.type === 'overlay' ? 'overlay' : null;
  if (!kind) return null;
  const source = (kind === 'clip' ? d.clips : d.overlays).find((c) => c.id === item.id) as unknown as Record<string, unknown> | undefined;
  if (!source) return null;
  const values: Record<string, unknown> = {};
  for (const key of [...COMMON, ...SAME_KIND[kind]]) if (source[key] !== undefined) values[key] = structuredClone(source[key]);
  return { kind, values };
}

/** 貼到目標片段：來源沒有的欄位會被清掉，貼完的外觀和來源一樣。回傳實際貼了幾個 */
export function pasteStyle(d: ProjectData, style: CopiedStyle, targets: { type: string; id: string }[]): { data: ProjectData; count: number } {
  const ids = { clip: new Set<string>(), overlay: new Set<string>() };
  for (const t of targets) if (t.type === 'clip' || t.type === 'overlay') ids[t.type].add(t.id);
  let count = 0;
  const apply = <T extends { id: string }>(list: T[], kind: StyleKind): T[] =>
    list.map((c) => {
      if (!ids[kind].has(c.id)) return c;
      count++;
      const next: Record<string, unknown> = { ...c };
      for (const key of styleKeys(style.kind, kind)) {
        if (style.values[key] === undefined) delete next[key];
        // 痘痘位置和取樣膚色是來源素材專屬的，不貼過去
        else if (key === 'beauty') next[key] = copyBeauty(structuredClone(style.values[key]) as ClipBeauty, (c as { beauty?: ClipBeauty }).beauty);
        else next[key] = structuredClone(style.values[key]);
      }
      return next as unknown as T;
    });
  return { data: { ...d, clips: apply(d.clips, 'clip'), overlays: apply(d.overlays, 'overlay') }, count };
}
