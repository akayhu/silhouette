import { easeValue, edgeLevel } from './transitionTools';
import { animOut } from './captionExtra.ts';
import { seamGain } from './seam';
import { createToneChain, type Tone, type ToneChain } from './tone';
import { lineOffsets, runsForLine } from './captionSpans';
import { fadeGain } from './fade';
import { frameMetrics, normalizeFrame } from './overlayFrame';
import { blendOf } from './blend';
import { stabAt } from './stabilizeCore';
import { normalizeFix } from './cutoutFix';
import { applyLut, lutIdsIn, lutNow, onLutsLoaded, preloadLuts } from './luts';
import { maskAtProgress, maskedLayer, normalizeMask } from './clipMask';
import { drawScreenEffect } from './screenFx';
import { animPose, STILL } from './elementAnim';
import { drawShape } from './shapes';
import { CutoutMasks } from './cutout';
import { applyChroma } from './chroma';
import { cropRect, poseAt } from './pose';
import { vocalsMedia } from './vocals';
import { drawBackdrop, type BackdropMedia } from './backdrop';
import { volumeAt } from './volumeEnv';
import { gradeLut } from './colorCurves';
import { filterAt } from './filterEnv';
import { trackedAt } from './tracking';
import { countdownNumber, countdownPhase, drawMeter, normalizeMeter, progressOf } from './meter';
import { decodeAudio } from './media';
import { createEqChain, type EqChain } from './eq';
import { createCompChain, type CompChain } from './compressor';
import { drawVisualizer, levelsAt, normalizeViz, type Pcm, type VizSource } from './visualizer';
import { IDENTITY_LUT } from './lutCore';
import type { Eq } from './eq';
import type { VoiceEffect, Caption, ClipMotion, ClipTransform, MediaItem, ClipDenoise, OverlayClip, ProjectData, StickerItem, Transition, TransitionType } from './types';
import { stickerImage, prepareStickers, customImage, prepareCustomStickers } from './stickers';
import { gifBitmapAt, prepareGifs } from './gifFrames.ts';
import { lookFilter } from './stickerExtra.ts';
import { withTonal } from './filterExtra.ts';
import { localCss, localMask, normalizeLocal, scaleAdjust, type LocalAdjust } from './adjustKit.ts';
import { denoiseEnv } from './noiseExtra.ts';
import { envFactor, faceAt, faceEllipse, scaleBeauty } from './beautyExtra.ts';
import { effectStrength, fitBox } from './stickerTools';
import { skinLayer } from './skinProtect';
import { waitForReady } from './exportSupport';
import type { DecodedFrame, FrameDecoder } from './frameDecoder';
import { drawFilterOverlays, filterCss, resolveFilter, type ClipFilter } from './filters';
import { applyErase } from './erase';
import { activeErase } from './eraseTools';
import { applyBeauty, isBeautyOn } from './beauty';
import { createDenoiseChain, type DenoiseChain } from './denoise';
import { createVoiceChain, type VoiceChain } from './voiceFx';
import { captionWords } from './captions';
import { matchEmphasisRanges } from './captionEmphasis';
import { activeClips, audioCategoryOf, clipLength, duckAmountOf, duckGainAt, originalDuckOf, voiceoverRanges, layoutMain, overlayEnd, overlayTransform, totalDuration, transformOf, voiceActivityRanges, type PlacedClip } from './timeline';

interface MediaNode {
  el: HTMLMediaElement;
  gain: GainNode;
  denoise?: DenoiseChain;
  voice?: VoiceChain;
  eq?: EqChain;
  comp?: CompChain;
  tone?: ToneChain;
}

export interface EngineOptions {
  /** true：聲音送到喇叭（預覽）；false：只送到錄製串流（匯出） */
  speakers: boolean;
  watermark: boolean;
  /** 預覽用：有代理檔的影片改播代理檔（匯出一律用原檔） */
  proxy?: boolean;
}

const DRIFT_PLAYING = 0.3;
const DRIFT_PAUSED = 0.03;

/**
 * 依時間軸把畫面畫到 canvas、同步各個 <video>/<audio>。
 * 預覽與匯出共用同一套繪製邏輯，所以匯出結果和預覽一致。
 */
export class Engine {
  readonly ctx: CanvasRenderingContext2D;
  readonly audioCtx = new AudioContext();
  readonly recordDest: MediaStreamAudioDestinationNode;
  private data!: ProjectData;
  private placed: PlacedClip[] = [];
  /** 配樂自動閃避用：有人聲的時間範圍，資料變動時才重算，不用每一格都算 */
  private voiceRanges: ReturnType<typeof voiceActivityRanges> = [];
  private narration: ReturnType<typeof voiceoverRanges> = [];
  /** 每個影片素材最多兩個播放器（key：素材 id#0／#1），相鄰片段輪流使用，轉場時才能同時播放 */
  private videos = new Map<string, MediaNode>();
  private layers: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
  private audios = new Map<string, MediaNode>();
  private fxCanvas: HTMLCanvasElement | null = null;
  /** 人物去背的遮罩 */
  private cutouts = new CutoutMasks();
  /** 去掉背景音樂的片段：播放分離出的人聲，影片本身靜音 */
  private stems = new Map<string, MediaNode>();
  /** 疊加軌每個片段各自一個播放器（同一支影片可以在不同時間同時出現） */
  private overlayNodes = new Map<string, MediaNode>();
  private images = new Map<string, HTMLImageElement>();
  /** 人像背景虛化時暫放去背後前景的畫布 */
  private bokehFg?: HTMLCanvasElement;
  /** 影片背景用的播放器（沒有聲音、循環播放） */
  private bgNodes = new Map<string, MediaNode>();
  private mediaById = new Map<string, MediaItem>();
  /** 按住「比較原圖」時暫時不套用去浮水印 */
  bypassErase = false;
  /** 預覽比較用：before 顯示沒調色的原圖，split 左邊原圖右邊調色後；匯出時一律是 after */
  lookView: 'after' | 'before' | 'split' = 'after';
  private splitCanvas?: HTMLCanvasElement;
  /** 比較原圖時要拿掉哪些處理 */
  private compare: 'filter' | 'beauty' | 'all' = 'filter';
  /** 正在檢視美肌處理範圍的片段 */
  private beautyShow: string | null = null;
  /** 這一格每個片段畫在哪裡（給點畫面取位置用） */
  private placements = new Map<string, { matrix: DOMMatrix; dw: number; dh: number; crop?: { l: number; t: number; r: number; b: number } }>();
  private raf = 0;
  private clockStartWall = 0;
  /** 錄口白時暫時讓專案聲音靜音（避免被麥克風收進去） */
  muted = false;
  private clockStartTime = 0;
  time = 0;
  playing = false;
  /** 逐格匯出：不即時播放，但字幕、貼紙的動畫照時間呈現 */
  offline = false;
  /** 逐格匯出時用來循序解碼影片；沒有或解碼失敗就改用 <video> 跳轉 */
  decoder: FrameDecoder | null = null;
  /** 這一格解碼好的畫面（key：c:片段 id／o:疊加片段 id） */
  private decoded = new Map<string, DecodedFrame>();
  duration = 0;
  onTime?: (t: number) => void;
  onEnded?: () => void;
  /** Export receives playback failures instead of silently recording missing frames/audio. */
  onError?: (error: Error) => void;
  private destroyed = false;
  private offLuts?: () => void;
  private stalled = new WeakMap<HTMLMediaElement, number>();

  constructor(readonly canvas: HTMLCanvasElement, private opts: EngineOptions) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.recordDest = this.audioCtx.createMediaStreamDestination();
    this.offLuts = onLutsLoaded(() => !this.destroyed && !this.playing && this.render());
    // canvas 用到的字型不會自動下載，先載入再重畫
    Promise.all(
      [
        '800 40px "Noto Sans TC"',
        '500 40px "Noto Sans TC"',
        '800 40px "Noto Serif TC"',
        '800 40px "Plus Jakarta Sans"',
        '800 40px "Chiron Hei HK"',
        '800 40px "Chiron Sung HK"',
        '800 40px "Noto Sans HK"',
      ].map((f) =>
        document.fonts.load(f, '片刻剪趣字幕Aa').catch(() => []),
      ),
    ).then(() => !this.destroyed && !this.playing && this.render());
  }

  /** 預覽播放速度（只影響預覽，匯出一律 1×）；播放中換速度時時鐘從現在的位置重新起算 */
  private previewRate = 1;
  setPreviewRate(rate: number) {
    if (this.offline) return;
    const r = Math.min(4, Math.max(0.25, rate));
    if (r === this.previewRate) return;
    if (this.playing) {
      this.clockStartTime = this.time;
      this.clockStartWall = performance.now();
    }
    this.previewRate = r;
    if (this.playing) this.sync();
  }

  /** 獨奏：只聽這一類的聲音（'main' 是影片原聲，其他是音訊軌類別），只影響預覽，不改音量、不影響匯出；null 取消 */
  private solo: string | null = null;
  setSolo(key: string | null) {
    if (this.offline) return;
    this.solo = key;
    if (!this.playing) this.sync();
  }
  private soloMul(key: string) {
    return this.solo === null || this.solo === key ? 1 : 0;
  }

  /** 預覽音量表：把所有聲音接到一個雙聲道分析器（只在預覽用，不影響聲音和匯出） */
  private meter?: { input: GainNode; l: AnalyserNode; r: AnalyserNode; buf: Float32Array<ArrayBuffer> };
  private meterBus(): GainNode {
    if (!this.meter) {
      const input = this.audioCtx.createGain();
      input.channelCount = 2;
      input.channelCountMode = 'explicit';
      input.channelInterpretation = 'speakers';
      const split = this.audioCtx.createChannelSplitter(2);
      const l = this.audioCtx.createAnalyser();
      const r = this.audioCtx.createAnalyser();
      l.fftSize = r.fftSize = 1024;
      input.connect(split);
      split.connect(l, 0);
      split.connect(r, 1);
      this.meter = { input, l, r, buf: new Float32Array(l.fftSize) };
    }
    return this.meter.input;
  }
  /** 左右聲道目前的峰值（0–1，線性）；沒在播就是 0 */
  getLevels(): [number, number] {
    const m = this.meter;
    if (!m || !this.playing) return [0, 0];
    const peak = (a: AnalyserNode) => {
      a.getFloatTimeDomainData(m.buf);
      let p = 0;
      for (let i = 0; i < m.buf.length; i++) p = Math.max(p, Math.abs(m.buf[i]));
      return p;
    };
    return [peak(m.l), peak(m.r)];
  }

  /** 預覽時暫時不畫字幕（看底下的畫面）；只影響預覽 */
  private hideCaptions = false;
  setHideCaptions(on: boolean) {
    if (this.offline) return;
    this.hideCaptions = on;
    if (!this.playing) this.render();
  }

  setBypassErase(on: boolean) {
    this.bypassErase = on;
    if (!this.playing) this.render();
  }

  setLookView(view: 'after' | 'before' | 'split', compare: 'filter' | 'beauty' | 'all' = 'filter') {
    if (this.lookView === view && this.compare === compare) return;
    this.lookView = view;
    this.compare = compare;
    if (!this.playing) this.render();
  }

  setWatermark(on: boolean) {
    this.opts.watermark = on;
    if (!this.playing) this.render();
  }

  /** 播放器實際要載入的網址：預覽時有代理檔就用代理檔 */
  private playUrl(m: MediaItem) {
    return this.opts.proxy && m.kind === 'video' && m.proxy ? m.proxy : m.url;
  }

  setData(data: ProjectData) {
    // 素材網址換了（例如重新提供本機素材）：拿掉舊的播放器，下面會用新網址重建
    const changed = new Set(data.media.filter((m) => this.mediaById.has(m.id) && this.playUrl(this.mediaById.get(m.id)!) !== this.playUrl(m)).map((m) => m.id));
    if (changed.size) {
      const drop = (map: Map<string, MediaNode>, test: (key: string) => boolean) => {
        for (const [key, node] of map) {
          if (!test(key)) continue;
          node.el.pause();
          node.el.removeAttribute('src');
          map.delete(key);
        }
      };
      drop(this.videos, (key) => changed.has(key.split('#')[0]));
      drop(this.audios, (key) => changed.has(data.audio.find((a) => a.id === key)?.mediaId ?? ''));
      drop(this.overlayNodes, (key) => changed.has(data.overlays.find((o) => o.id === key)?.mediaId ?? ''));
      for (const id of changed) this.images.delete(id);
    }
    this.data = data;
    this.placed = layoutMain(data.clips);
    this.voiceRanges = voiceActivityRanges(data);
    this.narration = voiceoverRanges(data);
    this.duration = totalDuration(data);
    const byId = new Map(data.media.map((m) => [m.id, m]));
    this.mediaById = byId;

    for (const c of this.placed) {
      const m = byId.get(c.mediaId);
      const key = slotKey(c);
      if (m?.kind === 'video' && m.url && !this.videos.has(key)) this.videos.set(key, this.mediaNode('video', this.playUrl(m), true));
      const stem = vocalsMedia(c, data.media);
      const current = this.stems.get(key);
      if (current && current.el.src !== stem?.url) {
        current.el.pause();
        current.el.removeAttribute('src');
        this.stems.delete(key);
      }
      if (stem && !this.stems.has(key)) this.stems.set(key, this.mediaNode('audio', stem.url, true));
    }
    for (const m of data.media) {
      if (m.kind === 'image' && m.url && !this.images.has(m.id)) {
        const img = new Image();
        // 允許跨網域圖片（例如圖庫網址）交給 WebGL 美肌與匯出使用
        img.crossOrigin = 'anonymous';
        img.src = m.url;
        img.onload = () => !this.destroyed && !this.playing && this.render();
        this.images.set(m.id, img);
      }
    }
    for (const a of data.audio) {
      const m = byId.get(a.mediaId);
      if (m?.url && !this.audios.has(a.id)) this.audios.set(a.id, this.mediaNode('audio', m.url, true));
    }
    for (const [id, node] of this.audios) {
      if (!data.audio.some((a) => a.id === id)) {
        node.el.pause();
        node.el.removeAttribute('src');
        this.audios.delete(id);
      }
    }
    for (const o of data.overlays ?? []) {
      const m = byId.get(o.mediaId);
      if (m?.kind === 'video' && m.url && !this.overlayNodes.has(o.id)) this.overlayNodes.set(o.id, this.mediaNode('video', this.playUrl(m), true));
    }
    const bgId = data.backdrop?.style === 'video' ? data.backdrop.mediaId : undefined;
    const bgMedia = bgId ? byId.get(bgId) : undefined;
    if (bgId && bgMedia?.kind === 'video' && bgMedia.url && !this.bgNodes.has(bgId)) this.bgNodes.set(bgId, this.mediaNode('video', this.playUrl(bgMedia)));
    for (const [id, node] of this.bgNodes) {
      if (id !== bgId || bgMedia?.kind !== 'video') {
        node.el.pause();
        node.el.removeAttribute('src');
        this.bgNodes.delete(id);
      }
    }
    for (const [id, node] of this.overlayNodes) {
      if (!(data.overlays ?? []).some((o) => o.id === id)) {
        node.el.pause();
        node.el.removeAttribute('src');
        this.overlayNodes.delete(id);
      }
    }
    if (this.time > this.duration) this.time = this.duration;
    if (!this.playing) this.seek(this.time);
  }

  /** 前後試聽：暫時拿掉降噪（只影響預覽） */
  denoiseBypass = false;

  /** withDenoise：主軌、疊加、音訊片段用，插一條可即時調整強度的降噪鏈在聲音來源和音量之間（見 denoise.ts） */
  private mediaNode(kind: 'video' | 'audio', url: string, withDenoise = false): MediaNode {
    const el = document.createElement(kind);
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.src = url;
    el.addEventListener('error', () => this.fail(new Error('素材播放失敗，請重新提供素材後再匯出。')));
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
      // 逐格匯出時由 renderAt 自己畫，不要每次跳轉都多畫一次
      el.addEventListener('seeked', () => !this.destroyed && !this.playing && !this.offline && this.render());
      el.addEventListener('loadeddata', () => !this.destroyed && !this.playing && !this.offline && this.render());
    }
    const gain = this.audioCtx.createGain();
    const source = this.audioCtx.createMediaElementSource(el);
    source.connect(gain);
    gain.connect(this.recordDest);
    if (this.opts.speakers) {
      gain.connect(this.audioCtx.destination);
      gain.connect(this.meterBus());
    }
    const node: MediaNode = { el, gain };
    if (withDenoise) {
      // 聲音依序經過：降噪 → 變聲 → 音量
      Promise.all([createDenoiseChain(this.audioCtx), createVoiceChain(this.audioCtx), createToneChain(this.audioCtx)])
        .then(([chain, voice, tone]) => {
          if (this.destroyed) return;
          // 聲音依序經過：降噪 → 變聲 → 等化器 → 壓縮器 → 音量
          const eq = createEqChain(this.audioCtx);
          const comp = createCompChain(this.audioCtx);
          source.disconnect(gain);
          source.connect(chain.input);
          chain.output.connect(voice.input);
          voice.output.connect(eq.input);
          eq.output.connect(comp.input);
          comp.output.connect(tone.input);
          tone.output.connect(gain);
          node.tone = tone;
          node.denoise = chain;
          node.voice = voice;
          node.eq = eq;
          node.comp = comp;
        })
        .catch(() => {});
    }
    return node;
  }

  async play() {
    if (this.playing) return;
    if (this.time >= this.duration - 0.02) this.time = 0;
    await this.audioCtx.resume();
    if (this.destroyed) return;
    this.playing = true;
    this.clockStartWall = performance.now();
    this.clockStartTime = this.time;
    const tick = () => {
      if (!this.playing) return;
      const t = this.clockStartTime + ((performance.now() - this.clockStartWall) / 1000) * this.previewRate;
      if (t >= this.duration) {
        this.time = this.duration;
        this.pause();
        // Keep the last frame; no clip is active at the exact end time.
        this.onTime?.(this.time);
        this.onEnded?.();
        return;
      }
      this.time = t;
      try {
        this.sync();
        this.render();
        this.onTime?.(t);
      } catch (error) {
        this.pause();
        if (this.onError) this.onError(error instanceof Error ? error : new Error(String(error)));
        else console.error(error);
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.sync();
    this.raf = requestAnimationFrame(tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const n of [...this.videos.values(), ...this.audios.values(), ...this.overlayNodes.values(), ...this.stems.values()]) n.el.pause();
  }

  seek(t: number) {
    this.time = Math.max(0, Math.min(t, this.duration));
    if (this.playing) {
      this.clockStartWall = performance.now();
      this.clockStartTime = this.time;
    }
    this.sync();
    this.render();
    this.onTime?.(this.time);
  }

  /** Validate all used video, audio, images and stickers, including the initial seek. */
  async ready(signal?: AbortSignal) {
    const nodes = [...this.videos.values(), ...this.overlayNodes.values(), ...this.audios.values(), ...this.stems.values(), ...this.bgNodes.values()];
    const mediaWait = ({ el }: MediaNode) => {
      const item = this.data.media.find((m) => [m.url, m.proxy].some((u) => u && new URL(u, document.baseURI).href === el.src));
      return waitForReady(el, ['canplay', 'seeked', 'loadeddata'],
        () => el.readyState >= 3 && !el.seeking, () => !!el.error,
        `素材「${item?.name ?? '影音'}」`, signal);
    };
    const images = [...this.images.values()];
    await Promise.all([
      prepareStickers(this.data.stickers.filter((s) => !s.shape && !s.effect && !s.viz && !s.meter && !s.mediaId).map((s) => s.stickerId), signal),
      prepareCustomStickers(this.data.stickers.flatMap((s) => (s.mediaId ? this.mediaById.get(s.mediaId)?.url ?? [] : [])), signal),
      prepareGifs(this.data.stickers.flatMap((s) => (s.mediaId ? this.mediaById.get(s.mediaId)?.url ?? [] : []))),
      preloadLuts(lutIdsIn(this.data)),
      this.preloadPcm(),
      ...nodes.map(mediaWait),
      ...images.map((img) => waitForReady(img, ['load'],
        () => img.complete && img.naturalWidth > 0, () => img.complete && !img.naturalWidth,
        '圖片或貼紙', signal)),
    ]);
    this.seek(this.time);
    await Promise.all(nodes.map(mediaWait));
    this.render();
  }

  /** 圖片或影片背景這一刻要畫的畫面（影片會從頭循環） */
  private backdropSource(): BackdropMedia | null {
    const b = this.data?.backdrop;
    if (!b?.mediaId) return null;
    if (b.style === 'image') {
      const img = this.images.get(b.mediaId);
      return img?.complete && img.naturalWidth ? { el: img, size: [img.naturalWidth, img.naturalHeight] } : null;
    }
    if (b.style !== 'video') return null;
    const decoded = this.offline && this.decoded.get('b:bg');
    if (decoded) return decoded;
    const v = this.bgNodes.get(b.mediaId)?.el as HTMLVideoElement | undefined;
    return v && v.readyState >= 2 && v.videoWidth ? { el: v, size: [v.videoWidth, v.videoHeight] } : null;
  }

  /** 影片背景在時間 t 該播到素材的第幾秒（長度不夠就循環） */
  private backdropTime(t: number): number {
    const m = this.data.backdrop?.mediaId ? this.mediaById.get(this.data.backdrop.mediaId) : undefined;
    const length = m?.duration ?? 0;
    return length > 0.1 ? t % length : 0;
  }

  // ---------- 音樂波形用的聲音資料 ----------
  private pcm = new Map<string, Pcm>();
  private pcmLoading = new Map<string, Promise<void>>();

  /** 有放音樂波形時，先把會發聲的素材解碼好（匯出前一定要等它，才不會有幾格是空的） */
  private preloadPcm(): Promise<unknown> {
    if (!this.data?.stickers?.some((s) => s.viz)) return Promise.resolve();
    const ids = new Set<string>();
    for (const a of this.data.audio) ids.add(a.mediaId);
    for (const c of this.data.clips) if (c.volume > 0) ids.add(c.mediaId);
    for (const o of this.data.overlays ?? []) if (o.volume > 0) ids.add(o.mediaId);
    return Promise.all([...ids].map((id) => this.loadPcm(id)));
  }

  private loadPcm(id: string): Promise<void> {
    if (this.pcm.has(id)) return Promise.resolve();
    let p = this.pcmLoading.get(id);
    if (!p) {
      const m = this.mediaById.get(id);
      p =
        m && m.kind !== 'image' && m.url
          ? decodeAudio(m.url)
              .then((buf) => void this.pcm.set(id, { data: buf.getChannelData(0), rate: buf.sampleRate }))
              .catch(() => {})
          : Promise.resolve();
      this.pcmLoading.set(id, p);
      void p.then(() => !this.destroyed && !this.playing && this.render());
    }
    return p;
  }

  /** 這一刻聽得到的聲音：音訊軌、主軌片段和疊加片段的原聲 */
  private vizSources(t: number): VizSource[] {
    const out: VizSource[] = [];
    const add = (mediaId: string, pos: number, gain: number) => {
      if (gain <= 0) return;
      const pcm = this.pcm.get(mediaId);
      if (pcm) out.push({ pcm, pos, gain });
      else void this.loadPcm(mediaId);
    };
    for (const a of this.data.audio) {
      const speed = a.speed ?? 1;
      if (t >= a.start && t < a.start + clipLength(a)) add(a.mediaId, a.in + (t - a.start) * speed, a.volume * volumeAt(a.volEnv, a.in + (t - a.start) * speed));
    }
    for (const c of activeClips(this.placed, t)) {
      const pos = c.in + (t - c.start) * c.speed;
      if (this.mediaById.get(c.mediaId)?.kind === 'video') add(c.mediaId, pos, c.volume * volumeAt(c.volEnv, pos));
    }
    for (const o of this.data.overlays ?? []) {
      if (t >= o.start && t < overlayEnd(o) && this.mediaById.get(o.mediaId)?.kind === 'video') add(o.mediaId, o.in + (t - o.start) * o.speed, o.volume);
    }
    return out;
  }

  private fail(error: Error) {
    if (this.destroyed || !this.onError) return;
    this.pause();
    this.onError(error);
  }

  private syncNode(node: MediaNode, target: number, rate: number, volume: number, denoise?: ClipDenoise, voice?: VoiceEffect, eq?: Eq, comp?: number, tone?: Tone, progress = 0, envShift = 0) {
    const { el } = node;
    node.gain.gain.value = this.muted ? 0 : volume * edgeLevel(this.data.edgeFade, this.time, this.duration);
    node.denoise?.set(this.denoiseBypass && !this.offline ? undefined : denoise);
    // 強度曲線：處理後與原聲的比例（沒有曲線就是全處理）
    node.denoise?.blend(denoiseEnv(denoise?.env, target + envShift));
    node.voice?.set(voice);
    node.eq?.set(eq);
    node.comp?.set(comp);
    node.tone?.set(tone, progress);
    const shown = rate * this.previewRate;
    if (el.playbackRate !== shown) el.playbackRate = shown;
    const drift = Math.abs(el.currentTime - target);
    if (this.playing) {
      if (this.onError && (el.readyState < 2 || el.seeking || (el.ended && target < el.duration - 0.1))) {
        const since = this.stalled.get(el) ?? performance.now();
        this.stalled.set(el, since);
        if (performance.now() - since > 1500) throw new Error('素材播放或跳轉停滯，請確認素材可播放，或改用 720p 重試。');
      } else this.stalled.delete(el);
      if (el.paused) {
        if (drift > DRIFT_PAUSED) el.currentTime = target;
        el.play().catch(() => this.fail(new Error('瀏覽器無法播放素材，請確認素材格式，並保持分頁在前景後重試。')));
      } else if (drift > DRIFT_PLAYING) {
        el.currentTime = target;
      }
    } else {
      if (!el.paused) el.pause();
      if (drift > DRIFT_PAUSED) el.currentTime = target;
    }
  }

  private sync() {
    const t = this.time;
    const active = activeClips(this.placed, t);
    const p = transitionProgress(active, t);
    const used = new Set<string>();
    const playingStems = new Set<MediaNode>();
    active.forEach((c, i) => {
      const node = this.videos.get(slotKey(c));
      if (!node) return;
      // 轉場中聲音交叉淡化
      const seamMul = this.data.seam ? seamGain(t - c.start, c.end - c.start, this.data.seam, c.index > 0 && c.overlap === 0, !!this.placed[c.index + 1] && this.placed[c.index + 1].overlap === 0) : 1;
      const fade = (active.length === 2 ? (i === 0 ? 1 - p : p) : 1) * seamMul;
      const source = c.in + (t - c.start) * c.speed;
      const stem = this.stems.get(slotKey(c));
      const env = volumeAt(c.volEnv, source) * duckGainAt(this.narration, t, originalDuckOf(this.data));
      this.syncNode(node, source, c.speed, stem ? 0 : c.volume * fade * env * this.soloMul('main'), c.denoise, c.voice, c.eq, c.comp, c.tone, (t - c.start) / Math.max(0.001, c.end - c.start));
      if (stem) {
        this.syncNode(stem, source - c.vocals!.from, c.speed, c.volume * fade * env * this.soloMul('main'), c.denoise, c.voice, c.eq, c.comp, c.tone, (t - c.start) / Math.max(0.001, c.end - c.start), c.vocals!.from);
        playingStems.add(stem);
      }
      used.add(slotKey(c));
    });
    for (const stem of this.stems.values()) if (!playingStems.has(stem) && !stem.el.paused) stem.el.pause();
    // 預先把下一段跳到開頭，接續時不會卡
    const next = this.placed.find((c) => c.start > t && c.start - t < 1.2 && !used.has(slotKey(c)));
    if (next) {
      const node = this.videos.get(slotKey(next));
      if (node) {
        if (!node.el.paused) node.el.pause();
        if (!node.el.seeking && Math.abs(node.el.currentTime - next.in) > 0.05) node.el.currentTime = next.in;
        used.add(slotKey(next));
      }
    }
    for (const [key, node] of this.videos) if (!used.has(key) && !node.el.paused) node.el.pause();
    // 疊加軌：在時間內就播放，快開始前先跳到開頭
    for (const o of this.data.overlays ?? []) {
      const node = this.overlayNodes.get(o.id);
      if (!node) continue;
      if (t >= o.start && t < overlayEnd(o)) this.syncNode(node, o.in + (t - o.start) * o.speed, o.speed, o.volume * this.soloMul('main') * duckGainAt(this.narration, t, originalDuckOf(this.data)), o.denoise);
      else {
        if (!node.el.paused) node.el.pause();
        if (o.start > t && o.start - t < 1.2 && !node.el.seeking && Math.abs(node.el.currentTime - o.in) > 0.05) node.el.currentTime = o.in;
      }
    }
    for (const node of this.bgNodes.values()) this.syncNode(node, this.backdropTime(t), 1, 0);
    // 配樂自動閃避：有人聲的時間範圍配樂音量自動降低，沒人聲時回升，不用使用者自己調
    for (const a of this.data.audio) {
      const node = this.audios.get(a.id);
      if (!node) continue;
      const speed = a.speed ?? 1;
      const len = clipLength(a);
      const local = t - a.start;
      if (local >= 0 && local < len) {
        const fade = fadeGain(a, local, len);
        const cat = audioCategoryOf(this.mediaById.get(a.mediaId));
        const isMusic = cat === 'music';
        const duck = isMusic ? duckGainAt(this.voiceRanges, t, duckAmountOf(this.data)) : 1;
        this.syncNode(node, a.in + local * speed, speed, a.volume * this.soloMul(cat) * Math.max(0, fade) * duck * volumeAt(a.volEnv, a.in + local * speed), a.denoise, a.voice, a.eq, a.comp, a.tone, local / Math.max(0.001, len));
      } else if (!node.el.paused) node.el.pause();
    }
  }

  render(): boolean {
    if (this.lookView !== 'split' || this.offline) return this.paint();
    this.lookView = 'before';
    const ok = this.paint();
    if (ok) {
      const half = (this.splitCanvas ??= document.createElement('canvas'));
      half.width = this.canvas.width;
      half.height = this.canvas.height;
      half.getContext('2d')!.drawImage(this.canvas, 0, 0);
    }
    this.lookView = 'split';
    if (!ok) return false;
    this.lookView = 'after';
    const done = this.paint();
    this.lookView = 'split';
    const { ctx, canvas } = this;
    const mid = Math.round(canvas.width / 2);
    ctx.drawImage(this.splitCanvas!, 0, 0, mid, canvas.height, 0, 0, mid, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(mid - 1, 0, 2, canvas.height);
    return done;
  }

  /** 原圖比較時整個略過調色 */
  private lookOf(f: ClipFilter | undefined, t: number) {
    return this.lookView === 'before' && this.compare !== 'beauty' && !this.offline ? undefined : filterAt(f, t);
  }

  /** 美肌；比較原圖時略過，檢視處理範圍只在預覽 */
  private beautified(el: CanvasImageSource, item: PlacedClip | OverlayClip, w: number, h: number): CanvasImageSource {
    if (!item.beauty || (this.lookView === 'before' && this.compare !== 'filter' && !this.offline)) return el;
    const at = item.in + (this.time - item.start) * item.speed;
    // 強度曲線：所有數值乘上這一刻的倍數
    const b = scaleBeauty(item.beauty, envFactor(item.beauty.env, at));
    const face = b.faceOnly ? faceAt(b.faces, at) : null;
    return applyBeauty(el, w, h, b, {
      time: at,
      face: face ? faceEllipse(face, !!b.faceNeck) : null,
      person: b.person ? this.cutouts.maskOf(item.id) : undefined,
      show: !this.offline && this.beautyShow === item.id,
    });
  }

  /** 畫布上的點（像素）落在這個片段原始畫面的哪裡（0～1）；沒畫出這個片段或點在外面回傳 null */
  sourcePointAt(id: string, x: number, y: number): { u: number; v: number } | null {
    const p = this.placements.get(id);
    if (!p) return null;
    const at = p.matrix.inverse().transformPoint({ x, y });
    const c = p.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const nu = at.x / p.dw + 0.5;
    const nv = at.y / p.dh + 0.5;
    if (nu < 0 || nu > 1 || nv < 0 || nv > 1) return null;
    return { u: c.l + nu * (1 - c.l - c.r), v: c.t + nv * (1 - c.t - c.b) };
  }

  setBeautyShow(id: string | null) {
    if (this.beautyShow === id) return;
    this.beautyShow = id;
    if (!this.playing && !this.offline) this.render();
  }

  private paint(): boolean {
    if (!this.data) return false;
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    this.placements.clear();
    const active = activeClips(this.placed, this.time);
    const sources = active.map((c) => this.frameSource(c));
    // 影片還在跳轉時保留上一格畫面，避免閃白
    const overlays = (this.data.overlays ?? []).filter((o) => this.time >= o.start && this.time < overlayEnd(o)).sort((a, b) => a.lane - b.lane);
    const overlaySources = overlays.map((o) => this.overlaySource(o));
    if (sources.some((s) => !s) || overlaySources.some((s) => !s)) return false;
    // 預覽：遮罩在背景算，算好之前用上一格的；逐格匯出時 renderAt 已經先算好
    if (!this.offline) {
      for (const { id, source, key } of this.cutoutTargets(active, sources, overlays, overlaySources)) {
        void this.cutouts
          .update(id, source, key)
          ?.then(() => !this.destroyed && !this.playing && !this.offline && this.render())
          .catch((error) => console.warn(error));
      }
    }

    ctx.save();
    if (this.data.backdrop) drawBackdrop(ctx, this.data.backdrop, W, H, this.backdropSource(), this.time);
    else {
      ctx.fillStyle = '#ece9e2';
      ctx.fillRect(0, 0, W, H);
    }

    if (active.length === 1) {
      this.drawClip(ctx, active[0], sources[0]!, W, H);
    } else if (active.length === 2) {
      // 轉場：兩段各畫到自己的圖層，再依轉場效果合成
      this.layers ??= [document.createElement('canvas'), document.createElement('canvas')];
      const [la, lb] = this.layers.map((l) => {
        if (l.width !== W) l.width = W;
        if (l.height !== H) l.height = H;
        return l;
      });
      this.drawClip(la.getContext('2d')!, active[0], sources[0]!, W, H);
      this.drawClip(lb.getContext('2d')!, active[1], sources[1]!, W, H);
      composite(ctx, la, lb, active[1].transition, transitionProgress(active, this.time), W, H);
    }

    // 疊加軌：依層級由下往上畫在主軌之上
    const hidden = this.data.hidden ?? {};
    if (!hidden.overlay) overlays.forEach((o, i) => this.drawOverlay(ctx, o, overlaySources[i]!, W, H));

    // 畫面特效只作用在影像上，之後畫的貼紙和字幕不受影響
    for (const fx of hidden.sticker ? [] : this.data.stickers ?? []) {
      if (!fx.effect || this.time < fx.start || this.time >= fx.end) continue;
      if (fx.effect.kind === 'look' && this.lookView === 'before' && !this.offline) continue;
      drawScreenEffect(ctx, { ...fx.effect, strength: effectStrength(fx.effect, this.time - fx.start, fx.end - fx.start) }, this.time - fx.start, W, H, () => {
        this.fxCanvas ??= document.createElement('canvas');
        if (this.fxCanvas.width !== W) this.fxCanvas.width = W;
        if (this.fxCanvas.height !== H) this.fxCanvas.height = H;
        return this.fxCanvas;
      });
    }

    // 貼紙在影像之上、字幕之下
    for (const st of hidden.sticker ? [] : this.data.stickers ?? []) {
      if (st.effect || this.time < st.start || this.time >= st.end) continue;
      const viz = normalizeViz(st.viz);
      const meter = normalizeMeter(st.meter);
      const redraw = () => !this.destroyed && !this.playing && this.render();
      const own = st.mediaId ? this.mediaById.get(st.mediaId)?.url : undefined;
      const img = st.shape || viz || meter ? null : st.mediaId ? (own ? customImage(own, redraw) : null) : stickerImage(st.stickerId, redraw);
      if (!img && !st.shape && !viz && !meter) continue;
      const pose = stickerPose(st, this.time, W, H, this.playing || this.offline);
      ctx.save();
      const an = this.playing || this.offline ? animPose(st.anim, this.time - st.start, st.end - st.start) : STILL;
      ctx.globalAlpha = st.opacity * pose.alpha * an.alpha;
      ctx.translate(pose.cx + an.dx * W, pose.cy + an.dy * H);
      ctx.rotate(((pose.rotation + an.rotation) * Math.PI) / 180);
      ctx.scale(an.scale, an.scale);
      if (st.flipX) ctx.scale(-1, 1);
      const look = lookFilter(st, W / 1080);
      if (look) ctx.filter = look;
      if (meter) {
        const length = st.end - st.start;
        drawMeter(ctx, meter, progressOf(this.time - st.start, length), countdownNumber(this.time - st.start, length), pose.size, countdownPhase(this.time - st.start, length));
      } else if (viz) drawVisualizer(ctx, viz, levelsAt(this.vizSources(this.time), viz.count), pose.size);
      else if (st.shape) drawShape(ctx, st.shape, pose.size);
      else {
        // 上傳的 GIF 動圖：依貼紙開始後的時間畫對應那一格
        const gif = own ? gifBitmapAt(own, this.time - st.start, redraw) : null;
        const source: CanvasImageSource = gif ?? img!;
        const [w, h] = gif ? fitBox(gif.width, gif.height, pose.size) : fitBox(img!.naturalWidth, img!.naturalHeight, pose.size);
        ctx.drawImage(source, -w / 2, -h / 2, w, h);
      }
      ctx.restore();
    }

    const activeCaptions = hidden.caption || (this.hideCaptions && !this.offline) ? [] : this.data.captions.filter((c) => this.time >= c.start && this.time < c.end);
    const yOffsets = activeCaptions.length > 1 ? resolveCaptionOverlap(activeCaptions, W, H) : null;
    for (const c of activeCaptions) {
      drawCaption(ctx, c, this.time, W, H, this.playing || this.offline, yOffsets?.get(c.id) ?? 0);
    }
    const level = edgeLevel(this.data.edgeFade, this.time, this.duration);
    if (level < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - level;
      ctx.fillStyle = this.data.edgeFade?.white ? '#ffffff' : '#000000';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (this.opts.watermark) drawWatermark(ctx, W, H);
    ctx.restore();
    return true;
  }

  /**
   * 逐格匯出用：把畫面準確畫成時間 t 的那一格。
   * 每個用到的影片先精準跳到該格、等畫面解碼好才畫，不受電腦忙碌或分頁在背景影響。
   */
  /** 時間 t 畫面上會出現的影片，以及各自要取素材的第幾秒（key：c:片段 id／o:疊加片段 id） */
  videoTargets(t: number) {
    const targets: { key: string; url: string; el: HTMLMediaElement; time: number }[] = [];
    for (const c of activeClips(this.placed, t)) {
      const node = this.videos.get(slotKey(c));
      const url = this.mediaById.get(c.mediaId)?.url;
      if (node && url) targets.push({ key: 'c:' + c.id, url, el: node.el, time: c.in + (t - c.start) * c.speed });
    }
    for (const o of this.data.overlays ?? []) {
      const node = this.overlayNodes.get(o.id);
      const url = this.mediaById.get(o.mediaId)?.url;
      if (node && url && t >= o.start && t < overlayEnd(o)) targets.push({ key: 'o:' + o.id, url, el: node.el, time: o.in + (t - o.start) * o.speed });
    }
    const bd = this.data.backdrop;
    const bgNode = bd?.style === 'video' && bd.mediaId ? this.bgNodes.get(bd.mediaId) : undefined;
    const bgUrl = bd?.mediaId ? this.mediaById.get(bd.mediaId)?.url : undefined;
    if (bgNode && bgUrl) targets.push({ key: 'b:bg', url: bgUrl, el: bgNode.el, time: this.backdropTime(t) });
    return targets;
  }

  async renderAt(t: number, signal?: AbortSignal) {
    this.offline = true;
    this.time = Math.max(0, Math.min(t, this.duration));
    const targets = this.videoTargets(this.time);
    this.decoded.clear();
    await Promise.all(
      targets.map(async ({ key, url, el, time }) => {
        const frame = this.decoder ? await this.decoder.frameAt(key, url, time) : null;
        const at = Math.max(0, Math.min(time, Number.isFinite(el.duration) ? el.duration - 0.001 : time));
        if (frame) return void this.decoded.set(key, frame);
        if (!el.paused) el.pause();
        if (!el.seeking && el.readyState >= 2 && Math.abs(el.currentTime - at) < 0.0005) return;
        el.currentTime = at;
        return waitForReady(el, ['seeked'], () => !el.seeking && el.readyState >= 2, () => !!el.error, '影片素材', signal, 20_000);
      }),
    );
    // 去背的片段要等這一格的遮罩算好才畫
    const active = activeClips(this.placed, this.time);
    const overlays = (this.data.overlays ?? []).filter((o) => this.time >= o.start && this.time < overlayEnd(o));
    for (const { id, source, key } of this.cutoutTargets(active, active.map((c) => this.frameSource(c)), overlays, overlays.map((o) => this.overlaySource(o)))) {
      await this.cutouts.exact(id, source, key);
    }
    if (!this.render()) throw new Error(`第 ${this.time.toFixed(2)} 秒的畫面無法取得，請確認素材可播放後重試。`);
  }

  /** 這一刻需要去背的片段和它目前的畫面 */
  private cutoutTargets(
    clips: PlacedClip[],
    sources: ({ el: CanvasImageSource } | null)[],
    overlays: OverlayClip[],
    overlaySources: ({ el: CanvasImageSource } | null)[],
  ) {
    return [...clips.map((c, i) => [c, sources[i]] as const), ...overlays.map((o, i) => [o, overlaySources[i]] as const)].flatMap(([item, source]) => {
      if (!(item.cutout || (item.beauty?.person && isBeautyOn(item.beauty))) || !source) return [];
      const frame = this.offline ? this.time : ((source.el as Partial<HTMLVideoElement>).currentTime ?? 0);
      return [{ id: item.id, source: source.el, key: `${item.mediaId}:${frame.toFixed(3)}` }];
    });
  }

  /** 畫一個片段的畫面：模糊背景＋依畫面設定擺放的影像（含去浮水印） */
  private drawClip(ctx: CanvasRenderingContext2D, clip: PlacedClip, source: { el: CanvasImageSource; size: [number, number] }, W: number, H: number) {
    const [sw, sh] = source.size;
    const pose = poseAt(clip.keyframes, clip.in + (this.time - clip.start) * clip.speed);
    const tf = { ...transformOf(clip), ...pose };
    const { cx, cy, dw, dh } = drawnRect(tf, sw, sh, W, H);
    // 去浮水印、美肌、摳像處理的是整張畫面，大小要依裁切前換算
    const fullW = dw / cropRect(tf.crop, 1, 1).sw;
    const fullH = dh / cropRect(tf.crop, 1, 1).sh;
    // 去浮水印：以輸出大小處理（不超過原始解析度），預覽與匯出都套用
    let el: CanvasImageSource = source.el;
    const regions = activeErase(this.mediaById.get(clip.mediaId)?.erase, clip.in + (this.time - clip.start) * clip.speed);
    if (regions.length && !this.bypassErase) {
      el = applyErase(source.el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), regions);
    }
    // 美肌：在 GPU 上處理，尺寸同去浮水印（不超過原始解析度）
    el = this.beautified(el, clip, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))));
    if (clip.chroma) el = applyChroma(el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), clip.chroma);
    if (clip.cutout) el = this.cutouts.apply(clip.id, el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), normalizeFix(clip.cutoutFix));
    const flt = this.lookOf(clip.filter, clip.in + (this.time - clip.start) * clip.speed);
    const ungraded = el;
    el = this.graded(el, flt, sw, sh, fullW, fullH);
    // 人像背景虛化：先把去背後的前景複製一份（調色用的共用畫布馬上會被下一次調色蓋掉），再另外算一份調過色的原始畫面當背景
    let bokeh: CanvasImageSource | null = null;
    const blurAmount = clip.cutout && clip.cutoutBlur ? Math.min(100, Math.max(0, clip.cutoutBlur)) : 0;
    if (blurAmount > 0 && (el as HTMLCanvasElement).width) {
      const fg = (this.bokehFg ??= document.createElement('canvas'));
      fg.width = (el as HTMLCanvasElement).width;
      fg.height = (el as HTMLCanvasElement).height;
      fg.getContext('2d')!.drawImage(el, 0, 0);
      bokeh = this.graded(source.el, flt, sw, sh, fullW, fullH);
      el = fg;
    }
    const from = sourceRect(el, tf.crop);
    // 濾鏡：CSS 濾鏡處理亮度／對比／飽和等，其餘用疊加層
    const fp = resolveFilter(flt);
    const css = filterCss(fp);
    ctx.save();
    applyClipRegion(ctx, tf.clipRegion, W, H);
    // 背景：使用者選了純色／漸層／圓點就畫它；沒選就把同一畫面放大模糊，避免黑邊
    if (this.data?.backdrop) drawBackdrop(ctx, this.data.backdrop, W, H, this.backdropSource(), this.time);
    else if (clip.chroma || clip.cutout) {
      // 摳掉的地方不能再墊同一個畫面（綠色又會出現）
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, W, H);
    } else {
      const cover = Math.max(W / sw, H / sh);
      ctx.filter = `blur(${Math.round(W / 24)}px) brightness(0.9) ${css}`;
      ctx.save();
      // 模糊背景跟著翻轉，才和前景是同一個方向
      ctx.translate(W / 2, H / 2);
      ctx.scale(tf.flipX ? -1 : 1, tf.flipY ? -1 : 1);
      ctx.drawImage(el, ...from, (-sw * cover) / 2 - 20, (-sh * cover) / 2 - 20, sw * cover + 40, sh * cover + 40);
      ctx.restore();
    }
    ctx.filter = css || 'none';
    const mo = motionAt(clip.motion, this.time - clip.start, clip.end - clip.start);
    // 進出場動畫只在播放和匯出時套用，暫停編輯時看得到完整畫面
    const an = this.playing || this.offline ? animPose(clip.anim, this.time - clip.start, clip.end - clip.start) : STILL;
    ctx.translate(cx + (mo.dx + an.dx) * W, cy + (mo.dy + an.dy) * H);
    ctx.rotate(((tf.rotation + an.rotation) * Math.PI) / 180);
    ctx.scale(an.scale, an.scale);
    ctx.globalAlpha *= an.alpha;
    ctx.scale(mo.scale * (tf.flipX ? -1 : 1), mo.scale * (tf.flipY ? -1 : 1));
    ctx.scale(pose?.sx ?? 1, pose?.sy ?? 1);
    ctx.globalAlpha *= pose?.opacity ?? 1;
    const mask = maskAtProgress(normalizeMask(clip.mask), (this.time - clip.start) / Math.max(0.001, clip.end - clip.start));
    // 防手震：放大一點蓋住邊緣，再依這一格抖動的方向往回補
    const st = stabAt(clip.stab, clip.mediaId, clip.in + (this.time - clip.start) * clip.speed);
    ctx.save();
    if (st) {
      ctx.scale(st.zoom, st.zoom);
      ctx.translate(st.dx * dw, st.dy * dh);
    }
    if (bokeh) {
      // 背景：同一畫面放大一點（避免邊緣露出）再模糊，位置和前景完全對齊
      ctx.save();
      ctx.filter = `blur(${Math.max(1, Math.round((blurAmount / 100) * dw * 0.03))}px) ${css}`.trim();
      ctx.drawImage(bokeh, ...sourceRect(bokeh, tf.crop), -dw * 0.52, -dh * 0.52, dw * 1.04, dh * 1.04);
      ctx.restore();
    }
    this.placements.set(clip.id, { matrix: ctx.getTransform(), dw, dh, crop: tf.crop });
    if (mask) ctx.drawImage(maskedLayer(el, from, dw, dh, mask), -dw / 2, -dh / 2, dw, dh);
    else {
      ctx.drawImage(el, ...from, -dw / 2, -dh / 2, dw, dh);
      const local = normalizeLocal(flt?.local);
      if (local) this.drawLocal(ctx, el, from, dw, dh, local, css);
    }
    ctx.restore();
    ctx.filter = 'none';
    overlaysWithSkin(ctx, mask ? undefined : flt, fp, ungraded, tf.crop, dw, dh, this.time, () => {
      if (!st) return;
      ctx.scale(st.zoom, st.zoom);
      ctx.translate(st.dx * dw, st.dy * dh);
    });
    ctx.restore();
  }

  private localLayer?: HTMLCanvasElement;
  /** 局部調整：把同一畫面多套一層曝光／對比／飽和，只留漸層範圍內的部分蓋回去（在已套好的變形裡畫） */
  private drawLocal(ctx: CanvasRenderingContext2D, el: CanvasImageSource, from: number[], dw: number, dh: number, local: LocalAdjust, css: string) {
    const layer = (this.localLayer ??= document.createElement('canvas'));
    layer.width = Math.max(2, Math.min(1280, Math.round(dw)));
    layer.height = Math.max(2, Math.round((layer.width * dh) / Math.max(1, dw)));
    const g = layer.getContext('2d')!;
    g.filter = `${css} ${localCss(local)}`.trim() || 'none';
    (g.drawImage as (...a: unknown[]) => void)(el, ...from, 0, 0, layer.width, layer.height);
    g.filter = 'none';
    const m = localMask(local, layer.width, layer.height);
    const grad = m.kind === 'linear' ? g.createLinearGradient(m.x0, m.y0, m.x1, m.y1) : g.createRadialGradient(m.cx, m.cy, m.r0, m.cx, m.cy, m.r1);
    grad.addColorStop(0, `rgba(0,0,0,${m.a0})`);
    grad.addColorStop(1, `rgba(0,0,0,${m.a1})`);
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = grad;
    g.fillRect(0, 0, layer.width, layer.height);
    g.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.filter = 'none';
    ctx.drawImage(layer, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  /** 套上匯入的調色檔（.cube）；調色檔還在載入就先用原畫面，載入完成會自動重畫 */
  private graded(el: CanvasImageSource, filter: ClipFilter | undefined, sw: number, sh: number, fullW: number, fullH: number): CanvasImageSource {
    filter = scaleAdjust(filter);
    const sharpen = Math.min(1, Math.max(0, (filter?.sharpen ?? 0) / 100));
    const clarity = Math.min(1, Math.max(0, (filter?.clarity ?? 0) / 100));
    const curves = withTonal(filter?.curves, filter?.highlights, filter?.shadows, filter);
    const extra = { vibrance: (filter?.vibrance ?? 0) / 100, dehaze: (filter?.dehaze ?? 0) / 100 };
    if (!filter?.lut && !curves && !filter?.hsl && !filter?.wheels && !sharpen && !clarity && !extra.vibrance && !extra.dehaze) return el;
    const cube = filter?.lut ? lutNow(filter.lut) : undefined;
    if (filter?.lut && !cube) return el;
    const grade = gradeLut(curves, cube, filter?.lutAmount ?? 1, filter?.hsl, filter?.wheels, extra);
    if (!grade && !sharpen && !clarity) return el;
    // 只銳化時用一張沒有效果的小查表墊著
    return applyLut(el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), grade?.lut ?? IDENTITY_LUT, grade?.amount ?? 0, sharpen, clarity);
  }

  private overlaySource(o: OverlayClip): { el: CanvasImageSource; size: [number, number] } | null {
    const decoded = this.offline && this.decoded.get('o:' + o.id);
    if (decoded) return decoded;
    const v = this.overlayNodes.get(o.id)?.el as HTMLVideoElement | undefined;
    if (v && v.readyState >= 2 && v.videoWidth) return { el: v, size: [v.videoWidth, v.videoHeight] };
    const img = this.images.get(o.mediaId);
    if (img?.complete && img.naturalWidth) return { el: img, size: [img.naturalWidth, img.naturalHeight] };
    return null;
  }

  /** 疊加片段：不畫模糊背景，依位置／縮放／旋轉／透明度直接疊上去 */
  private drawOverlay(ctx: CanvasRenderingContext2D, o: OverlayClip, source: { el: CanvasImageSource; size: [number, number] }, W: number, H: number) {
    const [sw, sh] = source.size;
    const pose = poseAt(o.keyframes, o.in + (this.time - o.start) * o.speed);
    const tf = { ...overlayTransform(o), ...pose };
    const { cx, cy, dw, dh } = drawnRect(tf, sw, sh, W, H);
    const fullW = dw / cropRect(tf.crop, 1, 1).sw;
    const fullH = dh / cropRect(tf.crop, 1, 1).sh;
    let el: CanvasImageSource = source.el;
    const regions = activeErase(this.mediaById.get(o.mediaId)?.erase, o.in + (this.time - o.start) * o.speed);
    if (regions.length && !this.bypassErase) {
      el = applyErase(source.el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), regions);
    }
    el = this.beautified(el, o, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))));
    if (o.chroma) el = applyChroma(el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), o.chroma);
    if (o.cutout) el = this.cutouts.apply(o.id, el, Math.max(2, Math.round(Math.min(sw, fullW))), Math.max(2, Math.round(Math.min(sh, fullH))), normalizeFix(o.cutoutFix));
    const oflt = this.lookOf(o.filter, o.in + (this.time - o.start) * o.speed);
    const ungraded = el;
    el = this.graded(el, oflt, sw, sh, fullW, fullH);
    const fp = resolveFilter(oflt);
    ctx.save();
    applyClipRegion(ctx, tf.clipRegion, W, H);
    ctx.globalAlpha = pose?.opacity ?? o.opacity;
    const an = this.playing || this.offline ? animPose(o.anim, this.time - o.start, overlayEnd(o) - o.start) : STILL;
    ctx.translate(cx + an.dx * W, cy + an.dy * H);
    ctx.rotate(((tf.rotation + an.rotation) * Math.PI) / 180);
    ctx.scale(an.scale, an.scale);
    ctx.globalAlpha *= an.alpha;
    ctx.scale(tf.flipX ? -1 : 1, tf.flipY ? -1 : 1);
    ctx.scale(pose?.sx ?? 1, pose?.sy ?? 1);
    ctx.filter = filterCss(fp) || 'none';
    // 混合模式只影響這個疊加片段怎麼和下面的畫面合成
    ctx.globalCompositeOperation = blendOf(o.blend) ?? 'source-over';
    const from = sourceRect(el, tf.crop);
    const mask = maskAtProgress(normalizeMask(o.mask), (this.time - o.start) / Math.max(0.001, overlayEnd(o) - o.start));
    const st = stabAt(o.stab, o.mediaId, o.in + (this.time - o.start) * o.speed);
    ctx.save();
    if (st) {
      ctx.scale(st.zoom, st.zoom);
      ctx.translate(st.dx * dw, st.dy * dh);
    }
    const frame = normalizeFrame(o.frame);
    const fm = frame ? frameMetrics(frame, dw, dh) : null;
    if (frame && fm) {
      const path = () => {
        ctx.beginPath();
        ctx.roundRect(-dw / 2, -dh / 2, dw, dh, fm.radius);
      };
      // 陰影：先在底下畫一個同形狀的實心塊，內容再蓋上去
      if (frame.shadow > 0) {
        ctx.save();
        ctx.filter = 'none';
        ctx.shadowColor = `rgba(0,0,0,${fm.alpha})`;
        ctx.shadowBlur = fm.blur;
        ctx.shadowOffsetY = fm.offset;
        ctx.fillStyle = '#000';
        path();
        ctx.fill();
        ctx.restore();
      }
      if (fm.radius > 0) {
        path();
        ctx.clip();
      }
    }
    this.placements.set(o.id, { matrix: ctx.getTransform(), dw, dh, crop: tf.crop });
    if (mask) ctx.drawImage(maskedLayer(el, from, dw, dh, mask), -dw / 2, -dh / 2, dw, dh);
    else ctx.drawImage(el, ...from, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    ctx.filter = 'none';
    if (frame && fm && fm.border > 0) {
      ctx.save();
      ctx.strokeStyle = frame.borderColor;
      ctx.lineWidth = fm.border * 2;
      ctx.beginPath();
      ctx.roundRect(-dw / 2, -dh / 2, dw, dh, fm.radius);
      // 邊框畫在內側：先剪成外形，粗細一半會被剪掉所以線寬乘 2
      ctx.clip();
      ctx.stroke();
      ctx.restore();
    }
    overlaysWithSkin(ctx, mask ? undefined : oflt, fp, ungraded, tf.crop, dw, dh, this.time, () => {
      if (st) {
        ctx.scale(st.zoom, st.zoom);
        ctx.translate(st.dx * dw, st.dy * dh);
      }
      if (fm && fm.radius > 0) {
        ctx.beginPath();
        ctx.roundRect(-dw / 2, -dh / 2, dw, dh, fm.radius);
        ctx.clip();
      }
    });
    ctx.restore();
  }

  private frameSource(clip: PlacedClip): { el: CanvasImageSource; size: [number, number] } | null {
    const decoded = this.offline && this.decoded.get('c:' + clip.id);
    if (decoded) return decoded;
    const v = this.videos.get(slotKey(clip))?.el as HTMLVideoElement | undefined;
    if (v && v.readyState >= 2 && v.videoWidth) return { el: v, size: [v.videoWidth, v.videoHeight] };
    const img = this.images.get(clip.mediaId);
    if (img?.complete && img.naturalWidth) return { el: img, size: [img.naturalWidth, img.naturalHeight] };
    return null;
  }

  destroy() {
    this.destroyed = true;
    this.offLuts?.();
    this.onError = undefined;
    this.pause();
    for (const n of [...this.videos.values(), ...this.audios.values(), ...this.overlayNodes.values(), ...this.stems.values()]) {
      n.el.removeAttribute('src');
      n.el.load();
    }
    this.videos.clear();
    this.audios.clear();
    this.overlayNodes.clear();
    this.audioCtx.close().catch(() => {});
  }
}

/**
 * 貼紙在某個時間點的位置、大小、角度。
 * 「彈出」是進場動畫，暫停編輯時直接顯示完整大小；其他動畫是持續的，暫停時也照時間顯示。
 */
/** 濾鏡的疊加層，加上膚色保護：色溫、色調、霧面之後才把原膚色蓋回，暗角和顆粒照樣壓在最上面。黑白類濾鏡不保護（只有臉是彩色的會很怪） */
function overlaysWithSkin(ctx: CanvasRenderingContext2D, f: ClipFilter | undefined, p: ReturnType<typeof resolveFilter>, source: CanvasImageSource, crop: Parameters<typeof sourceRect>[1], dw: number, dh: number, time: number, place: () => void) {
  const draw = (params: ReturnType<typeof resolveFilter>) => drawFilterOverlays(ctx, -dw / 2, -dh / 2, dw, dh, params, time);
  const k = Math.min(1, Math.max(0, (f?.skin ?? 0) / 100));
  if (!k || (p && p.grayscale > 0.5)) return draw(p);
  draw(p && { ...p, grain: 0, vignette: 0 });
  const patch = skinLayer(source, sourceRect(source, crop) as [number, number, number, number], Math.abs(dw), Math.abs(dh));
  if (patch) {
    ctx.save();
    place();
    ctx.filter = 'none';
    ctx.globalAlpha *= k * 0.85;
    ctx.drawImage(patch, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }
  draw(p && { ...p, temperature: 0, tint: 0, fade: 0 });
}

export function stickerPose(s: StickerItem, t: number, W: number, H: number, animateEntrance = true) {
  const local = Math.max(0, t - s.start);
  let size = Math.min(W, H) * 0.3 * s.scale;
  let cx = s.x * W;
  let cy = s.y * H;
  // 物體追蹤：位置跟著追蹤到的物體走，貼紙自己的 x、y 是相對追蹤起點的偏移
  const tracked = s.track ? trackedAt(s.track, local) : null;
  if (tracked && s.track) {
    cx = (tracked.x + (s.x - s.track.origin.x)) * W;
    cy = (tracked.y + (s.y - s.track.origin.y)) * H;
  }
  let rotation = s.rotation;
  let alpha = 1;
  const wave = (hz: number) => Math.sin(local * Math.PI * 2 * hz);
  switch (s.animation) {
    case 'pop': {
      if (!animateEntrance) break;
      const p = Math.min(1, local / 0.35);
      const back = 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);
      size *= Math.max(0, back);
      alpha = Math.min(1, p * 2);
      break;
    }
    case 'bounce':
      cy -= Math.abs(wave(1)) * size * 0.14;
      break;
    case 'wobble':
      rotation += wave(1.5) * 10;
      break;
    case 'pulse':
      size *= 1 + 0.08 * wave(1.2);
      break;
    case 'spin':
      rotation += local * 120;
      break;
    case 'float':
      cy += wave(0.5) * size * 0.06;
      cx += Math.cos(local * Math.PI) * size * 0.03;
      break;
  }
  return { cx, cy, size, rotation, alpha };
}

const slotKey = (c: PlacedClip) => `${c.mediaId}#${c.index % 2}`;

/** 轉場進度 0→1（只有兩段重疊時才有意義） */
function transitionProgress(active: PlacedClip[], t: number) {
  if (active.length < 2) return 0;
  const [a, b] = active;
  const span = a.end - b.start;
  return span > 0 ? Math.min(1, Math.max(0, (t - b.start) / span)) : 1;
}

let pixelateTile: HTMLCanvasElement | null = null;
function pixelateScratch() {
  if (!pixelateTile) pixelateTile = document.createElement('canvas');
  return pixelateTile;
}

/** 依轉場效果把前一段（a）與下一段（b）合成到畫布上 */
function composite(ctx: CanvasRenderingContext2D, a: HTMLCanvasElement, b: HTMLCanvasElement, transition: Transition | undefined, linear: number, W: number, H: number) {
  const type: TransitionType = transition?.type ?? 'fade';
  const p = easeValue(transition?.ease, linear);
  // 閃白、故障這類原本照等速走的效果：有指定速度曲線才跟著變
  const raw = transition?.ease ? p : linear;
  ctx.save();
  switch (type) {
    case 'fade':
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      ctx.drawImage(b, 0, 0);
      break;
    case 'flash':
    case 'dip': {
      ctx.drawImage(raw < 0.5 ? a : b, 0, 0);
      ctx.globalAlpha = 1 - Math.abs(raw - 0.5) * 2;
      ctx.fillStyle = type === 'flash' ? '#ffffff' : '#000000';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'slideLeft':
      ctx.drawImage(a, -p * W, 0);
      ctx.drawImage(b, (1 - p) * W, 0);
      break;
    case 'slideRight':
      ctx.drawImage(a, p * W, 0);
      ctx.drawImage(b, -(1 - p) * W, 0);
      break;
    case 'slideUp':
      ctx.drawImage(a, 0, -p * H);
      ctx.drawImage(b, 0, (1 - p) * H);
      break;
    case 'zoom': {
      const za = 1 + p * 0.6;
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(a, (W - W * za) / 2, (H - H * za) / 2, W * za, H * za);
      const zb = 0.7 + 0.3 * p;
      ctx.globalAlpha = p;
      ctx.drawImage(b, (W - W * zb) / 2, (H - H * zb) / 2, W * zb, H * zb);
      break;
    }
    case 'blur': {
      const r = Math.round(Math.min(W, H) / 25);
      ctx.filter = `blur(${Math.round(Math.sin(Math.PI * raw) * r)}px)`;
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'wipe':
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.rect(0, 0, W * p, H);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    case 'circle':
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.5 * p, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    case 'slideDown':
      ctx.drawImage(a, 0, p * H);
      ctx.drawImage(b, 0, -(1 - p) * H);
      break;
    case 'wipeUp':
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.rect(0, H - H * p, W, H * p);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    case 'shutter': {
      ctx.drawImage(a, 0, 0);
      const stripes = 8;
      const sh = H / stripes;
      for (let i = 0; i < stripes; i++) {
        const delay = i * 0.06;
        const local = Math.min(1, Math.max(0, (raw - delay) / (1 - delay)));
        const eh = sh * easeValue(undefined, local);
        if (eh <= 0) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, i * sh, W, eh);
        ctx.clip();
        ctx.drawImage(b, 0, 0);
        ctx.restore();
      }
      break;
    }
    case 'spin': {
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      ctx.translate(W / 2, H / 2);
      ctx.rotate((1 - p) * 0.6);
      const s = 0.8 + 0.2 * p;
      ctx.scale(s, s);
      ctx.drawImage(b, -W / 2, -H / 2);
      break;
    }
    case 'diagonal': {
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      const diag = Math.hypot(W, H) * p;
      ctx.moveTo(0, 0);
      ctx.lineTo(diag, 0);
      ctx.lineTo(0, diag);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'iris': {
      ctx.drawImage(a, 0, 0);
      const iw = W * p, ih = H * p;
      ctx.beginPath();
      ctx.rect((W - iw) / 2, (H - ih) / 2, iw, ih);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'pixelate': {
      const amount = Math.sin(Math.PI * raw);
      const px = Math.max(1, Math.round(amount * (Math.min(W, H) / 16)));
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      if (px > 1) {
        const sw = Math.max(1, Math.round(W / px));
        const sh = Math.max(1, Math.round(H / px));
        const tmp = pixelateScratch();
        tmp.width = sw;
        tmp.height = sh;
        const tctx = tmp.getContext('2d')!;
        tctx.drawImage(b, 0, 0, sw, sh);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, sw, sh, 0, 0, W, H);
        ctx.imageSmoothingEnabled = true;
      } else {
        ctx.drawImage(b, 0, 0);
      }
      break;
    }
    case 'mirrorSplit':
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.rect(0, 0, W / 2, H);
      ctx.clip();
      ctx.drawImage(b, -(1 - p) * (W / 2), 0);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(W / 2, 0, W / 2, H);
      ctx.clip();
      ctx.drawImage(b, (1 - p) * (W / 2), 0);
      break;
    case 'flipCard': {
      const target = raw < 0.5 ? a : b;
      const half = raw < 0.5 ? raw * 2 : (raw - 0.5) * 2;
      const scaleX = raw < 0.5 ? 1 - half : half;
      ctx.translate(W / 2, 0);
      ctx.scale(Math.max(0.01, scaleX), 1);
      ctx.drawImage(target, -W / 2, 0);
      break;
    }
    case 'ripple': {
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      const strips = 20;
      const sh = H / strips;
      for (let i = 0; i < strips; i++) {
        const offset = Math.sin(raw * Math.PI * 4 + i * 0.5) * (1 - p) * W * 0.08;
        ctx.drawImage(b, 0, i * sh, W, sh + 1, offset, i * sh, W, sh + 1);
      }
      break;
    }
    case 'glitch': {
      ctx.drawImage(raw < 0.5 ? a : b, 0, 0);
      const strips = 10;
      const sh = H / strips;
      const amp = Math.sin(Math.PI * raw) * W * 0.06;
      for (let i = 0; i < strips; i++) {
        const dx = (i % 2 === 0 ? 1 : -1) * amp * Math.random();
        ctx.drawImage(raw < 0.5 ? a : b, 0, i * sh, W, sh + 1, dx, i * sh, W, sh + 1);
      }
      ctx.globalAlpha = p;
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'stretch': {
      const sa = Math.max(0.01, 1 - p);
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(a, (W - W * sa) / 2, 0, W * sa, H);
      const sb = Math.max(0.01, p);
      ctx.globalAlpha = p;
      ctx.drawImage(b, (W - W * sb) / 2, 0, W * sb, H);
      break;
    }
    case 'bounceUp': {
      ctx.drawImage(a, 0, 0);
      const bounce = p < 0.8 ? p / 0.8 : 1 - ((p - 0.8) / 0.2) * 0.06;
      ctx.drawImage(b, 0, (1 - bounce) * H);
      break;
    }
    case 'doubleWipe':
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      ctx.rect(0, (H / 2) * (1 - p), W, H * p);
      ctx.clip();
      ctx.drawImage(b, 0, 0);
      break;
    case 'doors': {
      // 前一段從中間裂成左右兩扇，往兩側滑開，露出下一段
      ctx.drawImage(b, 0, 0);
      ctx.drawImage(a, 0, 0, W / 2, H, -p * (W / 2), 0, W / 2, H);
      ctx.drawImage(a, W / 2, 0, W / 2, H, W / 2 + p * (W / 2), 0, W / 2, H);
      break;
    }
    case 'softWipe': {
      // 邊緣模糊的擦除：下一段先畫到暫存畫布，再用漸層遮罩由左往右露出
      ctx.drawImage(a, 0, 0);
      const layer = pixelateScratch();
      if (layer.width !== W) layer.width = W;
      if (layer.height !== H) layer.height = H;
      const g = layer.getContext('2d')!;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      g.drawImage(b, 0, 0);
      const soft = W * 0.35;
      // 漸層的前緣從畫面左邊外面走到右邊外面，開頭全是前一段、結尾全是下一段
      const edge = p * (W + soft);
      const mask = g.createLinearGradient(edge - soft, 0, edge, 0);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = mask;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      ctx.drawImage(layer, 0, 0);
      break;
    }
    case 'mosaic': {
      // 畫面切成方塊，每一塊依各自的順序換成下一段
      ctx.drawImage(a, 0, 0);
      const cols = 8;
      const size = W / cols;
      const rows = Math.ceil(H / size);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          // 每一塊換成下一段的先後順序：固定的假亂數，預覽和匯出一樣
          const h = Math.sin(c * 12.9898 + r * 78.233) * 43758.5453;
          const order = h - Math.floor(h);
          if (p * 1.15 < order) continue;
          ctx.drawImage(b, c * size, r * size, size + 1, size + 1, c * size, r * size, size + 1, size + 1);
        }
      }
      break;
    }
    case 'rotate3d': {
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      ctx.translate(W / 2, H / 2);
      const skew = (1 - p) * 0.5;
      ctx.transform(1, 0, skew, 1, 0, 0);
      const s = 0.85 + 0.15 * p;
      ctx.scale(s, s);
      ctx.drawImage(b, -W / 2, -H / 2);
      break;
    }
  }
  ctx.restore();
}

/** 片段畫面在畫布上的中心點與尺寸（預覽的框選圖層也用同一套算法） */
const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/** 片段動態效果在某個時間點的縮放與位移（位移是畫面寬高的比例） */
export function motionAt(motion: ClipMotion | undefined, local: number, length: number) {
  const p = Math.min(1, Math.max(0, local / Math.max(length, 0.01)));
  switch (motion) {
    case 'zoomIn':
      return { scale: 1 + 0.12 * easeInOut(p), dx: 0, dy: 0 };
    case 'zoomOut':
      return { scale: 1.12 - 0.12 * easeInOut(p), dx: 0, dy: 0 };
    case 'punch': {
      // 一開始 0.15 秒快速推近，之後停在特寫
      const k = Math.min(1, Math.max(0, local) / 0.15);
      return { scale: 1 + 0.15 * (1 - Math.pow(1 - k, 3)), dx: 0, dy: 0 };
    }
    case 'shake': {
      // 開頭 0.6 秒逐漸減弱的震動
      const decay = Math.max(0, 1 - local / 0.6);
      const a = 0.018 * decay;
      return { scale: 1.06, dx: Math.sin(local * 70) * a, dy: Math.cos(local * 53) * a };
    }
    default:
      return { scale: 1, dx: 0, dy: 0 };
  }
}

export function drawnRect(tf: ClipTransform, width: number, height: number, W: number, H: number) {
  // 裁切後大小依剩下的那塊算
  const { sw, sh } = cropRect(tf.crop, width, height);
  const base = tf.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  return { cx: W / 2 + tf.x * W, cy: H / 2 + tf.y * H, dw: sw * base * tf.scale, dh: sh * base * tf.scale };
}

/** drawImage 要取的來源範圍（像素）。影片、圖片、畫布的尺寸屬性名稱各不相同 */
function sourceRect(el: CanvasImageSource, crop: ClipTransform['crop']): [number, number, number, number] {
  const x = el as Partial<{ videoWidth: number; videoHeight: number; naturalWidth: number; naturalHeight: number; displayWidth: number; displayHeight: number; width: number; height: number }>;
  const { sx, sy, sw, sh } = cropRect(crop, x.videoWidth || x.naturalWidth || x.displayWidth || Number(x.width), x.videoHeight || x.naturalHeight || x.displayHeight || Number(x.height));
  return [sx, sy, sw, sh];
}

/** 分割畫面版型：把畫面裁剪在指定矩形內，避免「填滿畫面」時蓋到隔壁區域（來源長寬比跟區域差很多時尤其需要） */
function applyClipRegion(ctx: CanvasRenderingContext2D, region: ClipTransform['clipRegion'], W: number, H: number) {
  if (!region) return;
  ctx.beginPath();
  ctx.rect(region.x * W, region.y * H, region.w * W, region.h * H);
  ctx.clip();
}

// ---------- 字幕與浮水印繪製 ----------

const easeOutBack = (x: number) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else line += ch;
    }
    lines.push(line);
  }
  return lines;
}

const captionFont = (s: Caption['style'], size: number) => `${s.bold ? 800 : 500} ${size}px "${s.font}", "Noto Sans TC", sans-serif`;
const clampTo = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** 雙語字幕的翻譯行：字級是原文的 60% */
const TRANSLATION_SCALE = 0.6;

/** 字幕完整文字的排版（含翻譯行）：中心點會限制在畫面內，字幕不會被拖到畫面外 */
function layoutCaption(ctx: CanvasRenderingContext2D, c: Caption, W: number, H: number) {
  const s = c.style;
  const size = s.size * (Math.min(W, H) / 1080);
  const tSize = size * TRANSLATION_SCALE * (c.translationScale ?? 1);
  const translation = c.translation?.trim() ?? '';
  ctx.font = captionFont(s, tSize);
  const tLines = translation ? wrap(ctx, translation, W * 0.86) : [];
  const tWidest = Math.max(0, ...tLines.map((l) => ctx.measureText(l).width));
  const tLh = tSize * 1.3;
  const gap = tLines.length ? size * 0.12 : 0;
  // 最後設回原文字型，呼叫端接著畫原文
  ctx.font = captionFont(s, size);
  const lines = wrap(ctx, c.text, W * 0.86);
  const lh = size * (s.lineHeight ?? 1.28);
  const mainH = lines.length * lh;
  const blockH = mainH + gap + tLines.length * tLh;
  const widest = Math.max(tWidest, ...lines.map((l) => ctx.measureText(l).width));
  const margin = size * 0.4;
  const cx = clampTo((s.x ?? 0.5) * W, widest / 2 + margin, W - widest / 2 - margin);
  const cy = clampTo(s.y * H, blockH / 2 + margin, H - blockH / 2 - margin);
  return { size, lh, blockH, mainH, widest, margin, cx, cy, tSize, tLines, tLh, gap };
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** 這句字幕目前會換成幾行（含文字太長自動換行，不只是手動按 Enter 的換行）；行距設定只有兩行以上才有意義 */
export function captionLineCount(c: Caption, W: number, H: number): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  const size = c.style.size * (Math.min(W, H) / 1080);
  measureCtx.font = captionFont(c.style, size);
  return wrap(measureCtx, c.text, W * 0.86).length;
}

/** 字幕在畫布上的範圍（像素）與中心點可移動的範圍（0–1），預覽拖曳用 */
export function captionBox(c: Caption, W: number, H: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  const l = layoutCaption(measureCtx, c, W, H);
  const w = l.widest + l.size * 0.9;
  const h = l.blockH + l.size * 0.44;
  const hx = (l.widest / 2 + l.margin) / W;
  const hy = (l.blockH / 2 + l.margin) / H;
  return { cx: l.cx, cy: l.cy, w, h, minX: Math.min(0.5, hx), maxX: Math.max(0.5, 1 - hx), minY: Math.min(0.5, hy), maxY: Math.max(0.5, 1 - hy) };
}

/**
 * 同一時刻有好幾句字幕要顯示時（例如一般字幕跟花字剛好重疊），各自的 y 位置可能很接近，
 * 畫面上會疊在一起看不清楚。依陣列順序（後面的字幕讓開前面的）把真的會疊到的往下推開，
 * 沒有疊到的字幕完全不動，保留使用者自己調整過的位置。
 */
export function resolveCaptionOverlap(active: Caption[], W: number, H: number): Map<string, number> {
  const offsets = new Map<string, number>();
  const placed: { top: number; bottom: number }[] = [];
  const GAP = 6;
  for (const c of active) {
    const box = captionBox(c, W, H);
    let top = box.cy - box.h / 2;
    let bottom = box.cy + box.h / 2;
    for (const r of placed) {
      if (top < r.bottom + GAP && bottom > r.top - GAP) {
        const push = r.bottom + GAP - top;
        top += push;
        bottom += push;
      }
    }
    if (bottom > H) {
      const back = bottom - H;
      top -= back;
      bottom -= back;
    }
    offsets.set(c.id, top - (box.cy - box.h / 2));
    placed.push({ top, bottom });
  }
  return offsets;
}

export const DEFAULT_HIGHLIGHT = '#ffe14a';

/**
 * 卡拉 OK：時間 t 時唸到第幾個字（含小數，0.5 = 第一個字唸到一半）。
 * 有逐字時間就照實際說話的時間；沒有就把字幕時間平均分給每個字。
 */
export function spokenChars(c: Caption, t: number) {
  const chars = [...c.text.replace(/\n/g, '')];
  if (!chars.length) return 0;
  const words = captionWords(c);
  if (words) {
    let done = 0;
    for (const w of words) {
      const n = [...w.text.replace(/\n/g, '')].length;
      if (t >= w.end) done += n;
      else {
        if (t > w.start) done += n * ((t - w.start) / Math.max(w.end - w.start, 0.01));
        break;
      }
    }
    return Math.min(chars.length, done);
  }
  // 留最後 15% 的時間讓整句停在全亮
  const span = Math.max((c.end - c.start) * 0.85, 0.01);
  return Math.min(chars.length, Math.max(0, ((t - c.start) / span) * chars.length));
}

/**
 * animate 為 false（暫停編輯中）時直接顯示完整字幕，方便調整樣式；卡拉 OK 例外，照播放頭位置顯示進度。
 * yOffset：跟其他同時顯示的字幕畫面上疊在一起時，由呼叫端算好要往下挪開多少像素（見 resolveCaptionOverlap）。
 */
export function drawCaption(ctx: CanvasRenderingContext2D, c: Caption, t: number, W: number, H: number, animate = true, yOffset = 0) {
  const s = c.style;
  const scale = Math.min(W, H) / 1080;
  const size = s.size * scale;
  const local = animate ? t - c.start : c.end - c.start;
  const p = Math.min(1, local / 0.28);
  let text = c.text;
  let alpha = 1;
  let zoom = 1;
  let dy = 0;
  if (s.animation === 'fade') alpha = p;
  if (s.animation === 'pop') zoom = 0.55 + 0.45 * easeOutBack(p);
  if (s.animation === 'slide') {
    dy = (1 - p) * size * 0.8;
    alpha = p;
  }
  if (s.animation === 'typewriter') {
    const total = Math.min((c.end - c.start) * 0.7, [...c.text].length * 0.07);
    text = [...c.text].slice(0, Math.ceil([...c.text].length * Math.min(1, local / Math.max(total, 0.01)))).join('');
  }

  // 出場動畫：字幕結束前淡出、縮小或往下滑走
  if (animate && s.animationOut && s.animationOut !== 'none') {
    const o = animOut(s.animationOut, c.end - t);
    alpha *= o.alpha;
    zoom *= o.zoom;
    dy += o.dy * size;
  }

  // 卡拉 OK：每一行已唸到的字數（逐行累計）
  let spoken = s.animation === 'karaoke' ? spokenChars(c, t) : 0;

  ctx.save();
  // 位置用完整文字排版，打字機效果打字時字幕不會跳動
  const layout = layoutCaption(ctx, c, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrap(ctx, text, W * 0.86);
  const lh = layout.lh;
  // 原文在上、翻譯在下，整塊以中心點置中；打字機效果打字時也用完整排版，不會跳動
  const top = -layout.blockH / 2;
  const lineY = (i: number) => top + lh * (i + 0.5);
  const tY = (k: number) => top + layout.mainH + layout.gap + layout.tLh * (k + 0.5);
  const an = animate ? animPose(c.anim, t - c.start, c.end - c.start) : STILL;
  ctx.globalAlpha = alpha * an.alpha;
  ctx.translate(layout.cx + an.dx * W, layout.cy + dy + yOffset + an.dy * H);
  ctx.rotate((an.rotation * Math.PI) / 180);
  ctx.scale(zoom * an.scale, zoom * an.scale);

  // 陰影：有底色時投在底色框上；沒有底色時先畫一次文字外形只留陰影，再正常畫文字，避免描邊和字各投一次
  const shadow = s.shadow;
  const withShadow = (draw: () => void) => {
    if (!shadow || shadow.opacity <= 0) return;
    const rad = (shadow.angle * Math.PI) / 180;
    const dist = (shadow.distance / 100) * size * zoom;
    ctx.save();
    ctx.shadowColor = withAlpha(shadow.color, shadow.opacity);
    ctx.shadowBlur = (shadow.blur / 100) * size * zoom;
    ctx.shadowOffsetX = Math.cos(rad) * dist;
    ctx.shadowOffsetY = Math.sin(rad) * dist;
    draw();
    ctx.restore();
  };

  if (s.background) {
    const widest = layout.widest;
    const fullH = layout.blockH;
    const padX = size * 0.45;
    const padY = size * 0.22;
    const box = () => {
      ctx.fillStyle = s.background!;
      ctx.beginPath();
      ctx.roundRect(-widest / 2 - padX, -fullH / 2 - padY, widest + padX * 2, fullH + padY * 2, size * 0.3);
      ctx.fill();
    };
    if (shadow && shadow.opacity > 0) withShadow(box);
    else box();
  } else {
    withShadow(() => {
      lines.forEach((line, i) => {
        const y = lineY(i);
        if (s.stroke) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = size * 0.16;
          ctx.strokeStyle = s.stroke;
          ctx.strokeText(line, 0, y);
        }
        ctx.fillStyle = s.color;
        ctx.fillText(line, 0, y);
      });
      drawTranslation();
    });
  }
  function drawTranslation() {
    if (!layout.tLines.length) return;
    ctx.save();
    ctx.font = captionFont(s, layout.tSize);
    layout.tLines.forEach((line, k) => {
      const y = tY(k);
      if (s.stroke && !s.background) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = layout.tSize * 0.16;
        ctx.strokeStyle = s.stroke;
        ctx.strokeText(line, 0, y);
      }
      ctx.fillStyle = s.color;
      ctx.fillText(line, 0, y);
    });
    ctx.restore();
  }
  drawTranslation();
  const spanStarts = c.spans?.length ? lineOffsets(text, lines) : [];
  lines.forEach((line, i) => {
    const y = lineY(i);
    if (s.stroke && !s.background) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = s.stroke;
      ctx.strokeText(line, 0, y);
    }
    ctx.fillStyle = s.color;
    ctx.fillText(line, 0, y);
    const chars = [...line];
    if (s.emphasisColor) {
      // 數字、「最」「超」「限時」等重點字詞：只在那幾個字的寬度範圍上蓋一層強調色
      const left = -ctx.measureText(line).width / 2;
      for (const [start, end] of matchEmphasisRanges(line)) {
        const before = ctx.measureText(chars.slice(0, start).join('')).width;
        const width = ctx.measureText(chars.slice(start, end).join('')).width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left + before - size * 0.04, y - lh / 2, width + size * 0.08, lh);
        ctx.clip();
        ctx.fillStyle = s.emphasisColor;
        ctx.fillText(line, 0, y);
        ctx.restore();
      }
    }
    if (c.spans?.length) {
      // 部分文字樣式：只在那幾個字的寬度範圍上蓋一層變色或加粗（不改字寬，換行位置不變）
      const left = -ctx.measureText(line).width / 2;
      for (const run of runsForLine(c.spans, spanStarts[i] ?? 0, chars.length)) {
        const before = ctx.measureText(chars.slice(0, run.from).join('')).width;
        const width = ctx.measureText(chars.slice(run.from, run.to).join('')).width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left + before - size * 0.04, y - lh / 2, width + size * 0.08, lh);
        ctx.clip();
        const paint = run.color ?? s.color;
        if (run.bold) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = size * 0.07;
          ctx.strokeStyle = paint;
          ctx.strokeText(line, 0, y);
        }
        ctx.fillStyle = paint;
        ctx.fillText(line, 0, y);
        ctx.restore();
      }
    }
    if (s.animation === 'karaoke' && spoken > 0) {
      // 已唸到的部分用亮色從左往右覆蓋，唸到一半的字也只亮一半，看起來是連續掃過去
      const whole = Math.min(chars.length, Math.floor(spoken));
      const partial = whole < chars.length ? spoken - whole : 0;
      const left = -ctx.measureText(line).width / 2;
      const done = ctx.measureText(chars.slice(0, whole).join('')).width;
      const next = partial > 0 ? ctx.measureText(chars[whole]).width * partial : 0;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left - size, y - lh / 2, done + next + size * (whole > 0 || next > 0 ? 1 : 0), lh);
      ctx.clip();
      ctx.fillStyle = s.highlight ?? DEFAULT_HIGHLIGHT;
      ctx.fillText(line, 0, y);
      ctx.restore();
      spoken = Math.max(0, spoken - chars.length);
    }
  });
  ctx.restore();
}

/** #rrggbb 加上透明度 */
function withAlpha(hex: string, alpha: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function drawWatermark(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const size = Math.min(W, H) * 0.035;
  ctx.save();
  ctx.font = `800 ${size}px "Plus Jakarta Sans", "Noto Sans TC", sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = size * 0.18;
  ctx.strokeStyle = 'rgba(31,29,43,0.55)';
  ctx.strokeText('片刻剪趣', W - size * 0.8, H - size * 0.8);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('片刻剪趣', W - size * 0.8, H - size * 0.8);
  ctx.restore();
}
