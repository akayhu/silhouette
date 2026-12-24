/**
 * 聲音大小的判斷（純計算）：各組現在的音量、套用混音場景前後的差別、自己存的混音場景、
 * 靜音與獨奏、人聲與配樂的響度差距建議、整體響度對目標的調整。
 */
import type { ProjectData } from './types.ts';
import type { MixPreset } from './mixPresets.ts';

export type Group = 'video' | 'music' | 'sfx' | 'voice';
export const GROUPS: Group[] = ['video', 'music', 'sfx', 'voice'];
export const GROUP_LABEL: Record<Group, string> = { video: '影片原聲', music: '背景音樂', sfx: '音效', voice: '朗讀配音' };
export type CatOf = (mediaId: string) => 'music' | 'voice' | 'sfx';

export interface Item {
  kind: 'clip' | 'overlay' | 'audio';
  id: string;
  volume: number;
}

/** 每一組裡有哪些片段（影片原聲 = 主軌與疊加的影片素材） */
export function groupItems(d: ProjectData, catOf: CatOf): Record<Group, Item[]> {
  const isVideo = (id: string) => d.media.find((m) => m.id === id)?.kind === 'video';
  const out: Record<Group, Item[]> = { video: [], music: [], sfx: [], voice: [] };
  for (const c of d.clips) if (isVideo(c.mediaId)) out.video.push({ kind: 'clip', id: c.id, volume: c.volume });
  for (const o of d.overlays) if (isVideo(o.mediaId)) out.video.push({ kind: 'overlay', id: o.id, volume: o.volume });
  for (const a of d.audio) out[catOf(a.mediaId)].push({ kind: 'audio', id: a.id, volume: a.volume });
  return out;
}

export interface GroupState {
  count: number;
  /** 平均音量（沒有片段是 null） */
  avg: number | null;
  /** 音量是 0 的片段數 */
  muted: number;
}
export function groupStates(d: ProjectData, catOf: CatOf): Record<Group, GroupState> {
  const items = groupItems(d, catOf);
  const r = {} as Record<Group, GroupState>;
  for (const g of GROUPS) {
    const v = items[g].map((x) => x.volume);
    r[g] = { count: v.length, avg: v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100 : null, muted: v.filter((x) => x <= 0).length };
  }
  return r;
}

/** 被靜音的組別（整組都是 0）與部分靜音的數量，給匯出前提醒用 */
export function muteSummary(d: ProjectData, catOf: CatOf): { whole: Group[]; partial: { group: Group; muted: number; count: number }[]; text: string } {
  const s = groupStates(d, catOf);
  const whole = GROUPS.filter((g) => s[g].count > 0 && s[g].muted === s[g].count);
  const partial = GROUPS.filter((g) => s[g].muted > 0 && s[g].muted < s[g].count).map((g) => ({ group: g, muted: s[g].muted, count: s[g].count }));
  const bits = [...whole.map((g) => `${GROUP_LABEL[g]}整組靜音`), ...partial.map((p) => `${GROUP_LABEL[p.group]}有 ${p.muted}/${p.count} 段靜音`)];
  return { whole, partial, text: bits.join('、') };
}

export interface PreviewRow {
  group: Group;
  from: number | null;
  to: number | null;
  changed: boolean;
}
/** 套用混音場景前先看：每一組的平均音量從多少變多少（沒有片段的組別不列） */
export function previewRows(before: ProjectData, after: ProjectData, catOf: CatOf): PreviewRow[] {
  const a = groupStates(before, catOf);
  const b = groupStates(after, catOf);
  return GROUPS.filter((g) => a[g].count > 0).map((g) => ({ group: g, from: a[g].avg, to: b[g].avg, changed: a[g].avg !== b[g].avg }));
}

/** 獨奏：只留這一組有聲音，其他組的音量設 0；回傳要還原的音量表 */
export function soloData(d: ProjectData, catOf: CatOf, keep: Group): { data: ProjectData; saved: Record<string, number> } {
  const items = groupItems(d, catOf);
  const saved: Record<string, number> = {};
  for (const g of GROUPS) if (g !== keep) for (const x of items[g]) if (x.volume > 0) saved[x.id] = x.volume;
  const z = <T extends { id: string; volume: number }>(l: T[]): T[] => l.map((x) => (x.id in saved ? { ...x, volume: 0 } : x));
  return { data: { ...d, clips: z(d.clips), overlays: z(d.overlays), audio: z(d.audio) }, saved };
}
/** 結束獨奏：還原還是 0 的片段（獨奏期間你又動過音量的不覆蓋） */
export function restoreSolo(d: ProjectData, saved: Record<string, number>): ProjectData {
  const r = <T extends { id: string; volume: number }>(l: T[]): T[] => l.map((x) => (x.id in saved && x.volume === 0 ? { ...x, volume: saved[x.id] } : x));
  return { ...d, clips: r(d.clips), overlays: r(d.overlays), audio: r(d.audio) };
}

/** 把一組的音量整體乘上倍率（0 的維持 0），上限 200% */
export function scaleGroup(d: ProjectData, catOf: CatOf, g: Group, factor: number): ProjectData {
  const ids = new Set(groupItems(d, catOf)[g].map((x) => x.id));
  const s = <T extends { id: string; volume: number }>(l: T[]): T[] => l.map((x) => (ids.has(x.id) && x.volume > 0 ? { ...x, volume: Math.round(Math.max(0.02, Math.min(2, x.volume * factor)) * 100) / 100 } : x));
  return { ...d, clips: s(d.clips), overlays: s(d.overlays), audio: s(d.audio) };
}

export interface GroupLufs {
  video?: number | null;
  music?: number | null;
  sfx?: number | null;
  voice?: number | null;
}
export interface BalanceAdvice {
  /** 人聲比配樂大聲幾 dB（人聲用朗讀配音，沒有就用影片原聲） */
  gapDb: number;
  voiceGroup: 'voice' | 'video';
  kind: 'ok' | 'musicLoud' | 'musicQuiet';
  text: string;
  /** 建議把配樂乘上這個倍率（ok 是 1） */
  musicFactor: number;
}
export const GAP_MIN = 6;
export const GAP_MAX = 20;
export const GAP_GOAL = 10;
/** 人聲與配樂的響度差距：小於 6 dB 容易蓋過人聲，大於 20 dB 配樂幾乎聽不到；建議調到約 10 dB */
export function balanceAdvice(l: GroupLufs): BalanceAdvice | null {
  const speech = l.voice != null ? { v: l.voice, g: 'voice' as const } : l.video != null ? { v: l.video, g: 'video' as const } : null;
  if (!speech || l.music == null) return null;
  const gap = Math.round((speech.v - l.music) * 10) / 10;
  const name = speech.g === 'voice' ? '朗讀配音' : '影片原聲';
  if (gap < GAP_MIN) {
    const f = Math.pow(10, -(GAP_GOAL - gap) / 20);
    return { gapDb: gap, voiceGroup: speech.g, kind: 'musicLoud', musicFactor: Math.round(f * 100) / 100, text: `${name}只比配樂大聲 ${gap} dB，容易被蓋過，建議把配樂調小 ${Math.round(GAP_GOAL - gap)} dB` };
  }
  if (gap > GAP_MAX) {
    const f = Math.pow(10, (gap - GAP_GOAL - 4) / 20);
    return { gapDb: gap, voiceGroup: speech.g, kind: 'musicQuiet', musicFactor: Math.round(f * 100) / 100, text: `${name}比配樂大聲 ${gap} dB，配樂幾乎聽不到，建議調大一點` };
  }
  return { gapDb: gap, voiceGroup: speech.g, kind: 'ok', musicFactor: 1, text: `${name}比配樂大聲 ${gap} dB，差距剛好` };
}

export const LOUDNESS_TARGETS = [-14, -16, -18] as const;
export interface LoudnessVerdict {
  kind: 'ok' | 'loud' | 'quiet' | 'unknown';
  text: string;
  /** 套用的整體倍率（ok 是 1），夾在 0.3 到 3 之間 */
  gain: number;
}
/** 整體響度對目標：差 1.5 dB 以內算剛好；超過目標 3 dB 以上提醒爆音風險 */
export function loudnessVerdict(lufs: number | null | undefined, target: number): LoudnessVerdict {
  if (lufs == null || !Number.isFinite(lufs)) return { kind: 'unknown', text: '太短或太安靜，量不出整體響度', gain: 1 };
  const diff = Math.round((lufs - target) * 10) / 10;
  const v = `${Math.round(lufs * 10) / 10} LUFS`;
  if (Math.abs(diff) <= 1.5) return { kind: 'ok', text: `整體 ${v}，接近目標 ${target}`, gain: 1 };
  const gain = Math.round(Math.max(0.3, Math.min(3, Math.pow(10, (target - lufs) / 20))) * 100) / 100;
  if (diff > 0) return { kind: 'loud', gain, text: `整體 ${v}，比目標 ${target} 大聲 ${diff} dB${diff >= 3 ? '，混音疊太大聲會有爆音（失真）風險' : ''}` };
  return { kind: 'quiet', gain, text: `整體 ${v}，比目標 ${target} 小聲 ${Math.abs(diff)} dB，手機上可能要開很大聲` };
}

export interface SavedScene {
  id: string;
  name: string;
  video?: number;
  music?: number;
  sfx?: number;
  voice?: number;
  duck: { off: boolean; amount: number };
}
export const MAX_SCENES = 8;
const vol = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(2, v)) * 100) / 100 : undefined);
const nm = (s: unknown) => (typeof s === 'string' ? [...s.replace(/\s+/g, ' ').trim()].slice(0, 16).join('') : '');

/** 把目前各組的平均音量與閃避存成場景（沒有片段的組別不存，套用時就不動它） */
export function captureScene(d: ProjectData, catOf: CatOf, name: string, id: string, defaultDuck: number): SavedScene | null {
  const n = nm(name) || '我的場景';
  const s = groupStates(d, catOf);
  const scene: SavedScene = { id, name: n, duck: { off: !!d.duck?.off, amount: vol(d.duck?.amount) ?? defaultDuck } };
  for (const g of GROUPS) if (s[g].avg != null) scene[g] = s[g].avg!;
  return scene;
}
export const addScene = (list: SavedScene[], scene: SavedScene): SavedScene[] => [scene, ...list.filter((x) => x.name !== scene.name)].slice(0, MAX_SCENES);
export const removeScene = (list: SavedScene[], id: string): SavedScene[] => list.filter((x) => x.id !== id);
export function cleanScenes(raw: unknown): SavedScene[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedScene[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const name = nm(o.name);
    if (typeof o.id !== 'string' || !o.id || o.id.length > 40 || !name) continue;
    const du = (o.duck && typeof o.duck === 'object' ? o.duck : {}) as Record<string, unknown>;
    const sc: SavedScene = { id: o.id, name, duck: { off: du.off === true, amount: vol(du.amount) ?? 0.35 } };
    for (const g of GROUPS) {
      const v = vol(o[g]);
      if (v !== undefined) sc[g] = v;
    }
    out.push(sc);
  }
  return out.slice(0, MAX_SCENES);
}
export function sceneToPreset(s: SavedScene): MixPreset {
  return {
    id: s.id,
    label: s.name,
    hint: '你存的混音場景',
    musicVolume: s.music ?? -1,
    sfxVolume: s.sfx ?? -1,
    ...(s.video !== undefined ? { videoVolume: s.video } : {}),
    ...(s.voice !== undefined ? { voiceVolume: s.voice } : {}),
    duck: s.duck,
  };
}
