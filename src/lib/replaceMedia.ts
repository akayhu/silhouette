import type { MediaItem, OverlayClip, ProjectData, VideoClip } from './types';

/**
 * 替換片段的素材：位置、大小、濾鏡、遮罩、動畫、轉場都保留，只換畫面來源。
 * 和原素材綁在一起的東西（倒放、曲線變速、去掉背景音樂、防手震）換素材後不再成立，會清掉。
 * 回傳 null 代表不能換（找不到、換成音訊、或換成同一個）。
 */
export function replaceClipMedia(d: ProjectData, kind: 'clip' | 'overlay', id: string, next: MediaItem): ProjectData | null {
  if (next.kind === 'audio' || !next.url) return null;
  const item = (kind === 'overlay' ? d.overlays : d.clips).find((x) => x.id === id);
  if (!item || item.mediaId === next.id) return null;
  // 原本在時間軸上佔多長（秒）：換素材後盡量維持，才不會擠到後面的內容
  const length = (item.out - item.in) / (item.speed || 1);
  const available = next.kind === 'image' ? Infinity : next.duration;
  const speed = next.kind === 'image' ? 1 : item.speed || 1;
  const want = length * speed;
  let from = next.kind === 'image' ? 0 : Math.min(item.in, Math.max(0, available - want));
  const to = Math.min(from + want, available === Infinity ? from + want : available);
  if (!(to - from > 0.05)) from = 0;
  const patch = {
    mediaId: next.id,
    in: from,
    out: Math.max(from + 0.1, to),
    speed,
    // 這些都是依原素材算出來的
    reversed: undefined,
    curve: undefined,
    vocals: undefined,
    stab: undefined,
    keyframes: undefined,
  };
  const apply = <T extends VideoClip | OverlayClip>(x: T): T => (x.id === id ? { ...x, ...patch } : x);
  return kind === 'overlay' ? { ...d, overlays: d.overlays.map(apply) } : { ...d, clips: d.clips.map(apply) };
}
