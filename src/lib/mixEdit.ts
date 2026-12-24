import { analyzeVideo, toEditedTime, type Range } from './autoEdit';
import type { Segment } from './asr';
import { captionFromWords, mainDuration } from './timeline';
import { uid } from './format';
import type { Caption, CaptionStyle, MediaItem, ProjectData, VideoClip } from './types';
import { musicSegments, type MixPlan, type MixSettings, type MixSource } from './mixPlan.ts';
import { placeMain } from './mediaPlace';
import { layoutMain } from './timeline';
import { addCard } from './cards';

/**
 * 智能混剪：一次丟多支素材，每支自動挑一段接起來。
 * - 有講話的素材：沿用「剪掉空拍」的語音辨識結果，留下講話的段落（最多到每支的秒數上限），順便帶字幕
 * - 沒講話的素材（空景、B-roll）：用畫面動態分析，抓動態最大的一段固定長度的畫面
 * 這是訊號處理＋語音辨識，不是「看得懂內容」的 AI——挑不出「最精彩那一刻」，只挑得出「有人在講話」
 * 和「畫面動得比較多」。背景音樂、整體風格還是要到「智能剪輯」套模板，或自己調整。
 */

export type MixMode = 'speech' | 'motion' | 'full';

export interface MixPlanItem {
  media: MediaItem;
  mode: MixMode;
  /** 要保留的原片時間範圍（素材時間），依序播放 */
  ranges: Range[];
  segments?: Segment[];
  error?: string;
}

export interface MixOptions {
  /** 每支素材最多保留幾秒 */
  perClipSeconds: number;
}

const MOTION_WORK_W = 80;
const MOTION_STEP = 0.4;

/** 分析一支素材：有講話的留講話段，沒講話的留動態最多的一段 */
export async function planMixItem(media: MediaItem, opts: MixOptions, onProgress?: (stage: string, p?: number) => void): Promise<MixPlanItem> {
  try {
    if (media.duration <= opts.perClipSeconds + 0.3) return { media, mode: 'full', ranges: [[0, media.duration]] };
    // 語音分析失敗（例如素材完全沒有音軌）不代表整支都分析失敗，改用畫面動態分析
    let speech: { hasSpeech: boolean; keeps: Range[]; segments: Segment[] } | null = null;
    try {
      onProgress?.('分析聲音');
      speech = await analyzeVideo(media, (stage, p) => onProgress?.(stage === 'speech' || stage === 'download' ? '辨識語音' : '分析聲音', p));
    } catch {
      speech = null;
    }
    if (speech?.hasSpeech && speech.keeps.length) {
      return { media, mode: 'speech', ranges: capRanges(speech.keeps, opts.perClipSeconds), segments: speech.segments };
    }
    onProgress?.('分析畫面動態');
    const window = await pickMotionWindow(media, Math.min(opts.perClipSeconds, media.duration));
    return window ? { media, mode: 'motion', ranges: [window] } : { media, mode: 'full', ranges: [[0, Math.min(media.duration, opts.perClipSeconds)]] };
  } catch (e) {
    // 畫面動態分析也失敗了，不要讓整個混剪失敗：退回取開頭一段
    return { media, mode: 'full', ranges: [[0, Math.min(media.duration, opts.perClipSeconds)]], error: (e as Error).message };
  }
}

export async function planMixEdit(medias: MediaItem[], opts: MixOptions, onProgress?: (i: number, total: number, stage: string, p?: number) => void): Promise<MixPlanItem[]> {
  const out: MixPlanItem[] = [];
  for (let i = 0; i < medias.length; i++) {
    out.push(await planMixItem(medias[i], opts, (stage, p) => onProgress?.(i, medias.length, stage, p)));
  }
  return out;
}

/** 依序保留片段，累積秒數到上限就停止 */
function capRanges(ranges: Range[], cap: number): Range[] {
  const out: Range[] = [];
  let total = 0;
  for (const [a, b] of ranges) {
    if (total >= cap - 0.05) break;
    const len = Math.min(b - a, cap - total);
    if (len < 0.15) continue;
    out.push([a, a + len]);
    total += len;
  }
  return out.length ? out : [ranges[0]];
}

/** 載入一支影片素材準備逐格分析；讀取失敗或拿不到尺寸回傳 null */
async function loadVideoForAnalysis(media: MediaItem): Promise<{ video: HTMLVideoElement; duration: number } | null> {
  if (media.kind !== 'video' || !media.url) return null;
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = media.url;
  try {
    await new Promise<void>((res, rej) => {
      video.onloadeddata = () => res();
      video.onerror = () => rej(new Error('無法讀取影片'));
    });
  } catch {
    return null;
  }
  if (!video.videoWidth || !video.videoHeight) {
    video.removeAttribute('src');
    return null;
  }
  return { video, duration: Math.max(0.5, Math.min(media.duration, video.duration || media.duration)) };
}

/** 在影片的 [from, from+dur) 內取樣 n 格畫面轉灰階，供動態分數計算共用 */
async function sampleGrayFrames(video: HTMLVideoElement, from: number, dur: number, n: number, W: number, H: number): Promise<Float32Array[]> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const out: Float32Array[] = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(from + dur - 0.05, from + (i / n) * dur);
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      video.currentTime = t;
    });
    ctx.drawImage(video, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const gray = new Float32Array(W * H);
    for (let p = 0; p < W * H; p++) gray[p] = px[p * 4] * 0.299 + px[p * 4 + 1] * 0.587 + px[p * 4 + 2] * 0.114;
    out.push(gray);
  }
  return out;
}

const grayDiff = (a: Float32Array, b: Float32Array) => {
  let diff = 0;
  for (let p = 0; p < a.length; p++) diff += Math.abs(a[p] - b[p]);
  return diff / a.length;
};

/** 抓畫面動態最大的一段固定長度：逐格比對灰階差異，滑動視窗找總和最大的位置 */
async function pickMotionWindow(media: MediaItem, windowSec: number): Promise<Range | null> {
  const loaded = await loadVideoForAnalysis(media);
  if (!loaded) return null;
  const { video, duration } = loaded;
  if (duration <= windowSec + 0.3) {
    video.removeAttribute('src');
    return [0, duration];
  }
  const W = MOTION_WORK_W;
  const H = Math.max(2, Math.round((W * video.videoHeight) / video.videoWidth));
  const n = Math.max(4, Math.min(80, Math.floor(duration / MOTION_STEP)));
  const frames = await sampleGrayFrames(video, 0, duration, n, W, H);
  video.removeAttribute('src');
  const scores = frames.map((g, i) => (i === 0 ? 0 : grayDiff(g, frames[i - 1])));

  const dt = duration / n;
  const winN = Math.max(1, Math.round(windowSec / dt));
  let best = 0;
  let bestSum = -1;
  let sum = 0;
  for (let i = 0; i < scores.length; i++) {
    sum += scores[i];
    if (i >= winN) sum -= scores[i - winN];
    if (i >= winN - 1 && sum > bestSum) {
      bestSum = sum;
      best = i - winN + 1;
    }
  }
  const start = Math.max(0, Math.min(duration - windowSec, best * dt));
  return [start, Math.min(duration, start + windowSec)];
}

/** 一支素材某個時間範圍內的畫面動態平均分數（灰階差異），開場強度檢查用：只要固定一段的分數，不用找最佳位置 */
export async function motionScoreAt(media: MediaItem, from: number, windowSec: number): Promise<number> {
  const loaded = await loadVideoForAnalysis(media);
  if (!loaded) return 0;
  const { video, duration } = loaded;
  const dur = Math.max(0.1, Math.min(windowSec, duration - from));
  const W = MOTION_WORK_W;
  const H = Math.max(2, Math.round((W * video.videoHeight) / video.videoWidth));
  const n = Math.max(3, Math.min(8, Math.round(dur / 0.3)));
  const frames = await sampleGrayFrames(video, from, dur, n, W, H);
  video.removeAttribute('src');
  if (frames.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < frames.length; i++) sum += grayDiff(frames[i], frames[i - 1]);
  return sum / (frames.length - 1);
}

/** 一段畫面依水平位置分成幾欄，各欄的動態能量（灰階差異總和）；重新取景用來找「畫面重點在哪一邊」 */
export async function columnMotionEnergy(media: MediaItem, from: number, windowSec: number, columns: number): Promise<number[] | null> {
  const loaded = await loadVideoForAnalysis(media);
  if (!loaded) return null;
  const { video, duration } = loaded;
  const dur = Math.max(0.1, Math.min(windowSec, duration - from));
  const W = MOTION_WORK_W;
  const H = Math.max(2, Math.round((W * video.videoHeight) / video.videoWidth));
  const n = Math.max(3, Math.min(8, Math.round(dur / 0.3)));
  const frames = await sampleGrayFrames(video, from, dur, n, W, H);
  video.removeAttribute('src');
  if (frames.length < 2) return null;
  const colW = W / columns;
  const energy = new Array(columns).fill(0);
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const col = Math.min(columns - 1, Math.floor(x / colW));
        energy[col] += Math.abs(a[y * W + x] - b[y * W + x]);
      }
    }
  }
  return energy;
}

/** 把混剪結果依序接到主軌最後面，講話的段落順便帶字幕；片段之間加一個淡入轉場，接起來不會太生硬 */
export function applyMixEdit(d: ProjectData, plan: MixPlanItem[], opts: { withCaptions: boolean; style?: CaptionStyle }): ProjectData {
  let clips: VideoClip[] = [...d.clips];
  let captions: Caption[] = [...d.captions];
  for (const item of plan) {
    if (!item.ranges.length) continue;
    const base = mainDuration(clips);
    const newClips: VideoClip[] = item.ranges.map(([a, b], idx) => ({
      id: uid(),
      mediaId: item.media.id,
      in: a,
      out: b,
      speed: 1,
      volume: 1,
      // 整條主軌上不是第一段的片段才加轉場，避免一開場就有多餘的淡入
      transition: clips.length + idx > 0 ? { type: 'fade', duration: 0.3 } : undefined,
    }));
    clips = [...clips, ...newClips];
    if (opts.withCaptions && item.segments?.length) {
      const map = (t: number) => base + toEditedTime(item.ranges, t);
      for (const s of item.segments) {
        const start = map(s.start);
        const end = map(s.end);
        if (end - start < 0.2) continue;
        const words = s.words?.map((w) => ({ ...w, start: map(w.start), end: map(w.end) }));
        captions.push(captionFromWords(start, end, s.text, opts.style, words));
      }
    }
  }
  return { ...d, clips, captions: captions.sort((a, b) => a.start - b.start) };
}


// ---------- 新版混剪：先分析、再規劃、再套用 ----------

const BLUR_GRADIENT = 2.5;
const DARK_LUMA = 40;
const SHAKY_MOTION = 30;

const meanOf = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};

/** 8×8 灰階縮圖 */
function signature(g: Float32Array, W: number, H: number): number[] {
  const out: number[] = [];
  for (let by = 0; by < 8; by++) {
    for (let bx = 0; bx < 8; bx++) {
      let sum = 0;
      let n = 0;
      for (let y = Math.floor((by * H) / 8); y < Math.floor(((by + 1) * H) / 8); y++) {
        for (let x = Math.floor((bx * W) / 8); x < Math.floor(((bx + 1) * W) / 8); x++) {
          sum += g[y * W + x];
          n++;
        }
      }
      out.push(n ? sum / n : 0);
    }
  }
  return out;
}

const gradient = (g: Float32Array, W: number, H: number) => {
  let s = 0;
  let n = 0;
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      s += Math.abs(g[y * W + x] - g[y * W + x + 1]) + Math.abs(g[y * W + x] - g[(y + 1) * W + x]);
      n++;
    }
  }
  return n ? s / n : 0;
};

/** 分析一支素材給混剪規劃用：語音、畫面動態、品質、相似度簽名、重要度。分析失敗不丟錯，標在 error 上 */
export async function analyzeMixSource(media: MediaItem, onProgress?: (stage: string, p?: number) => void, signal?: AbortSignal): Promise<MixSource & { segments?: Segment[] }> {
  const base: MixSource & { segments?: Segment[] } = {
    id: media.id,
    name: media.name,
    duration: media.duration,
    taken: media.taken ?? null,
    mode: 'full',
    speech: null,
    motion: null,
    quality: { dark: false, blur: false, shaky: false },
    sig: null,
    importance: 0.3,
  };
  try {
    try {
      onProgress?.('分析聲音');
      const r = await analyzeVideo(media, (stage, p) => onProgress?.(stage === 'speech' || stage === 'download' ? '辨識語音' : '分析聲音', p), undefined, signal);
      if (r.hasSpeech && r.keeps.length) {
        const sp = r.analysis?.speech ?? [];
        const kept = sp.filter((g) => r.keeps.some(([a, b]) => g.start < b && g.end > a));
        base.speech = { keeps: r.keeps, score: kept.length ? meanOf(kept.map((g) => g.score)) : 0.5 };
        base.segments = r.segments;
        base.mode = 'speech';
      }
    } catch {
      /* 沒有音軌：改看畫面；但使用者取消的話整個停掉 */
      signal?.throwIfAborted();
    }
    onProgress?.('分析畫面');
    const loaded = await loadVideoForAnalysis(media);
    if (loaded) {
      const { video, duration } = loaded;
      const W = MOTION_WORK_W;
      const H = Math.max(2, Math.round((W * video.videoHeight) / video.videoWidth));
      const n = Math.max(4, Math.min(80, Math.floor(duration / MOTION_STEP)));
      const frames = await sampleGrayFrames(video, 0, duration, n, W, H);
      video.removeAttribute('src');
      const scores = frames.map((g, i) => (i === 0 ? 0 : grayDiff(g, frames[i - 1])));
      base.motion = { dt: duration / n, scores };
      const luma = meanOf(frames.map((g) => meanOf(g)));
      const sharp = meanOf(frames.map((g) => gradient(g, W, H)));
      base.quality = { dark: luma < DARK_LUMA, blur: sharp < BLUR_GRADIENT, shaky: meanOf(scores) > SHAKY_MOTION };
      base.sig = signature(frames[frames.length >> 1], W, H);
      if (base.mode !== 'speech') base.mode = duration <= 1 ? 'full' : 'motion';
      const m = Math.min(1, meanOf(scores) / 20);
      base.importance = base.speech ? 0.55 + 0.45 * base.speech.score : 0.1 + 0.8 * m;
    } else if (base.speech) {
      base.importance = 0.55 + 0.45 * base.speech.score;
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    base.error = (e as Error).message;
  }
  return base;
}

/** 把規劃好的混剪接到主軌最後面：轉場、講話段字幕、日期卡、配樂（長度已對拍的話，音樂第一拍對齊開頭） */
export function applyMixPlan(
  d: ProjectData,
  plan: MixPlan,
  segments: Map<string, Segment[]>,
  mediaOf: (id: string) => MediaItem | undefined,
  opts: { withCaptions: boolean; style?: CaptionStyle; transition: MixSettings['transition']; music?: { media: MediaItem; offset: number; volume?: number } | null; muteBroll?: boolean; titleText?: string; endText?: string },
): ProjectData {
  let clips: VideoClip[] = [...d.clips];
  let captions: Caption[] = [...d.captions];
  const cardTimes: { time: number; text: string }[] = [];
  const startOfMix = mainDuration(clips);
  if (opts.titleText) cardTimes.push({ time: startOfMix, text: opts.titleText });
  for (const item of plan.items) {
    const media = mediaOf(item.id);
    if (!media || !item.ranges.length) continue;
    const base = mainDuration(clips);
    if (item.label && !(opts.titleText && base === startOfMix)) cardTimes.push({ time: base, text: item.label });
    const speed = item.tune?.speed ?? 1;
    // 每支自己的聲音設定優先，沒設定才看整體的「B-roll 靜音」
    const volume = item.tune?.audio === 'mute' ? 0 : item.tune?.audio === 'half' ? 0.5 : item.tune?.audio === 'keep' ? 1 : opts.muteBroll && item.mode !== 'speech' ? 0 : 1;
    const kind = item.tune?.transition ?? opts.transition;
    const newClips: VideoClip[] = item.ranges.map(([a, b], idx) => ({
      id: uid(),
      mediaId: media.id,
      in: a,
      out: b,
      speed,
      volume,
      ...(media.kind === 'image' ? { motion: 'zoomIn' as const } : {}),
      // 轉場只放在這一支的第一段（接到前一支）；同一支裡的幾段沿用整體的轉場
      transition: (idx === 0 ? kind : opts.transition) !== 'none' && clips.length + idx > 0 ? { type: (idx === 0 ? kind : opts.transition) as Exclude<MixSettings['transition'], 'none'>, duration: 0.3 } : undefined,
    }));
    clips = [...clips, ...newClips];
    const segs = segments.get(item.id);
    if (opts.withCaptions && segs?.length) {
      const map = (t: number) => base + toEditedTime(item.ranges, t) / speed;
      for (const s of segs) {
        const start = map(s.start);
        const end = map(s.end);
        if (end - start < 0.2) continue;
        const words = s.words?.map((w) => ({ ...w, start: map(w.start), end: map(w.end) }));
        captions.push(captionFromWords(start, end, s.text, opts.style, words));
      }
    }
  }
  let out: ProjectData = { ...d, clips, captions: captions.sort((a, b) => a.start - b.start) };
  for (const c of cardTimes) {
    const r = addCard(out, 'section', c.time);
    out = { ...r.data, captions: r.data.captions.map((x) => (x.id === r.id ? { ...x, text: c.text } : x)) };
  }
  if (opts.music) {
    const total = mainDuration(out.clips);
    const m = opts.music.media;
    // 音樂比混剪短就重複播放，只有最後一段淡出
    const segs = musicSegments(total - startOfMix, m.duration, opts.music.offset);
    if (segs.length) {
      const media = out.media.some((x) => x.id === m.id) ? out.media : [...out.media, m];
      const audio = segs.map((s, i) => ({ id: uid(), mediaId: m.id, start: startOfMix + s.at, in: s.in, out: s.out, volume: opts.music!.volume ?? 0.6, ...(i === segs.length - 1 ? { fadeOut: 1.5 } : {}), beats: true, role: 'auto' as const }));
      out = { ...out, media, audio: [...out.audio, ...audio] };
    }
  }
  if (opts.endText) {
    const r = addCard(out, 'end', mainDuration(out.clips));
    out = { ...r.data, captions: r.data.captions.map((x) => (x.id === r.id ? { ...x, text: opts.endText! } : x)) };
  }
  return out;
}

export type MixWhere = 'end' | 'playhead' | 'replace';

/**
 * 套用位置：接在最後、插在播放頭（後面的內容往後推）、或取代整條時間軸。
 * 插在播放頭時先在空白專案上排好混剪，再整段插進去，字幕和配樂的時間一起平移。
 */
export function placeMixPlan(d: ProjectData, plan: MixPlan, segments: Map<string, Segment[]>, mediaOf: (id: string) => MediaItem | undefined, opts: Parameters<typeof applyMixPlan>[4] & { where: MixWhere; at: number }): ProjectData {
  if (opts.where === 'end') return applyMixPlan(d, plan, segments, mediaOf, opts);
  const empty: ProjectData = { ...d, clips: [], captions: [], audio: [], stickers: [], overlays: [] };
  if (opts.where === 'replace') return applyMixPlan(empty, plan, segments, mediaOf, opts);
  const mini = applyMixPlan(empty, plan, segments, mediaOf, { ...opts, endText: undefined });
  if (!mini.clips.length) return d;
  const next = placeMain(d, mini.clips, opts.at, 'playhead');
  const t0 = layoutMain(next.clips).find((c) => c.id === mini.clips[0].id)?.start ?? opts.at;
  const media = [...next.media, ...mini.media.filter((m) => !next.media.some((x) => x.id === m.id))];
  const captions = [...next.captions, ...mini.captions.map((c) => ({ ...c, start: c.start + t0, end: c.end + t0, words: c.words?.map((w) => ({ ...w, start: w.start + t0, end: w.end + t0 })) }))].sort((a, b) => a.start - b.start);
  return { ...next, media, captions, audio: [...next.audio, ...mini.audio.map((a) => ({ ...a, start: a.start + t0 }))] };
}
