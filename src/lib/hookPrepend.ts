/** 預告開頭（已經在時間軸上的影片）：把全片最抓人的 2.5～5 秒複製一份放到最前面，後面的內容整個往後推 */
import type { Caption, ProjectData, VideoClip } from './types';

export interface PlacedLite {
  id: string;
  start: number;
  end: number;
  in: number;
  speed: number;
}

/** 字幕句子的抓人程度（只看文字：強調詞、笑聲、驚嘆號、語速）。回傳 0 表示不適合 */
export function captionHookScore(c: Pick<Caption, 'text' | 'start' | 'end'>, emphasis: (t: string) => boolean, laugh: (t: string) => boolean): number {
  const t = c.text.trim();
  if (t.length < 4) return 0;
  const rate = t.replace(/\s/g, '').length / Math.max(0.3, c.end - c.start);
  return (emphasis(t) ? 0.5 : 0) + (laugh(t) ? 0.3 : 0) + (/[!！]/.test(t) ? 0.1 : 0) + Math.min(0.2, rate / 40);
}

/** 挑最抓人的一句，回傳要複製的時間範圍；沒有合適的回傳 null */
export function pickTimelineHook(captions: Caption[], duration: number, emphasis: (t: string) => boolean, laugh: (t: string) => boolean): { start: number; end: number; text: string } | null {
  const early = Math.min(10, duration * 0.1);
  const pool = captions.filter((c) => !c.role && c.start >= early && c.end <= duration);
  let best: Caption | null = null;
  let bestScore = 0;
  for (const c of pool) {
    const s = captionHookScore(c, emphasis, laugh);
    if (s > bestScore) (best = c), (bestScore = s);
  }
  if (!best || bestScore < 0.3) return null;
  const len = Math.min(5, Math.max(2.5, best.end - best.start));
  return { start: best.start, end: Math.min(duration, best.start + len), text: best.text.trim() };
}

/** 把主軌 [t0,t1] 這段做成新的片段（保留原本的設定） */
export function sliceMain(placed: (PlacedLite & VideoClip)[], t0: number, t1: number, newId: () => string): VideoClip[] {
  const out: VideoClip[] = [];
  for (const p of placed) {
    const a = Math.max(t0, p.start);
    const b = Math.min(t1, p.end);
    if (b - a < 0.1) continue;
    const { start: _s, end: _e, index: _i, ...rest } = p as VideoClip & { start: number; end: number; index?: number };
    out.push({ ...(rest as VideoClip), id: newId(), in: p.in + (a - p.start) * p.speed, out: p.in + (b - p.start) * p.speed, transition: undefined });
  }
  return out;
}

/** 在最前面插入 hook 片段（長度 len 秒），其餘全部往後推 len 秒 */
export function prependHook(d: ProjectData, hookClips: VideoClip[], len: number, hookCaptions: Caption[]): ProjectData {
  const shiftCap = (c: Caption): Caption => ({ ...c, start: c.start + len, end: c.end + len, words: c.words?.map((w) => ({ ...w, start: w.start + len, end: w.end + len })) });
  return {
    ...d,
    clips: [...hookClips, ...d.clips],
    captions: [...hookCaptions, ...d.captions.map(shiftCap)].sort((a, b) => a.start - b.start),
    stickers: d.stickers.map((s) => ({ ...s, start: s.start + len, end: s.end + len })),
    overlays: d.overlays.map((o) => ({ ...o, start: o.start + len })),
    audio: d.audio.map((a) => ({ ...a, start: a.start + len })),
    markers: d.markers.map((m) => ({ ...m, time: m.time + len })),
  };
}

/** [t0,t1] 內的字幕做成複本，時間改成從 0 開始 */
export function captionsInRange(captions: Caption[], t0: number, t1: number, newId: () => string): Caption[] {
  return captions
    .filter((c) => !c.role && c.end > t0 && c.start < t1)
    .map((c) => ({
      ...c,
      id: newId(),
      start: Math.max(t0, c.start) - t0,
      end: Math.min(t1, c.end) - t0,
      words: c.words?.filter((w) => w.end > t0 && w.start < t1).map((w) => ({ ...w, start: Math.max(t0, w.start) - t0, end: Math.min(t1, w.end) - t0 })),
    }));
}
