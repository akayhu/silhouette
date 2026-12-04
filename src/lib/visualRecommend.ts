/** 依畫面推薦配樂：看剪接速度、語速和畫面動態，猜這支影片適合多快、多有勁的音樂 */
export interface VisualProfile {
  /** 每分鐘剪接次數 */
  cutsPerMin: number;
  /** 字幕每秒幾個字；沒有字幕 = 0 */
  cps: number;
  /** 畫面動態 0–1；不知道就 null */
  motion: number | null;
}

export interface Target {
  bpmMin: number;
  bpmMax: number;
  energy: 'low' | 'mid' | 'high';
  why: string;
}

export function profileOf(duration: number, cuts: number, captionChars: number, motion: number | null): VisualProfile {
  const min = Math.max(duration / 60, 0.1);
  return { cutsPerMin: cuts / min, cps: duration > 0 ? captionChars / duration : 0, motion };
}

export function targetFor(p: VisualProfile): Target {
  // 剪接越快、動態越大、講話越快，音樂越快越有勁
  let score = Math.min(1, p.cutsPerMin / 30) * 0.5 + Math.min(1, p.cps / 7) * 0.2 + (p.motion ?? 0.4) * 0.3;
  score = Math.max(0, Math.min(1, score));
  if (score < 0.25) return { bpmMin: 60, bpmMax: 95, energy: 'low', why: '畫面平穩、剪接慢，適合舒緩的音樂' };
  if (score < 0.5) return { bpmMin: 90, bpmMax: 115, energy: 'mid', why: '節奏適中，適合輕快的音樂' };
  if (score < 0.75) return { bpmMin: 110, bpmMax: 135, energy: 'mid', why: '剪接偏快，適合有律動的音樂' };
  return { bpmMin: 125, bpmMax: 175, energy: 'high', why: '畫面動得多、剪接密，適合快節奏有勁的音樂' };
}

export interface TrackLike {
  id: string;
  bpm: number | null;
  peaks?: number[];
  title?: string;
}

const energyOf = (peaks?: number[]) => (peaks?.length ? peaks.reduce((a, b) => a + b, 0) / peaks.length : null);

/** 速度落在目標區間內最高分；在區間外依距離扣分。peaks 的平均音量當能量參考 */
export function rankByVisual<T extends TrackLike>(tracks: T[], t: Target, count = 5): { track: T; score: number }[] {
  const energies = tracks.map((x) => energyOf(x.peaks)).filter((v): v is number => v !== null);
  const lo = Math.min(...energies);
  const hi = Math.max(...energies);
  const want = t.energy === 'low' ? 0.2 : t.energy === 'mid' ? 0.5 : 0.85;
  return tracks
    .filter((x) => x.bpm)
    .map((track) => {
      const bpm = track.bpm!;
      const dist = bpm < t.bpmMin ? t.bpmMin - bpm : bpm > t.bpmMax ? bpm - t.bpmMax : 0;
      let score = 1 - Math.min(1, dist / 40);
      const e = energyOf(track.peaks);
      if (e !== null && hi > lo) score = score * 0.7 + (1 - Math.abs((e - lo) / (hi - lo) - want)) * 0.3;
      return { track, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}
