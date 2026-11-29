/**
 * 節拍偵測（卡點用）：找出「聲音突然變大」的時間點，再看哪個速度（BPM）和起點最能對上這些點。
 * 純訊號分析，在瀏覽器裡算，不需要模型。鼓點清楚的音樂比較準，抒情或沒有節奏的音樂可能找不到。
 */
import type { AudioClip, MediaItem, ProjectData } from './types';

export interface Beat {
  bpm: number;
  /** 第一拍在素材裡的秒數（0 到一拍之間） */
  offset: number;
}

/** 每秒幾格能量 */
const RATE = 100;
const MIN_BPM = 70;
const MAX_BPM = 180;
/** 只聽前面這麼長就夠判斷速度了 */
const MAX_SECONDS = 120;
/** 對上的拍點要比平均明顯這麼多倍才算有節奏 */
const MIN_CONTRAST = 2;
/** 拍點本身的強度下限：持續的長音只有極細微的起伏，不算節奏 */
const MIN_SCORE = 0.1;

function onsets(samples: ArrayLike<number>, sampleRate: number): Float32Array {
  const hop = sampleRate / RATE;
  const frames = Math.floor(Math.min(samples.length, sampleRate * MAX_SECONDS) / hop);
  const out = new Float32Array(frames);
  let previous = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const end = Math.floor((f + 1) * hop);
    for (let i = Math.floor(f * hop); i < end; i++) sum += samples[i] * samples[i];
    const level = Math.log1p(100 * Math.sqrt(sum / hop));
    // 只看變大的部分
    if (f > 0) out[f] = Math.max(0, level - previous);
    previous = level;
  }
  // 稍微抹開，拍點差一格也算對上
  return out.map((v, i) => 0.25 * (out[i - 1] ?? 0) + 0.5 * v + 0.25 * (out[i + 1] ?? 0));
}

/** 這個速度下最好的起點（格）和拍點的平均強度 */
function fit(env: Float32Array, bpm: number) {
  const period = (RATE * 60) / bpm;
  let best = { score: 0, phase: 0 };
  for (let phase = 0; phase < period; phase++) {
    let sum = 0;
    let count = 0;
    for (let t = phase; t < env.length - 1; t += period) {
      const i = Math.floor(t);
      sum += env[i] + (env[i + 1] - env[i]) * (t - i);
      count++;
    }
    if (count && sum / count > best.score) best = { score: sum / count, phase };
  }
  return best;
}

/** knownBpm：配樂庫的曲目知道速度，只需要找起點 */
export function detectBeats(samples: ArrayLike<number>, sampleRate: number, knownBpm?: number): Beat | null {
  const env = onsets(samples, sampleRate);
  if (env.length < RATE * 3) return null;
  const mean = env.reduce((a, b) => a + b, 0) / env.length;
  if (mean <= 0) return null;
  // 兩倍或一半速度常常分數接近，偏好常見的 120 上下
  const prefer = (bpm: number) => Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
  let bpm = knownBpm ?? MIN_BPM;
  if (!knownBpm) {
    let best = -1;
    const consider = (candidate: number) => {
      const score = fit(env, candidate).score * prefer(candidate);
      if (score > best) [best, bpm] = [score, candidate];
    };
    for (let c = MIN_BPM; c <= MAX_BPM; c += 0.5) consider(c);
    const coarse = bpm;
    for (let c = coarse - 0.5; c <= coarse + 0.5; c += 0.05) consider(c);
  }
  const { score, phase } = fit(env, bpm);
  if (score < Math.max(MIN_SCORE, mean * MIN_CONTRAST)) return null;
  // 起點落在快滿一拍的地方，其實就是從頭開始
  const period = 60 / bpm;
  const offset = phase / RATE > period - 0.03 ? 0 : phase / RATE;
  return { bpm: Math.round(bpm * 100) / 100, offset };
}

/** 這個音訊片段在時間軸上的拍點（秒） */
export function beatTimes(a: Pick<AudioClip, 'start' | 'in' | 'out' | 'speed'>, beat: Beat): number[] {
  const period = 60 / beat.bpm;
  const speed = a.speed ?? 1;
  const out: number[] = [];
  for (let k = Math.ceil((a.in - beat.offset) / period - 1e-6); ; k++) {
    const source = beat.offset + k * period;
    if (source > a.out + 1e-6) break;
    out.push(a.start + (source - a.in) / speed);
  }
  return out;
}

/** 專案裡所有開了節拍標記的音訊片段的拍點 */
export function projectBeatTimes(d: Pick<ProjectData, 'audio' | 'media'>): number[] {
  const media = new Map<string, MediaItem>(d.media.map((m) => [m.id, m]));
  return d.audio.flatMap((a) => {
    const beat = a.beats ? media.get(a.mediaId)?.beat : undefined;
    return beat ? beatTimes(a, beat) : [];
  });
}
