/** 複製、貼上、重複、插入定格：時間軸項目的搬移規則（純資料運算） */
import { uid } from './format';
import { regroupCopies } from './clipGroup.ts';
import { clipLength, freeOverlayLane, isLocked, layoutMain, mainDuration, MIN_CLIP, splitMainAt, strip, trackOf } from './timeline';
import type { AudioClip, Caption, OverlayClip, ProjectData, StickerItem, VideoClip } from './types';

export type Selected = { type: 'clip' | 'audio' | 'caption' | 'sticker' | 'overlay' | 'marker'; id: string };

export interface Copied {
  clips: VideoClip[];
  audio: AudioClip[];
  captions: Caption[];
  stickers: StickerItem[];
  overlays: OverlayClip[];
}

const empty = (c: Copied) => !c.clips.length && !c.audio.length && !c.captions.length && !c.stickers.length && !c.overlays.length;

/** 取出選取的項目（主軌依時間順序） */
export function copyItems(d: ProjectData, selected: Selected[]): Copied | null {
  const ids = new Set(selected.map((s) => s.id));
  const out: Copied = {
    clips: layoutMain(d.clips).filter((c) => ids.has(c.id)).map(strip),
    audio: d.audio.filter((a) => ids.has(a.id)),
    captions: d.captions.filter((c) => ids.has(c.id)),
    stickers: d.stickers.filter((s) => ids.has(s.id)),
    overlays: d.overlays.filter((o) => ids.has(o.id)),
  };
  return empty(out) ? null : out;
}

/**
 * 在主軌第 index 個位置插入片段，插入點之後的字幕、聲音、貼紙、疊加一起往後移，保持和畫面對齊。
 * 鎖定的軌道不動。
 */
export function insertMainClips(d: ProjectData, index: number, clips: VideoClip[]): ProjectData {
  const at = layoutMain(d.clips)[index]?.start ?? mainDuration(d.clips);
  const next = [...d.clips];
  next.splice(index, 0, ...clips);
  const delta = mainDuration(next) - mainDuration(d.clips);
  const after = (t: number) => t >= at - 0.001;
  return {
    ...d,
    clips: next,
    captions: d.captions.map((c) =>
      after(c.start) && !isLocked(d, trackOf({ type: 'caption', id: c.id }, d))
        ? { ...c, start: c.start + delta, end: c.end + delta, words: c.words?.map((w) => ({ ...w, start: w.start + delta, end: w.end + delta })) }
        : c,
    ),
    audio: d.audio.map((a) => (after(a.start) && !isLocked(d, trackOf({ type: 'audio', id: a.id }, d)) ? { ...a, start: a.start + delta } : a)),
    stickers: isLocked(d, 'sticker') ? d.stickers : d.stickers.map((s) => (after(s.start) ? { ...s, start: s.start + delta, end: s.end + delta } : s)),
    overlays: isLocked(d, 'overlay') ? d.overlays : d.overlays.map((o) => (after(o.start) ? { ...o, start: o.start + delta } : o)),
  };
}

/** 播放頭在某段中間就插在它後面，剛好在開頭就插在它前面，超過結尾就接在最後 */
function insertIndex(d: ProjectData, t: number) {
  const hit = layoutMain(d.clips).find((c) => t < c.end - 0.001);
  if (!hit) return d.clips.length;
  return t - hit.start < 0.05 ? hit.index : hit.index + 1;
}

const startOf = (c: Copied) => Math.min(...[...c.audio, ...c.captions, ...c.stickers, ...c.overlays].map((x) => x.start));

/**
 * 貼上：主軌片段插在 index（或播放頭）位置，其他項目以最早那個對齊 at，彼此的相對位置不變。
 * 鎖定軌道上的項目略過。回傳新資料和貼上的項目（用來選取）。
 */
export function pasteItems(d: ProjectData, copied: Copied, at: number, index?: number): { data: ProjectData; pasted: Selected[] } {
  const pasted: Selected[] = [];
  let data = d;
  if (copied.clips.length && !isLocked(d, 'main')) {
    const regrouped = regroupCopies(copied.clips.map((c) => ({ ...c, id: uid(), transition: undefined })), d.groupNames);
    const clips = regrouped.clips;
    data = insertMainClips(data, index ?? insertIndex(data, at), clips);
    if (Object.keys(regrouped.names).length) data = { ...data, groupNames: { ...data.groupNames, ...regrouped.names } };
    pasted.push(...clips.map((c) => ({ type: 'clip' as const, id: c.id })));
  }
  const offset = Number.isFinite(startOf(copied)) ? at - startOf(copied) : 0;
  const open = (type: 'audio' | 'caption' | 'sticker' | 'overlay', id: string) => !isLocked(d, trackOf({ type, id }, d));
  for (const a of copied.audio) {
    if (!open('audio', a.id)) continue;
    // 複製出來的不再算模板自動加的，重套模板時才不會被刪掉
    const item = { ...a, id: uid(), start: Math.max(0, a.start + offset), role: undefined };
    data = { ...data, audio: [...data.audio, item] };
    pasted.push({ type: 'audio', id: item.id });
  }
  for (const c of copied.captions) {
    if (!open('caption', c.id)) continue;
    const item = { ...c, id: uid(), start: c.start + offset, end: c.end + offset, words: c.words?.map((w) => ({ ...w, start: w.start + offset, end: w.end + offset })) };
    data = { ...data, captions: [...data.captions, item].sort((x, y) => x.start - y.start) };
    pasted.push({ type: 'caption', id: item.id });
  }
  for (const s of copied.stickers) {
    if (!open('sticker', s.id)) continue;
    const item = { ...s, id: uid(), start: s.start + offset, end: s.end + offset };
    data = { ...data, stickers: [...data.stickers, item] };
    pasted.push({ type: 'sticker', id: item.id });
  }
  for (const o of copied.overlays) {
    if (!open('overlay', o.id)) continue;
    const start = Math.max(0, o.start + offset);
    const item = { ...o, id: uid(), start, lane: freeOverlayLane(data.overlays, start, start + clipLength(o)), role: undefined };
    data = { ...data, overlays: [...data.overlays, item] };
    pasted.push({ type: 'overlay', id: item.id });
  }
  return { data, pasted };
}

/** 重複：放在原本項目的正後面 */
export function duplicateItems(d: ProjectData, selected: Selected[]): { data: ProjectData; pasted: Selected[] } {
  const copied = copyItems(d, selected);
  if (!copied) return { data: d, pasted: [] };
  const placed = layoutMain(d.clips);
  const last = [...placed].reverse().find((c) => copied.clips.some((x) => x.id === c.id));
  const end = Math.max(
    ...copied.audio.map((a) => a.start + clipLength(a)),
    ...copied.captions.map((c) => c.end),
    ...copied.stickers.map((s) => s.end),
    ...copied.overlays.map((o) => o.start + clipLength(o)),
    0,
  );
  return pasteItems(d, copied, end, last ? last.index + 1 : undefined);
}

/** 在時間 t 把主軌畫面停住：切開那一段，中間插入一張圖片片段。t 不在影片上回傳 null */
export function insertFreeze(d: ProjectData, t: number, imageId: string, seconds: number): { data: ProjectData; id: string } | null {
  const placed = layoutMain(d.clips);
  const hit = placed.find((c) => t >= c.start && t < c.end) ?? (placed.length && Math.abs(t - placed[placed.length - 1].end) < 0.05 ? placed[placed.length - 1] : undefined);
  if (!hit || isLocked(d, 'main')) return null;
  const nearStart = t - hit.start < MIN_CLIP;
  const nearEnd = hit.end - t < MIN_CLIP;
  const base = nearStart || nearEnd ? d : splitMainAt(d, t);
  const index = nearStart ? hit.index : hit.index + 1;
  const freeze: VideoClip = {
    id: uid(),
    mediaId: imageId,
    in: 0,
    out: seconds,
    speed: 1,
    volume: 0,
    transform: hit.transform,
    filter: hit.filter,
    beauty: hit.beauty,
  };
  return { data: insertMainClips(base, index, [freeze]), id: freeze.id };
}
