import { ASR_MODELS, isFiller, transcribe, type Segment } from './asr';
import { decodeAudio, detectSilence, sliceMono } from './media';
import { findRetakes } from './retakeDetect';
import { DEFAULT_SETTINGS, planKeeps, type Analysis } from './autoPlan';
import { rms, scoreSegments } from './autoScore';
import { isEmphasis } from './autoEffects';
import { captionFromWords, mainDuration } from './timeline';
import { uid } from './format';
import type { Caption, CaptionStyle, MediaItem, ProjectData, VideoClip } from './types';

/**
 * 上傳影片後的自動剪輯：找出有人聲的片段、剪掉空拍（沒聲音，或有聲音但沒人說話）與「嗯、啊」，
 * 同時把語音辨識成字幕。產生「剪輯前」「剪輯後」兩種版本讓使用者選。
 */

export type Range = [number, number];
export type AutoEditStage = 'audio' | 'silence' | 'download' | 'speech';

export interface AutoEditResult {
  duration: number;
  /** 剪輯後要保留的原片段落（素材時間） */
  keeps: Range[];
  /** 辨識到的字幕（素材時間，不含口誤與重複口白） */
  segments: Segment[];
  /** 剪掉幾段、共幾秒 */
  cuts: number;
  removed: number;
  /** 沒辨識到人聲時不剪，只能用原片 */
  hasSpeech: boolean;
  /** 偵測到幾處重複口白（講錯重講），已自動保留後面那次 */
  retakes: number;
  /** 原始分析資料：換強度、風格、目標長度時不用重新分析 */
  analysis?: Analysis;
}

export function complement(gaps: Range[], from: number, to: number): Range[] {
  const out: Range[] = [];
  let t = from;
  for (const [a, b] of [...gaps].sort((x, y) => x[0] - y[0])) {
    if (a > t) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (t < to) out.push([t, to]);
  return out;
}

/** 分析素材的某一段（素材時間 from–to）：要保留的人聲段落與字幕，時間都是素材時間 */
/** 噪音基準超過這個值（dBFS）就視為吵雜環境，辨識改用較精準但較慢的模型 */
const NOISY_FLOOR_DB = -30;

export async function analyzeRange(
  media: MediaItem,
  from: number,
  to: number,
  onStage: (stage: AutoEditStage, progress?: number) => void,
  model?: string,
  signal?: AbortSignal,
): Promise<{ keeps: Range[]; segments: Segment[]; hasSpeech: boolean; retakes: number; analysis?: Analysis }> {
  onStage('audio');
  const buffer = await decodeAudio(media.url);
  const end = Math.min(to, buffer.duration);

  onStage('silence');
  // 不給固定的 thresholdDb：依這段素材本身的噪音基準自動估算，吵雜或安靜的收音環境都能抓到合理的門檻
  let noiseFloorDb = -80;
  const silences = await detectSilence(buffer, from, end, { minSilence: 0.5, padding: 0.12, onNoiseFloor: (db) => (noiseFloorDb = db) });
  const sound = complement(silences, from, end);

  // 沒有手動指定模型（自動流程）時，吵雜環境自動升級用較精準的模型，安靜環境維持快速模型
  const pickedModel = model ?? (noiseFloorDb > NOISY_FLOOR_DB ? ASR_MODELS[1].id : ASR_MODELS[0].id);

  onStage('speech');
  const samples = await sliceMono(buffer, from, end, 16000);
  const raw = await transcribe(samples, pickedModel, (p) => (p.phase === 'download' ? onStage('download', p.progress) : onStage('speech')), { words: true, signal });
  const all = raw.map((s) => ({
    ...s,
    start: from + s.start,
    end: Math.min(end, from + s.end),
    words: s.words?.map((w) => ({ ...w, start: from + w.start, end: Math.min(end, from + w.end) })),
  }));
  // 只剩標點的片段（去掉句尾標點後是空字串）不當成字幕
  const segments = all.filter((s) => s.text.trim() && !isFiller(s.text));
  const fillers: Range[] = all.filter((s) => isFiller(s.text)).map((s) => [s.start, s.end]);
  if (!segments.length) return { keeps: [[from, end]], segments: [], hasSpeech: false, retakes: 0 };

  // 重複口白（講錯重講）：比對字幕文字編輯距離，抓到時只留後面那次，前一次當成要剪掉的段落
  const retakePairs = findRetakes(segments);
  const retakeCutIdx = new Set(retakePairs.map((p) => p.earlierIndex));
  const retakeCuts: Range[] = retakePairs.map((p) => [segments[p.earlierIndex].start, segments[p.earlierIndex].end]);
  const finalSegments = segments.filter((_, i) => !retakeCutIdx.has(i));

  // 有聲音、而且附近有人說話的段落才保留，再扣掉只有語助詞和重複口白前一次的部分
  const energy = finalSegments.map((g) => ({ start: g.start, end: g.end, text: g.text, energy: rms(samples, 16000, g.start - from, g.end - from) }));
  const analysis: Analysis = { from, to: end, silences, speech: scoreSegments(energy, isEmphasis), fillers, retakes: retakeCuts };
  const keeps = planKeeps(analysis, DEFAULT_SETTINGS);
  return { keeps, segments: finalSegments, hasSpeech: true, retakes: retakePairs.length, analysis };
}

export async function analyzeVideo(media: MediaItem, onStage: (stage: AutoEditStage, progress?: number) => void, model?: string, signal?: AbortSignal): Promise<AutoEditResult> {
  const duration = media.duration;
  const { keeps, segments, hasSpeech, retakes, analysis } = await analyzeRange(media, 0, duration, onStage, model, signal);
  if (!hasSpeech) return { duration, keeps, segments: [], cuts: 0, removed: 0, hasSpeech: false, retakes: 0 };
  const kept = keeps.reduce((n, [x, y]) => n + y - x, 0);
  return { duration, keeps, segments, cuts: complement(keeps, 0, duration).filter(([x, y]) => y - x > 0.05).length, removed: duration - kept, hasSpeech: true, retakes, analysis };
}

/** 素材時間 → 剪輯後的時間；落在被剪掉的空檔就對齊到下一段的開頭 */
export function toEditedTime(keeps: Range[], t: number) {
  let acc = 0;
  for (const [a, b] of keeps) {
    if (t < a) return acc;
    if (t <= b) return acc + (t - a);
    acc += b - a;
  }
  return acc;
}

export type AutoEditChoice = 'edited' | 'original';

/** 依使用者的選擇，把影片接在主軌最後面，字幕對齊到相同位置 */
export function applyAutoEdit(d: ProjectData, media: MediaItem, result: AutoEditResult, choice: AutoEditChoice, opts: { captions: boolean; style?: CaptionStyle; hook?: Range | null }): ProjectData {
  const edited = choice === 'edited' && result.hasSpeech;
  // 預告開頭：把最抓人的一句複製一份放在最前面（只有剪輯後的版本才有）
  const hook = edited ? (opts.hook ?? null) : null;
  const hookLen = hook ? hook[1] - hook[0] : 0;
  const base = mainDuration(d.clips) + hookLen;
  const ranges: Range[] = edited ? result.keeps : [[0, result.duration]];
  const clips: VideoClip[] = ranges.map(([a, b]) => ({ id: uid(), mediaId: media.id, in: a, out: b, speed: 1, volume: 1 }));
  if (hook) clips.unshift({ id: uid(), mediaId: media.id, in: hook[0], out: hook[1], speed: 1, volume: 1 });
  const map = (t: number) => (edited ? toEditedTime(result.keeps, t) : t);
  const hookCaptions: Caption[] =
    opts.captions && hook
      ? result.segments.flatMap((s) => {
          const start = mainDuration(d.clips) + Math.max(s.start, hook[0]) - hook[0];
          const end = mainDuration(d.clips) + Math.min(s.end, hook[1]) - hook[0];
          if (s.end <= hook[0] || s.start >= hook[1] || end - start < 0.2) return [];
          const words = s.words?.filter((w) => w.end > hook[0] && w.start < hook[1]).map((w) => ({ ...w, start: mainDuration(d.clips) + Math.max(w.start, hook[0]) - hook[0], end: mainDuration(d.clips) + Math.min(w.end, hook[1]) - hook[0] }));
          return [captionFromWords(start, end, s.text, opts.style, words)];
        })
      : [];
  const captions: Caption[] = opts.captions
    ? result.segments.flatMap((s) => {
        const start = base + map(s.start);
        const end = base + map(s.end);
        const words = s.words?.map((w) => ({ ...w, start: base + map(w.start), end: base + map(w.end) }));
        return end - start >= 0.2 ? [captionFromWords(start, end, s.text, opts.style, words)] : [];
      })
    : [];
  return { ...d, clips: [...d.clips, ...clips], captions: [...d.captions, ...hookCaptions, ...captions].sort((a, b) => a.start - b.start) };
}
