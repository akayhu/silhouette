/** 混音場景預設：一鍵把配樂音量、人聲閃避、等化與壓縮調成常見的組合 */
import type { Eq } from './eq.ts';
import type { ProjectData } from './types.ts';

export interface MixPreset {
  id: string;
  label: string;
  hint: string;
  musicVolume: number;
  sfxVolume: number;
  /** 影片原聲音量；沒有設定就不動 */
  videoVolume?: number;
  /** 朗讀配音、錄音的音量；沒有設定就不動 */
  voiceVolume?: number;
  duck: { off: boolean; amount: number };
  /** 人聲（影片原聲、朗讀、錄音）的壓縮強度；沒有設定就不動 */
  voiceComp?: number;
  voiceEq?: Eq;
}

export const MIX_PRESETS: MixPreset[] = [
  { id: 'talk', label: '口播為主', hint: '人聲清楚：配樂很小聲、說話時再壓低，人聲加壓縮與清晰等化', musicVolume: 0.2, sfxVolume: 0.7, duck: { off: false, amount: 0.2 }, voiceComp: 45, voiceEq: { low: -3, mid: 3, high: 2 } },
  { id: 'mv', label: '純音樂 MV', hint: '音樂為主：配樂全開不閃避，影片原聲壓到很小', musicVolume: 1, sfxVolume: 0.8, videoVolume: 0.15, duck: { off: true, amount: 0.35 } },
  { id: 'vlog', label: 'Vlog', hint: '現場聲與配樂並重：配樂中等，說話時稍微壓低，人聲輕度壓縮', musicVolume: 0.4, sfxVolume: 0.7, duck: { off: false, amount: 0.4 }, voiceComp: 25 },
];

export interface PresetResult {
  data: ProjectData;
  /** 動到的片段數 */
  changed: number;
}

/** catOf：素材 id → 配樂／音效／人聲（由呼叫端提供，這裡不依賴別的模組） */
export function applyMixPreset(d: ProjectData, p: MixPreset, catOf: (mediaId: string) => 'music' | 'voice' | 'sfx'): PresetResult {
  let changed = 0;
  const audio = d.audio.map((a) => {
    const cat = catOf(a.mediaId);
    // 音量是負的 = 這個場景沒存這一組，不動
    if (cat === 'music') return p.musicVolume < 0 ? a : (changed++, { ...a, volume: p.musicVolume });
    if (cat === 'sfx') return p.sfxVolume < 0 ? a : (changed++, { ...a, volume: p.sfxVolume });
    changed++;
    return { ...a, ...(p.voiceVolume !== undefined ? { volume: p.voiceVolume } : {}), ...(p.voiceComp !== undefined ? { comp: p.voiceComp } : {}), ...(p.voiceEq ? { eq: p.voiceEq } : {}) };
  });
  const clips = d.clips.map((c) => {
    if (c.volume <= 0 && p.videoVolume === undefined) return c;
    changed++;
    return { ...c, ...(p.videoVolume !== undefined && c.volume > 0 ? { volume: p.videoVolume } : {}), ...(p.voiceComp !== undefined ? { comp: p.voiceComp } : {}), ...(p.voiceEq ? { eq: p.voiceEq } : {}) };
  });
  return { data: { ...d, audio, clips, duck: p.duck }, changed };
}
