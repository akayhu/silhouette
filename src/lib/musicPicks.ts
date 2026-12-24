/**
 * 配樂挑選與加入前的選項（純計算）：比影片短或長會怎樣、從副歌開始試聽、
 * 試聽音量、加入時的音量與淡入淡出（記住上次的選擇）。
 */
import { musicVolume } from './musicPlace.ts';
import { findSections } from './musicStructure.ts';

export interface LoopInfo {
  kind: 'none' | 'fit' | 'loop' | 'cut';
  /** 鋪滿影片需要的段數（loop 時 ≥ 2） */
  loops: number;
  text: string;
}

/** 這首歌鋪到影片上會怎樣：差不多、重複幾次，或只用到前面一段 */
export function loopInfo(trackSec: number, videoSec: number): LoopInfo {
  if (!(trackSec > 0) || !(videoSec > 1)) return { kind: 'none', loops: 1, text: '' };
  if (trackSec < videoSec - 1) {
    const loops = Math.ceil(videoSec / trackSec);
    return { kind: 'loop', loops, text: `比影片短，會重複 ${loops} 次` };
  }
  if (trackSec - videoSec > 5) return { kind: 'cut', loops: 1, text: `比影片長，只會用到前 ${Math.round(videoSec)} 秒` };
  return { kind: 'fit', loops: 1, text: '長度剛好' };
}

/** 從這首歌的波形（每格一個音量）找第一個副歌的開始秒數；太短或分不出來就是 null */
export function chorusStart(peaks: ArrayLike<number> | undefined, duration: number): number | null {
  if (!peaks || peaks.length < 8 || !(duration > 0)) return null;
  const hop = duration / peaks.length;
  const sec = findSections(Array.from(peaks, (v) => Math.abs(Number(v)) || 0), hop, null);
  const c = sec.find((s) => s.label === '副歌');
  return c ? Math.round(c.start * 10) / 10 : null;
}

export const clamp = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb);

export const cleanPreviewVolume = (v: unknown) => Math.round(clamp(v, 0.1, 1, 0.8) * 100) / 100;

export interface AddOpts {
  /** auto：依歌的響度，影片有講話再小聲一點；custom：用 volume */
  volMode: 'auto' | 'custom';
  volume: number;
  fadeIn: number;
  fadeOut: number;
}
export const DEFAULT_ADD: AddOpts = { volMode: 'auto', volume: 0.5, fadeIn: 0.5, fadeOut: 2 };

export function cleanAddOpts(raw: unknown): AddOpts {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    volMode: r.volMode === 'custom' ? 'custom' : 'auto',
    volume: Math.round(clamp(r.volume, 0.05, 1, DEFAULT_ADD.volume) * 100) / 100,
    fadeIn: r1(clamp(r.fadeIn, 0, 5, DEFAULT_ADD.fadeIn)),
    fadeOut: r1(clamp(r.fadeOut, 0, 8, DEFAULT_ADD.fadeOut)),
  };
}

/** 影片有人講話時，自動音量再降一成五，讓口白聽得清楚 */
export const SPEECH_FACTOR = 0.85;

export function addVolume(o: AddOpts, lufs: number | null | undefined, hasSpeech: boolean): number {
  if (o.volMode === 'custom') return o.volume;
  const v = musicVolume(lufs) * (hasSpeech ? SPEECH_FACTOR : 1);
  return Math.round(Math.max(0.1, Math.min(1, v)) * 100) / 100;
}
