/** 人物去背：替每個片段保留目前這一格的遮罩。推論在背景執行緒，畫面用最近一次算好的結果 */
import { drawStrokes, type CutoutFix } from './cutoutFix';
import { MASK_SIZE, toAlpha, toInput } from './cutoutMask';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (mask: Float32Array) => void; reject: (e: Error) => void }>();

function infer(input: Float32Array): Promise<Float32Array> {
  if (!worker) {
    worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; mask?: Float32Array; error?: string }>) => {
      const job = pending.get(e.data.id);
      pending.delete(e.data.id);
      if (e.data.mask) job?.resolve(e.data.mask);
      else job?.reject(new Error(e.data.error));
    };
    worker.onerror = () => {
      for (const job of pending.values()) job.reject(new Error('人物去背執行失敗'));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const url = new URL(`${import.meta.env.BASE_URL}models/selfie-segmentation.onnx`, location.origin).href;
    worker!.postMessage({ id, url, input }, [input.buffer]);
  });
}

const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });

interface Entry {
  mask?: HTMLCanvasElement;
  key?: string;
  busy?: Promise<void>;
}

export class CutoutMasks {
  private entries = new Map<string, Entry>();
  private small: HTMLCanvasElement | null = null;
  private output: HTMLCanvasElement | null = null;
  private keepLayer: HTMLCanvasElement | null = null;

  /** 算出 source 這一格的遮罩；key 相同代表同一格，不重算。正在算時回傳同一個工作 */
  update(id: string, source: CanvasImageSource, key: string): Promise<void> | null {
    const entry = this.entries.get(id) ?? {};
    this.entries.set(id, entry);
    if (entry.busy) return entry.busy;
    if (entry.key === key) return null;
    // 影格要馬上取下來，等一下影片就往前走了
    this.small ??= canvasOf(MASK_SIZE, MASK_SIZE);
    const g = this.small.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(source, 0, 0, MASK_SIZE, MASK_SIZE);
    const input = toInput(g.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data);
    entry.busy = infer(input)
      .then((values) => {
        entry.mask ??= canvasOf(MASK_SIZE, MASK_SIZE);
        entry.mask.getContext('2d')!.putImageData(new ImageData(toAlpha(values) as Uint8ClampedArray<ArrayBuffer>, MASK_SIZE, MASK_SIZE), 0, 0);
        entry.key = key;
      })
      .finally(() => (entry.busy = undefined));
    return entry.busy;
  }

  /** 目前算好的人物遮罩（alpha 是人的程度） */
  maskOf(id: string) {
    return this.entries.get(id)?.mask;
  }

  /** 強制下一次重算（匯出時每一格都要對得上） */
  async exact(id: string, source: CanvasImageSource, key: string) {
    await this.entries.get(id)?.busy;
    await this.update(id, source, key);
  }

  /** 把人以外的部分變透明。還沒算好遮罩就原樣回傳 */
  apply(id: string, source: CanvasImageSource, width: number, height: number, fix?: CutoutFix): CanvasImageSource {
    const mask = this.entries.get(id)?.mask;
    if (!mask) return source;
    this.output ??= canvasOf(width, height);
    if (this.output.width !== width) this.output.width = width;
    if (this.output.height !== height) this.output.height = height;
    const g = this.output.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.drawImage(source, 0, 0, width, height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mask, 0, 0, width, height);
    if (fix?.keep.length) {
      // 「一定要留下」：筆劃範圍內把原畫面蓋回去
      this.keepLayer ??= canvasOf(width, height);
      if (this.keepLayer.width !== width) this.keepLayer.width = width;
      if (this.keepLayer.height !== height) this.keepLayer.height = height;
      const k = this.keepLayer.getContext('2d')!;
      k.globalCompositeOperation = 'source-over';
      k.clearRect(0, 0, width, height);
      k.strokeStyle = '#fff';
      drawStrokes(k, fix.keep, width, height);
      k.globalCompositeOperation = 'source-in';
      k.drawImage(source, 0, 0, width, height);
      g.globalCompositeOperation = 'source-over';
      g.drawImage(this.keepLayer, 0, 0);
    }
    if (fix?.erase.length) {
      // 「一定要去掉」：筆劃範圍內變透明（最後做，所以蓋過保留）
      g.globalCompositeOperation = 'destination-out';
      g.strokeStyle = '#000';
      drawStrokes(g, fix.erase, width, height);
    }
    g.globalCompositeOperation = 'source-over';
    return this.output;
  }
}
