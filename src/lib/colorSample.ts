import { histogram, type Histogram } from './scopes';
import type { MediaItem } from './types';

const WIDTH = 192;

function toHistogram(source: CanvasImageSource, w: number, h: number): Histogram {
  const c = document.createElement('canvas');
  c.width = WIDTH;
  c.height = Math.max(1, Math.round((WIDTH * h) / w));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(source, 0, 0, c.width, c.height);
  return histogram(g.getImageData(0, 0, c.width, c.height).data);
}

/** 取素材某一刻（秒）的畫面來算直方圖：用原始畫面，不含濾鏡 */
export function sampleHistogram(media: Pick<MediaItem, 'kind' | 'url' | 'proxy'>, at: number): Promise<Histogram> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('讀不到素材畫面，請確認素材還在這台電腦上'));
    if (media.kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(toHistogram(img, img.naturalWidth, img.naturalHeight));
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
        resolve(toHistogram(video, video.videoWidth, video.videoHeight));
      } catch {
        fail();
      } finally {
        video.removeAttribute('src');
      }
    };
    video.src = media.proxy ?? media.url;
  });
}
