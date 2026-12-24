/**
 * 音訊工具的補強（純計算）：歌曲結構可編輯（合併、改名、移動邊界、只保留勾選的段落、標在時間軸）、
 * 多首串接的順序與總長、環境音鋪在一段範圍、音訊健康檢查。
 */
import { declip, joinTracks, orderBySpeed, type SeqItem, type SeqTrack } from './audioPro.ts';
import type { Section, SectionLabel } from './musicStructure.ts';
import type { Marker, ProjectData } from './types.ts';

const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------- 歌曲結構編輯 ----------
export const SECTION_LABELS: SectionLabel[] = ['前奏', '主歌', '副歌', '尾奏'];
export const MIN_SECTION = 2;

/** 把第 i 段和下一段合成一段（標籤取能量高的那段） */
export function mergeSections(s: Section[], i: number): Section[] {
  if (i < 0 || i >= s.length - 1) return s;
  const a = s[i];
  const b = s[i + 1];
  const la = a.end - a.start;
  const lb = b.end - b.start;
  const merged: Section = { start: a.start, end: b.end, label: a.energy >= b.energy ? a.label : b.label, energy: Math.round(((a.energy * la + b.energy * lb) / (la + lb)) * 100) / 100 };
  return [...s.slice(0, i), merged, ...s.slice(i + 2)];
}
export function setSectionLabel(s: Section[], i: number, label: string): Section[] {
  if (!SECTION_LABELS.includes(label as SectionLabel) || !s[i]) return s;
  return s.map((x, k) => (k === i ? { ...x, label: label as SectionLabel } : x));
}
/** 把第 i 段與下一段之間的邊界移到 t 秒（兩邊各至少留 2 秒） */
export function moveBoundary(s: Section[], i: number, t: number): Section[] {
  if (i < 0 || i >= s.length - 1 || !Number.isFinite(t)) return s;
  const lo = s[i].start + MIN_SECTION;
  const hi = s[i + 1].end - MIN_SECTION;
  if (hi < lo) return s;
  const b = r1(Math.max(lo, Math.min(hi, t)));
  return s.map((x, k) => (k === i ? { ...x, end: b } : k === i + 1 ? { ...x, start: b } : x));
}
/** 只保留勾選的段落：回傳要留的來源秒數範圍（相連的合併，夾在片段的 in/out 內） */
export function keepRanges(inOut: [number, number], s: Section[], keep: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const i of [...new Set(keep)].sort((a, b) => a - b)) {
    const x = s[i];
    if (!x) continue;
    const a = Math.max(inOut[0], x.start);
    const b = Math.min(inOut[1], x.end);
    if (b - a < 0.5) continue;
    const last = out[out.length - 1];
    if (last && a - last[1] < 0.05) last[1] = b;
    else out.push([a, b]);
  }
  return out;
}
export const SECTION_MARK = '配樂：';
/** 在時間軸上標出段落：每段開頭一個標記；重做時先把舊的（標籤以「配樂：」開頭）換掉 */
export function withSectionMarkers(d: ProjectData, clip: { start: number; in: number; out: number; speed?: number }, s: Section[], id: () => string): ProjectData {
  const sp = clip.speed ?? 1;
  const marks: Marker[] = s
    .filter((x) => x.start >= clip.in - 0.01 && x.start < clip.out)
    .map((x) => ({ id: id(), time: Math.round((clip.start + (x.start - clip.in) / sp) * 100) / 100, label: `${SECTION_MARK}${x.label}` }));
  return { ...d, markers: [...d.markers.filter((m) => !m.label?.startsWith(SECTION_MARK)), ...marks].sort((a, b) => a.time - b.time) };
}

// ---------- 多首串接 ----------
export type JoinOrder = 'speed' | 'picked';
export const orderTracks = (tracks: SeqTrack[], mode: JoinOrder): SeqTrack[] => (mode === 'speed' ? orderBySpeed(tracks) : tracks);
export const moveItem = <T,>(list: T[], i: number, dir: -1 | 1): T[] => {
  const j = i + dir;
  if (i < 0 || j < 0 || i >= list.length || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};
export const clampCrossfade = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(1, Math.min(8, v)) * 10) / 10 : 3);
export const joinTotal = (items: Pick<SeqItem, 'start' | 'in' | 'out'>[]): number => (items.length ? Math.max(...items.map((i) => i.start + (i.out - i.in))) - Math.min(...items.map((i) => i.start)) : 0);
/** 串接預覽：總長、放得下幾首 */
export function joinPreview(tracks: SeqTrack[], mode: JoinOrder, crossfade: number, limit?: number): { items: SeqItem[]; total: number; ordered: SeqTrack[]; warnings: string[] } {
  const ordered = orderTracks(tracks, mode);
  const r = joinTracks(ordered, { start: 0, crossfade: clampCrossfade(crossfade), limit });
  return { items: r.items, total: joinTotal(r.items), ordered, warnings: r.warnings };
}

// ---------- 環境音鋪在一段範圍 ----------
export interface LoopClip {
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}
/** 把一段合成音鋪滿 [from, to]：不夠長就重複，第一段淡入、最後一段淡出 */
export function loopPlan(mediaDur: number, from: number, to: number, volume: number, fade: number): LoopClip[] {
  if (!(mediaDur > 0.5) || to - from < 0.5) return [];
  const vol = Math.max(0.02, Math.min(2, volume));
  const out: LoopClip[] = [];
  let at = from;
  while (at < to - 0.05 && out.length < 60) {
    const take = Math.min(mediaDur, to - at);
    out.push({ start: Math.round(at * 100) / 100, in: 0, out: take, volume: vol, fadeIn: 0, fadeOut: 0 });
    at += take;
  }
  const f = Math.max(0, Math.min(5, fade));
  out[0].fadeIn = Math.min(f, out[0].out / 2);
  const last = out[out.length - 1];
  last.fadeOut = Math.min(f, (last.out - last.in) / 2);
  return out;
}

// ---------- 音訊健康檢查 ----------
export interface AudioStats {
  channels: number;
  peak: number;
  rmsDb: number;
  clipRuns: number;
  /** 持續 3 秒以上幾乎沒聲音的範圍（素材秒數） */
  silences: [number, number][];
}
export const SILENCE_RMS = 0.0015;
export const SILENCE_MIN = 3;
export const QUIET_DB = -40;

/** 量一段音訊：峰值、整體 RMS、爆音處數、長時間無聲的範圍 */
export function audioStats(chans: Float32Array[], sr: number): AudioStats {
  const ch = chans[0];
  if (!ch || !ch.length) return { channels: chans.length, peak: 0, rmsDb: -Infinity, clipRuns: 0, silences: [] };
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < ch.length; i++) {
    const v = Math.abs(ch[i]);
    if (v > peak) peak = v;
    sum += ch[i] * ch[i];
  }
  const rms = Math.sqrt(sum / ch.length);
  const win = Math.max(1, Math.round(sr * 0.5));
  const silences: [number, number][] = [];
  let runStart = -1;
  const flush = (endIdx: number) => {
    if (runStart >= 0 && (endIdx - runStart) / sr >= SILENCE_MIN) silences.push([r1(runStart / sr), r1(endIdx / sr)]);
    runStart = -1;
  };
  for (let i = 0; i < ch.length; i += win) {
    const e = Math.min(ch.length, i + win);
    let s = 0;
    for (let k = i; k < e; k++) s += ch[k] * ch[k];
    if (Math.sqrt(s / (e - i)) < SILENCE_RMS) {
      if (runStart < 0) runStart = i;
    } else flush(i);
  }
  flush(ch.length);
  return { channels: chans.length, peak, rmsDb: rms > 0 ? 20 * Math.log10(rms) : -Infinity, clipRuns: declip(ch).runs, silences };
}

export interface HealthIssue {
  kind: 'clip' | 'quiet' | 'silence' | 'mixed';
  text: string;
  /** 時間軸秒數；沒有位置的是 null */
  time: number | null;
  clipId: string | null;
  /** 建議用哪個工具：repair＝修復爆音與風聲、volume＝聲音大小 */
  tool: 'repair' | 'volume' | null;
}

/** 要掃描的素材：音訊軌用到的，加上主軌有聲音的影片；最多 8 個、超過 10 分鐘的略過 */
export function scanTargets(d: ProjectData, max = 8): string[] {
  const ids: string[] = [];
  const add = (id: string) => {
    const m = d.media.find((x) => x.id === id);
    if (m && m.duration <= 600 && (m.kind === 'audio' || m.kind === 'video') && !ids.includes(id)) ids.push(id);
  };
  for (const a of d.audio) if (a.volume > 0) add(a.mediaId);
  for (const c of d.clips) if (c.volume > 0) add(c.mediaId);
  return ids.slice(0, max);
}

/** 把每個素材的量測結果對回時間軸上的位置，列出問題 */
export function healthIssues(d: ProjectData, stats: Record<string, AudioStats>, mainStart: (clipId: string) => number | null): HealthIssue[] {
  const out: HealthIssue[] = [];
  const name = (id: string) => d.media.find((m) => m.id === id)?.name ?? '音訊';
  const seen = new Set<string>();
  const at = (start: number, inn: number, sp: number, t: number) => Math.round((start + (t - inn) / sp) * 100) / 100;
  const places: { clipId: string; mediaId: string; start: number; in: number; out: number; sp: number; audioTrack: boolean }[] = [
    ...d.audio.filter((a) => a.volume > 0).map((a) => ({ clipId: a.id, mediaId: a.mediaId, start: a.start, in: a.in, out: a.out, sp: a.speed ?? 1, audioTrack: true })),
    ...d.clips.filter((c) => c.volume > 0).flatMap((c) => {
      const s = mainStart(c.id);
      return s == null ? [] : [{ clipId: c.id, mediaId: c.mediaId, start: s, in: c.in, out: c.out, sp: c.speed || 1, audioTrack: false }];
    }),
  ].sort((a, b) => a.start - b.start);
  for (const p of places) {
    const st = stats[p.mediaId];
    if (!st) continue;
    if (st.clipRuns > 0 && !seen.has('c' + p.mediaId)) {
      seen.add('c' + p.mediaId);
      out.push({ kind: 'clip', text: `「${name(p.mediaId)}」有 ${st.clipRuns} 處爆音（聲音削平）`, time: at(p.start, p.in, p.sp, p.in), clipId: p.clipId, tool: 'repair' });
    }
    if (Number.isFinite(st.rmsDb) && st.rmsDb < QUIET_DB && st.peak < 0.1 && !seen.has('q' + p.mediaId)) {
      seen.add('q' + p.mediaId);
      out.push({ kind: 'quiet', text: `「${name(p.mediaId)}」整段很小聲（約 ${Math.round(st.rmsDb)} dB）`, time: at(p.start, p.in, p.sp, p.in), clipId: p.clipId, tool: 'volume' });
    }
    if (p.audioTrack) {
      for (const [a, b] of st.silences) {
        const x = Math.max(a, p.in);
        const y = Math.min(b, p.out);
        if (y - x >= SILENCE_MIN) out.push({ kind: 'silence', text: `「${name(p.mediaId)}」有 ${Math.round(y - x)} 秒幾乎沒有聲音`, time: at(p.start, p.in, p.sp, x), clipId: p.clipId, tool: null });
      }
    }
  }
  const musicCh = [...new Set(d.audio.map((a) => stats[a.mediaId]?.channels).filter((c): c is number => c != null))];
  if (musicCh.length > 1) out.push({ kind: 'mixed', text: '音訊軌上單聲道和立體聲的素材混在一起，聽起來左右位置可能不一致', time: null, clipId: null, tool: null });
  return out.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
}

/** 「從 3:20 變 1:05」 */
export function lengthChange(before: number, after: number): string {
  const f = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  return `${f(before)} → ${f(after)}`;
}
