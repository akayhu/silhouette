/** 膚色保護：從調色前的畫面挑出像皮膚的部分，半透明蓋回調色後的畫面上 */
import { skinWeight } from './lookTools';

const MASK_SIDE = 192;
let mask: HTMLCanvasElement | null = null;
let layer: HTMLCanvasElement | null = null;

export function skinLayer(source: CanvasImageSource, from: [number, number, number, number], width: number, height: number): HTMLCanvasElement | null {
  const [sx, sy, sw, sh] = from;
  if (!(sw > 0 && sh > 0 && width > 0 && height > 0)) return null;
  // 遮罩用小圖算，放大時自然柔化邊緣
  const k = MASK_SIDE / Math.max(sw, sh);
  mask ??= document.createElement('canvas');
  mask.width = Math.max(1, Math.round(sw * k));
  mask.height = Math.max(1, Math.round(sh * k));
  const m = mask.getContext('2d', { willReadFrequently: true })!;
  m.drawImage(source, sx, sy, sw, sh, 0, 0, mask.width, mask.height);
  const img = m.getImageData(0, 0, mask.width, mask.height);
  for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = Math.round(skinWeight(img.data[i], img.data[i + 1], img.data[i + 2]) * img.data[i + 3]);
  m.putImageData(img, 0, 0);

  layer ??= document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(width, height));
  layer.width = Math.max(1, Math.round(width * scale));
  layer.height = Math.max(1, Math.round(height * scale));
  const g = layer.getContext('2d')!;
  g.drawImage(source, sx, sy, sw, sh, 0, 0, layer.width, layer.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0, layer.width, layer.height);
  g.globalCompositeOperation = 'source-over';
  return layer;
}
