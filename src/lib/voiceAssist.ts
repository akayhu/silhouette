/** 配音輔助（純運算）：長度估算、快取鍵、切段接段、草稿版本、常用聲音、錄音檢查、多次錄音、只留人聲 */

// ---------- 長度估算（以 macOS「美佳」實測：語速 110／180／300 大約每秒 3.8／4.2／6.7 個中文字） ----------
const SPEEDS: [number, number][] = [[110, 3.8], [180, 4.2], [300, 6.7]];
export function charsPerSec(rate: number): number {
  const r = Math.min(300, Math.max(110, rate));
  for (let i = 1; i < SPEEDS.length; i++) {
    const [r1, c1] = SPEEDS[i], [r0, c0] = SPEEDS[i - 1];
    if (r <= r1) return c0 + ((c1 - c0) * (r - r0)) / (r1 - r0);
  }
  return SPEEDS[SPEEDS.length - 1][1];
}
/** 朗讀單位數：中文一字算一個，英文單字算兩個，數字每位一個 */
export function speakUnits(text: string): number {
  const han = text.match(/[㐀-鿿]/g)?.length ?? 0;
  const words = text.match(/[A-Za-z]+/g)?.length ?? 0;
  const digits = text.match(/\d/g)?.length ?? 0;
  return han + words * 2 + digits;
}
export function estimateSentence(text: string, rate = 180): number {
  const units = speakUnits(text);
  return units ? Math.max(0.4, units / charsPerSec(rate) + (text.match(/[，、,；;]/g)?.length ?? 0) * 0.2) : 0;
}
export function estimateScript(items: { speak: string; rate: number; pause: number | null }[], rate: number, gap: number): number {
  return items.reduce((n, it, i) => n + estimateSentence(it.speak, rate * it.rate) + (i < items.length - 1 ? it.pause ?? gap : 0), 0);
}
/** AI 人聲大約要等的秒數範圍（每句 30–60 秒） */
export const aiWait = (sentences: number): [number, number] => [sentences * 30, sentences * 60];

// ---------- 快取與接段 ----------
export const ttsKey = (voice: string, rate: number | null, text: string) => JSON.stringify([voice, rate, text.trim()]);

export function sliceSegments(x: Float32Array, sr: number, segments: { start: number; end: number }[]): Float32Array[] {
  return segments.map((s) => x.slice(Math.max(0, Math.round(s.start * sr)), Math.min(x.length, Math.round(s.end * sr))));
}
/** 把各句接成一個檔案（中間留 pad 秒空白，避免裁切時黏到下一句），回傳每句在檔案裡的起訖 */
export function joinSegments(parts: Float32Array[], sr: number, pad = 0.1): { samples: Float32Array; segments: { start: number; end: number }[] } {
  const gap = Math.round(pad * sr);
  const total = parts.reduce((n, p) => n + p.length + gap, 0);
  const samples = new Float32Array(total);
  const segments: { start: number; end: number }[] = [];
  let at = 0;
  for (const p of parts) {
    samples.set(p, at);
    segments.push({ start: at / sr, end: (at + p.length) / sr });
    at += p.length + gap;
  }
  return { samples, segments };
}
/** 伺服器一次最多 2000 字、200 句：超過就分批 */
export function batchTexts(texts: string[], maxChars = 1900, maxCount = 200): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], n = 0;
  for (const t of texts) {
    if (cur.length && (n + t.length > maxChars || cur.length >= maxCount)) { out.push(cur); cur = []; n = 0; }
    cur.push(t); n += t.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

// ---------- 草稿版本 ----------
export interface DraftVersion { text: string; at: number }
export function pushDraftVersion(history: DraftVersion[], text: string, at: number, max = 5): DraftVersion[] {
  const t = text.trim();
  if (!t) return history;
  return [{ text: t, at }, ...history.filter((h) => h.text !== t)].slice(0, max);
}

// ---------- 常用聲音 ----------
export interface VoicePrefs { favorites: string[]; recent: string[]; settings: Record<string, { rate: number; gap: number }> }
export const emptyPrefs = (): VoicePrefs => ({ favorites: [], recent: [], settings: {} });
export function parsePrefs(raw: string | null): VoicePrefs {
  try {
    const v = JSON.parse(raw ?? '') as Partial<VoicePrefs>;
    const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []);
    return { favorites: ids(v.favorites), recent: ids(v.recent), settings: v.settings && typeof v.settings === 'object' ? v.settings : {} };
  } catch { return emptyPrefs(); }
}
export const toggleFavorite = (p: VoicePrefs, id: string): VoicePrefs => ({ ...p, favorites: p.favorites.includes(id) ? p.favorites.filter((x) => x !== id) : [...p.favorites, id] });
export const recordVoiceUse = (p: VoicePrefs, id: string, rate: number, gap: number): VoicePrefs => ({ ...p, recent: [id, ...p.recent.filter((x) => x !== id)].slice(0, 4), settings: { ...p.settings, [id]: { rate, gap } } });

// ---------- 錄音檢查 ----------
const db = (x: number) => 20 * Math.log10(Math.max(1e-6, x));
export interface RecordingReport {
  seconds: number;
  noiseDb: number;
  speechDb: number;
  peakDb: number;
  clipped: boolean;
  /** 有聲音的時間比例 */
  speechRatio: number;
  advice: string[];
  ok: boolean;
}
export function assessRecording(x: ArrayLike<number>, sr: number): RecordingReport {
  const n = Math.max(1, Math.floor(sr * 0.05));
  const frames: number[] = [];
  let peak = 0, clippedSamples = 0;
  for (let a = 0; a < x.length; a += n) {
    let s = 0; const b = Math.min(x.length, a + n);
    for (let i = a; i < b; i++) { const v = Math.abs(x[i]); s += v * v; if (v > peak) peak = v; if (v >= 0.99) clippedSamples++; }
    frames.push(Math.sqrt(s / Math.max(1, b - a)));
  }
  const sorted = [...frames].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const noiseDb = db(q(0.05));
  const speechDb = db(q(0.9));
  const speechRatio = frames.filter((f) => db(f) > Math.max(-45, noiseDb + 10)).length / Math.max(1, frames.length);
  const clipped = clippedSamples > Math.max(3, x.length * 0.0005);
  const advice: string[] = [];
  if (speechDb < -34) advice.push('音量太小：靠近麥克風，或把系統的輸入音量調大');
  if (clipped) advice.push('聲音破掉了：離麥克風遠一點，或把輸入音量調小');
  // 整段幾乎沒有停頓時，最安靜的部分也是人聲，無法判斷噪音
  if (noiseDb > -45 && speechDb - noiseDb < 20 && speechDb - noiseDb > 6) advice.push('環境噪音太大：關掉風扇、冷氣或換安靜的地方');
  return { seconds: x.length / sr, noiseDb: Math.round(noiseDb), speechDb: Math.round(speechDb), peakDb: Math.round(db(peak)), clipped, speechRatio, advice, ok: advice.length === 0 };
}
/** 建立 AI 聲音用的錄音：除了一般檢查，還要長度夠、大部分時間有在說話 */
export function assessClone(x: ArrayLike<number>, sr: number): RecordingReport {
  const r = assessRecording(x, sr);
  const advice = [...r.advice];
  if (r.seconds < 6) advice.push(`只有 ${r.seconds.toFixed(1)} 秒，建議錄 8–15 秒效果比較好`);
  if (r.speechRatio < 0.55) advice.push('停頓或空白太多：照著文字一口氣自然念完');
  return { ...r, advice, ok: advice.length === 0 };
}

// ---------- 多次錄音 ----------
export type Takes = Record<string, string[]>;
export const addTake = (takes: Takes, captionId: string, mediaId: string, max = 6): Takes => ({ ...takes, [captionId]: [...(takes[captionId] ?? []).filter((x) => x !== mediaId), mediaId].slice(-max) });

// ---------- 只留人聲（匯出用） ----------
interface VoData {
  clips: { volume: number }[];
  overlays: { volume: number }[];
  audio: { mediaId: string }[];
  media: { id: string; origin?: string; cat?: string }[];
}
export function voiceOnly<T extends VoData>(d: T): { data: T; count: number } {
  const voice = new Set(d.media.filter((m) => (m.cat ? m.cat === 'voice' : m.origin === 'tts' || m.origin === 'record')).map((m) => m.id));
  const audio = d.audio.filter((a) => voice.has(a.mediaId));
  return { data: { ...d, clips: d.clips.map((c) => ({ ...c, volume: 0 })), overlays: d.overlays.map((o) => ({ ...o, volume: 0 })), audio, duck: { off: true } }, count: audio.length };
}
