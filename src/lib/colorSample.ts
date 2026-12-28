import { histogram, type Histogram } from './scopes';
import type { MediaItem } from './types';

const WIDTH = 192;

function toCanvas(source: CanvasImageSource, w: number, h: number, width = WIDTH): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.max(1, Math.round((width * h) / w));
  c.getContext('2d', { willReadFrequently: true })!.drawImage(source, 0, 0, c.width, c.height);
  return c;
}
const toHistogram = (source: CanvasImageSource, w: number, h: number): Histogram => {
  const c = toCanvas(source, w, h);
  return histogram(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data);
};

/** 取素材某一刻（秒）的畫面縮成小畫布（原始畫面，不含濾鏡）；影片一次只開一個，別平行呼叫 */
export function sampleFrame(media: Pick<MediaItem, 'kind' | 'url' | 'proxy'>, at: number): Promise<HTMLCanvasElement> {
  return grab(media, at, (src, w, h) => toCanvas(src, w, h));
}
/** 取素材某一刻（秒）的畫面來算直方圖：用原始畫面，不含濾鏡 */
export function sampleHistogram(media: Pick<MediaItem, 'kind' | 'url' | 'proxy'>, at: number): Promise<Histogram> {
  return grab(media, at, toHistogram);
}

function grab<T>(media: Pick<MediaItem, 'kind' | 'url' | 'proxy'>, at: number, make: (src: CanvasImageSource, w: number, h: number) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('讀不到素材畫面，請確認素材還在這台電腦上'));
    if (media.kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(make(img, img.naturalWidth, img.naturalHeight));
      img.onerror = fail;
      img.src = media.url;
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    const timer = setTimeout(fail, 15_000);
    video.onerror = fail;
    video.onloadeddata = () => {
      video.currentTime = Math.max(0.001, Math.min(at, (video.duration || at) - 0.05));
    };
    video.onseeked = () => {
      clearTimeout(timer);
      try {
        resolve(make(video, video.videoWidth, video.videoHeight));
      } catch {
        fail();
      } finally {
        video.removeAttribute('src');
      }
    };
    video.src = media.proxy ?? media.url;
  });
}
