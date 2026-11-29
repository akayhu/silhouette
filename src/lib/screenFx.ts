/** 畫面特效：套在影片畫面上（字幕和貼紙不受影響），用時間算出，預覽和匯出結果一致 */
import type { ScreenEffect, ScreenEffectKind } from './types';

export const SCREEN_EFFECTS: { id: ScreenEffectKind; label: string }[] = [
  { id: 'shake', label: '震動' },
  { id: 'flash', label: '閃光' },
  { id: 'pulse', label: '鼓動' },
  { id: 'vhs', label: '復古錄影帶' },
  { id: 'glitch', label: '故障' },
  { id: 'leak', label: '漏光' },
];

export const screenEffectName = (kind: ScreenEffectKind) => SCREEN_EFFECTS.find((e) => e.id === kind)?.label ?? '特效';

/** 固定的假亂數：同一個時間點永遠一樣 */
export const noise = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** scratch：和畫布同大小的暫存畫布，需要重畫整個畫面的特效用 */
export function drawScreenEffect(ctx: CanvasRenderingContext2D, effect: ScreenEffect, local: number, W: number, H: number, scratch: () => HTMLCanvasElement) {
  const k = effect.strength / 100;
  if (k <= 0) return;
  const frame = Math.floor(local * 24);
  const copy = () => {
    const c = scratch();
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.drawImage(ctx.canvas, 0, 0, W, H);
    return c;
  };
  ctx.save();
  switch (effect.kind) {
    case 'shake':
    case 'pulse': {
      const source = copy();
      // 稍微放大，位移時邊緣不會露出空白
      const scale = effect.kind === 'shake' ? 1 + 0.06 * k : 1 + 0.09 * k * Math.max(0, Math.sin(local * Math.PI * 4)) ** 2;
      const dx = effect.kind === 'shake' ? (noise(frame) - 0.5) * W * 0.05 * k : 0;
      const dy = effect.kind === 'shake' ? (noise(frame + 99) - 0.5) * H * 0.03 * k : 0;
      ctx.translate(W / 2 + dx, H / 2 + dy);
      ctx.scale(scale, scale);
      ctx.drawImage(source, -W / 2, -H / 2, W, H);
      break;
    }
    case 'flash': {
      // 每半秒閃一下，很快淡掉
      ctx.globalAlpha = k * Math.max(0, 1 - ((local % 0.5) / 0.18));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'vhs': {
      const source = copy();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.35 * k;
      ctx.drawImage(source, W * 0.008, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.28 * k;
      ctx.fillStyle = '#000';
      const line = Math.max(2, Math.round(H / 320));
      for (let y = 0; y < H; y += line * 2) ctx.fillRect(0, y, W, line);
      ctx.globalAlpha = 0.25 * k;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, (noise(Math.floor(local * 3)) * H + local * H * 0.2) % H, W, H * 0.012);
      break;
    }
    case 'glitch': {
      if (noise(Math.floor(local * 8)) < 0.45) break;
      const source = copy();
      for (let i = 0; i < 6; i++) {
        const y = noise(frame + i * 7) * H;
        const h = H * (0.01 + noise(frame + i * 13) * 0.06);
        const shift = (noise(frame + i * 29) - 0.5) * W * 0.18 * k;
        ctx.drawImage(source, 0, y, W, h, shift, y, W, h);
      }
      break;
    }
    case 'leak': {
      const x = W * (0.5 + 0.55 * Math.sin(local * 0.9));
      const y = H * (0.25 + 0.2 * Math.cos(local * 0.7));
      const glow = ctx.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.7);
      glow.addColorStop(0, 'rgba(255,170,60,0.9)');
      glow.addColorStop(0.5, 'rgba(255,80,90,0.35)');
      glow.addColorStop(1, 'rgba(255,80,90,0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = k;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      break;
    }
  }
  ctx.restore();
}
