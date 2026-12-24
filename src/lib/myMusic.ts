/**
 * 我的音樂（上傳的音樂）整理：搜尋、排序、改名與備註、只用一段、響度標示、使用處數、整批統一音量（純計算）。
 */
import { musicVolume } from './musicPlace.ts';
import type { AudioClip, MediaItem, ProjectData } from './types.ts';

export type MineSort = 'recent' | 'bpmAsc' | 'bpmDesc' | 'length' | 'name';
export type MineBand = 'all' | 'slow' | 'mid' | 'fast';

const bandOf = (bpm: number | undefined): MineBand => (bpm == null ? 'all' : bpm < 90 ? 'slow' : bpm <= 120 ? 'mid' : 'fast');

/** 搜尋名稱與備註、依節奏篩選（沒有 BPM 的在選了節奏時不顯示）、排序；recent 是最近上傳的在前（素材陣列越後面越新） */
export function arrangeMine(list: MediaItem[], o: { query: string; band: MineBand; sort: MineSort }): MediaItem[] {
  const q = o.query.trim().toLowerCase();
  const indexed = list.map((m, i) => ({ m, i }));
  const kept = indexed.filter(({ m }) => (!q || `${m.name}${m.note ?? ''}`.toLowerCase().includes(q)) && (o.band === 'all' || bandOf(m.bpm) === o.band));
  const bpm = (m: MediaItem, asc: boolean) => m.bpm ?? (asc ? Infinity : -Infinity);
  kept.sort((a, b) => {
    switch (o.sort) {
      case 'bpmAsc': return bpm(a.m, true) - bpm(b.m, true);
      case 'bpmDesc': return bpm(b.m, false) - bpm(a.m, false);
      case 'length': return a.m.duration - b.m.duration;
      case 'name': return a.m.name.localeCompare(b.m.name, 'zh-Hant', { numeric: true });
      default: return b.i - a.i;
    }
  });
  return kept.map((x) => x.m);
}

export const NAME_MAX = 40;
export const NOTE_MAX = 60;
const oneLine = (s: string, max: number) => [...s.replace(/\s+/g, ' ').trim()].slice(0, max).join('');

/** 改名：空白就維持原本的名字 */
export function renameMine(d: ProjectData, id: string, name: string): ProjectData {
  const n = oneLine(name, NAME_MAX);
  if (!n) return d;
  return { ...d, media: d.media.map((m) => (m.id === id ? { ...m, name: n } : m)) };
}
export function noteMine(d: ProjectData, id: string, note: string): ProjectData {
  const n = oneLine(note, NOTE_MAX);
  return { ...d, media: d.media.map((m) => (m.id === id ? { ...m, note: n || undefined } : m)) };
}

/** 只用歌的一段：起點、終點夾在歌長內，至少 1 秒；整首（或沒設定）回 undefined */
export function cleanUseRange(r: unknown, duration: number): [number, number] | undefined {
  if (!Array.isArray(r) || r.length !== 2 || !(duration > 0)) return undefined;
  const a0 = Number(r[0]);
  const b0 = Number(r[1]);
  if (!Number.isFinite(a0) || !Number.isFinite(b0)) return undefined;
  let a = Math.max(0, Math.min(a0, duration - 1));
  const b = Math.max(a + 1, Math.min(b0, duration));
  if (b > duration) a = Math.max(0, duration - 1);
  const out: [number, number] = [Math.round(a * 10) / 10, Math.round(Math.min(b, duration) * 10) / 10];
  return out[0] <= 0.05 && out[1] >= duration - 0.05 ? undefined : out;
}
export function setUseRange(d: ProjectData, id: string, r: [number, number] | null): ProjectData {
  return {
    ...d,
    media: d.media.map((m) => {
      if (m.id !== id) return m;
      const c = r ? cleanUseRange(r, m.duration) : undefined;
      const { useRange: _drop, ...rest } = m;
      return c ? { ...rest, useRange: c } : rest;
    }),
  };
}
/** 加入音軌時實際用的範圍（起點、終點） */
export const effectiveRange = (m: Pick<MediaItem, 'duration' | 'useRange'>): [number, number] => cleanUseRange(m.useRange, m.duration) ?? [0, m.duration];

/** 響度標示：LUFS 越大越吵 */
export function loudnessLabel(lufs: number | null | undefined): { text: string; kind: 'loud' | 'quiet' | 'ok' | 'unknown' } {
  if (lufs == null || !Number.isFinite(lufs)) return { text: '', kind: 'unknown' };
  const v = `${Math.round(lufs * 10) / 10} LUFS`;
  if (lufs > -11) return { text: `${v}，偏大聲`, kind: 'loud' };
  if (lufs < -20) return { text: `${v}，偏小聲`, kind: 'quiet' };
  return { text: `${v}，適中`, kind: 'ok' };
}

/** 這首在音訊軌上用了幾處（重複鋪出來的算一處：同一首相連的段落合併） */
export function usageCount(audio: AudioClip[], mediaId: string): number {
  const mine = audio.filter((a) => a.mediaId === mediaId && !a.dub).sort((a, b) => a.start - b.start);
  let n = 0;
  let end = -Infinity;
  for (const a of mine) {
    if (a.start > end + 0.05) n++;
    end = Math.max(end, a.start + (a.out - a.in) / (a.speed ?? 1));
  }
  return n;
}

/** 刪除這首：素材和軌道上用到的片段一起移除 */
export const removeMine = (d: ProjectData, id: string): ProjectData => ({ ...d, media: d.media.filter((m) => m.id !== id), audio: d.audio.filter((a) => a.mediaId !== id) });

/** 把軌道上「我的音樂」的音量統一成依響度算出的建議值（沒量過響度的不動）；回傳改了幾段 */
export function normalizeMine(d: ProjectData, mineIds: Set<string>): { data: ProjectData; changed: number } {
  let changed = 0;
  const audio = d.audio.map((a) => {
    const m = mineIds.has(a.mediaId) ? d.media.find((x) => x.id === a.mediaId) : undefined;
    if (!m || m.lufs == null) return a;
    const v = musicVolume(m.lufs);
    if (Math.abs(a.volume - v) < 0.005) return a;
    changed++;
    return { ...a, volume: v };
  });
  return { data: changed ? { ...d, audio } : d, changed };
}
