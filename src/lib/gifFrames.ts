import { gifFrameIndex } from './stickerExtra.ts';

/** 上傳的 GIF 動圖貼紙：用瀏覽器的 ImageDecoder 解成一格一格，依時間挑格，預覽和匯出都能動。不支援就維持原本畫第一格 */
interface Gif { bitmaps: ImageBitmap[]; delays: number[] }
const cache = new Map<string, Gif | 'loading' | 'none'>();
const MAX_FRAMES = 300;

type Decoder = { tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } }; decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>; close(): void };
const DecoderCtor = () => (globalThis as unknown as { ImageDecoder?: (new (o: { data: ArrayBuffer; type: string }) => Decoder) & { isTypeSupported(t: string): Promise<boolean> } }).ImageDecoder;

export async function loadGif(url: string): Promise<Gif | null> {
  const known = cache.get(url);
  if (known && known !== 'loading') return known === 'none' ? null : known;
  cache.set(url, 'loading');
  try {
    const D = DecoderCtor();
    if (!D || !(await D.isTypeSupported('image/gif'))) throw new Error('unsupported');
    const blob = await (await fetch(url)).blob();
    if (blob.type !== 'image/gif') throw new Error('not gif');
    const dec = new D({ data: await blob.arrayBuffer(), type: 'image/gif' });
    await dec.tracks.ready;
    const n = Math.min(MAX_FRAMES, dec.tracks.selectedTrack?.frameCount ?? 1);
    if (n < 2) throw new Error('static');
    const bitmaps: ImageBitmap[] = [];
    const delays: number[] = [];
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      bitmaps.push(await createImageBitmap(image));
      delays.push(Math.max(0.02, (image.duration ?? 100_000) / 1_000_000));
      image.close();
    }
    dec.close();
    const gif = { bitmaps, delays };
    cache.set(url, gif);
    return gif;
  } catch {
    cache.set(url, 'none');
    return null;
  }
}

/** 目前時間要畫的那一格；還沒解好（或不是動圖）回傳 null，並在解好後呼叫 onReady 重畫 */
export function gifBitmapAt(url: string, local: number, onReady?: () => void): ImageBitmap | null {
  const g = cache.get(url);
  if (g && g !== 'loading' && g !== 'none') return g.bitmaps[gifFrameIndex(g.delays, local)] ?? null;
  if (!g) void loadGif(url).then((r) => r && onReady?.());
  return null;
}

export const prepareGifs = (urls: string[]) => Promise.all(urls.map((u) => loadGif(u))).then(() => undefined);
