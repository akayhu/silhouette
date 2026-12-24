/** 畫面特效：套在影片畫面上（字幕和貼紙不受影響），用時間算出，預覽和匯出結果一致 */
import { DEFAULT_CLIP_FILTER, drawFilterOverlays, filterCss, resolveFilter } from './filters';
import type { ScreenEffect, ScreenEffectKind } from './types';

export const SCREEN_EFFECTS: { id: ScreenEffectKind; label: string }[] = [
  { id: 'shake', label: '震動' },
  { id: 'flash', label: '閃光' },
  { id: 'pulse', label: '鼓動' },
  { id: 'vhs', label: '復古錄影帶' },
  { id: 'glitch', label: '故障' },
  { id: 'leak', label: '漏光' },
  { id: 'oldfilm', label: '老電影' },
  { id: 'flare', label: '鏡頭光斑' },
  { id: 'mirror', label: '鏡像' },
  { id: 'kaleido', label: '萬花筒' },
  { id: 'blur', label: '模糊畫面' },
  { id: 'duotone', label: '雙色調' },
  { id: 'strobe', label: '頻閃' },
  { id: 'flicker', label: '閃爍' },
  { id: 'rgbflash', label: 'RGB 閃光' },
  { id: 'spotlight', label: '聚光燈' },
  { id: 'magnify', label: '局部放大' },
  { id: 'chroma', label: '色差' },
  { id: 'pixelate', label: '像素化' },
  { id: 'vignette', label: '暈影' },
  { id: 'scanlines', label: '掃描線' },
  { id: 'zoompulse', label: '縮放脈衝' },
  { id: 'invert', label: '反相閃' },
  { id: 'motionblur', label: '動態模糊' },
  { id: 'handheld', label: '鏡頭抖動' },
];

export const screenEffectName = (kind: ScreenEffectKind) => (kind === 'look' ? '濾鏡段落' : (SCREEN_EFFECTS.find((e) => e.id === kind)?.label ?? '特效'));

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
    case 'oldfilm': {
      // 褐色調 + 輕微明暗跳動 + 直線刮痕、灰塵、暗角
      const source = copy();
      ctx.filter = `sepia(${0.75 * k}) contrast(${1 + 0.15 * k}) brightness(${1 - 0.08 * k})`;
      ctx.drawImage(source, 0, 0, W, H);
      ctx.filter = 'none';
      ctx.fillStyle = noise(frame * 3) < 0.5 ? '#000' : '#fff';
      ctx.globalAlpha = 0.05 * k * noise(frame + 5);
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 0.5 * k;
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 3; i++) {
        if (noise(frame + i * 17) < 0.55) continue;
        ctx.fillRect(noise(frame * 2 + i * 31) * W, 0, Math.max(1, W / 540), H);
      }
      ctx.globalAlpha = 0.6 * k;
      for (let i = 0; i < 14; i++) {
        const r = Math.max(1, W / 360) * (0.5 + noise(frame + i * 7));
        ctx.beginPath();
        ctx.arc(noise(frame + i * 11) * W, noise(frame + i * 19) * H, r, 0, Math.PI * 2);
        ctx.fillStyle = noise(frame + i) < 0.5 ? '#fff' : '#222';
        ctx.fill();
      }
      const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${0.65 * k})`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'flare': {
      // 一顆亮點慢慢飄過畫面，沿著連到畫面中心的線留下幾個小光圈
      const x = W * (0.2 + 0.6 * ((local * 0.15) % 1));
      const y = H * (0.18 + 0.1 * Math.sin(local * 0.8));
      ctx.globalCompositeOperation = 'screen';
      const glow = ctx.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.35);
      glow.addColorStop(0, `rgba(255,250,230,${0.95 * k})`);
      glow.addColorStop(0.25, `rgba(255,200,120,${0.5 * k})`);
      glow.addColorStop(1, 'rgba(255,160,80,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      const streak = ctx.createLinearGradient(x - W * 0.5, y, x + W * 0.5, y);
      streak.addColorStop(0, 'rgba(255,255,255,0)');
      streak.addColorStop(0.5, `rgba(255,240,200,${0.55 * k})`);
      streak.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = streak;
      ctx.fillRect(0, y - H * 0.004, W, H * 0.008);
      [[0.35, 0.05, '255,120,80'], [0.6, 0.08, '120,200,255'], [0.85, 0.04, '255,230,120'], [1.2, 0.07, '180,120,255']].forEach(([t, r, rgb]) => {
        const gx = x + (W / 2 - x) * (t as number);
        const gy = y + (H / 2 - y) * (t as number);
        const radius = Math.max(W, H) * (r as number);
        const ring = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
        ring.addColorStop(0, `rgba(${rgb},${0.35 * k})`);
        ring.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = ring;
        ctx.fillRect(gx - radius, gy - radius, radius * 2, radius * 2);
      });
      break;
    }
    case 'look': {
      // 整個畫面（含疊加）套同一款濾鏡；強度跟著淡入淡出
      const source = copy();
      const p = resolveFilter({ ...DEFAULT_CLIP_FILTER, preset: effect.preset ?? 'mono', intensity: k });
      ctx.filter = filterCss(p) || 'none';
      ctx.drawImage(source, 0, 0, W, H);
      ctx.filter = 'none';
      drawFilterOverlays(ctx, 0, 0, W, H, p, local);
      break;
    }
    case 'spotlight': {
      const cx = (effect.x ?? 0.5) * W, cy = (effect.y ?? 0.45) * H;
      const r = (effect.size ?? 0.28) * Math.min(W, H);
      const hole = ctx.createRadialGradient(cx, cy, r * 0.75, cx, cy, r * 1.25);
      hole.addColorStop(0, 'rgba(0,0,0,0)');
      hole.addColorStop(1, `rgba(0,0,0,${0.9 * k})`);
      ctx.fillStyle = hole;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'magnify': {
      // 圈起來的那塊放大顯示，強度決定放大倍率（最多 2.5 倍）
      const source = copy();
      const cx = (effect.x ?? 0.5) * W, cy = (effect.y ?? 0.45) * H;
      const r = (effect.size ?? 0.22) * Math.min(W, H);
      const zoom = 1 + 1.5 * k;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.save();
      ctx.clip();
      ctx.drawImage(source, cx - cx * zoom, cy - cy * zoom, W * zoom, H * zoom);
      ctx.restore();
      ctx.lineWidth = Math.max(2, Math.min(W, H) * 0.008);
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      break;
    }
    case 'mirror': {
      // 左半邊鏡射到右半邊；強度是鏡像蓋過去的程度
      const source = copy();
      ctx.globalAlpha = Math.min(1, k * 1.2);
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(source, 0, 0, W / 2, H, 0, 0, W / 2, H);
      break;
    }
    case 'kaleido': {
      // 六片扇形輪流鏡射，整個圖樣慢慢轉動
      const source = copy();
      const n = 6;
      const wedge = (Math.PI * 2) / n;
      const radius = Math.hypot(W, H) / 2;
      ctx.globalAlpha = Math.min(1, k * 1.2);
      ctx.translate(W / 2, H / 2);
      for (let i = 0; i < n; i++) {
        ctx.save();
        ctx.rotate(i * wedge + local * 0.12);
        if (i % 2) ctx.scale(1, -1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(radius, 0);
        ctx.arc(0, 0, radius, 0, wedge + 0.01);
        ctx.closePath();
        ctx.clip();
        ctx.rotate(wedge / 2);
        ctx.drawImage(source, -W / 2, -H / 2, W, H);
        ctx.restore();
      }
      break;
    }
    case 'blur': {
      // 整個畫面模糊；放大一點，邊緣才不會露出沒糊到的底
      const source = copy();
      ctx.filter = `blur(${Math.max(1, k * Math.min(W, H) * 0.03)}px)`;
      ctx.drawImage(source, -W * 0.04, -H * 0.04, W * 1.08, H * 1.08);
      break;
    }
    case 'duotone': {
      // 變成黑白，再把暗部染成深色、亮部染成淺色
      const source = copy();
      ctx.filter = 'grayscale(1) contrast(1.1)';
      ctx.drawImage(source, 0, 0, W, H);
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = '#ff9acb';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = '#2b1a7a';
      ctx.fillRect(0, 0, W, H);
      // 強度不到 100%：把原畫面蓋回去一點
      if (k < 1) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(source, 0, 0, W, H);
      }
      break;
    }
    case 'strobe': {
      // 每秒 8 次白色頻閃，亮暗各一半
      ctx.globalAlpha = k * 0.85 * (Math.floor(local * 16) % 2 === 0 ? 1 : 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'flicker': {
      // 每一格隨機變暗一點，像日光燈不穩
      ctx.globalAlpha = k * 0.55 * noise(frame * 5 + 3) ** 2;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'rgbflash': {
      // 紅、綠、藍輪流閃一下
      const phase = (local * 6) % 3;
      const color = ['#ff2d2d', '#2dff4a', '#2d6bff'][Math.floor(phase)];
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = k * 0.7 * Math.max(0, 1 - (phase % 1) / 0.6);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'chroma': {
      // 紅藍通道往兩邊錯開，邊緣出現彩色鬼影
      const source = copy();
      const off = W * 0.012 * k * (1 + 0.4 * Math.sin(local * 6));
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.5 * k;
      ctx.drawImage(source, -off, 0, W, H);
      ctx.drawImage(source, off, 0, W, H);
      break;
    }
    case 'pixelate': {
      // 縮小再放大成馬賽克，強度越高格子越大
      const source = copy();
      const cell = Math.max(2, Math.round(Math.min(W, H) * (0.004 + 0.04 * k)));
      const sw = Math.max(1, Math.ceil(W / cell)), sh = Math.max(1, Math.ceil(H / cell));
      const small = document.createElement('canvas');
      small.width = sw; small.height = sh;
      small.getContext('2d')!.drawImage(source, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, sw, sh, 0, 0, sw * cell, sh * cell);
      break;
    }
    case 'vignette': {
      const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${0.85 * k})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'scanlines': {
      const line = Math.max(1, Math.round(H / 270));
      ctx.globalAlpha = 0.35 * k;
      ctx.fillStyle = '#000';
      const roll = (local * H * 0.05) % (line * 2);
      for (let y = -line * 2 + roll; y < H; y += line * 2) ctx.fillRect(0, y, W, line);
      break;
    }
    case 'zoompulse': {
      // 每 0.5 秒快速推近再回到原位
      const source = copy();
      const beat = (local % 0.5) / 0.5;
      const scale = 1 + 0.12 * k * Math.max(0, 1 - beat * 2.2) ** 2;
      ctx.translate(W / 2, H / 2);
      ctx.scale(scale, scale);
      ctx.drawImage(source, -W / 2, -H / 2, W, H);
      break;
    }
    case 'invert': {
      // 一下反相、很快回來
      const phase = (local % 0.6) / 0.6;
      const on = Math.max(0, 1 - phase / 0.3);
      if (on <= 0) break;
      ctx.globalCompositeOperation = 'difference';
      ctx.globalAlpha = Math.min(1, k) * on;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'motionblur': {
      // 往水平方向疊幾張位移的殘影
      const source = copy();
      const steps = 6;
      const spread = W * 0.03 * k;
      ctx.globalAlpha = 0.5 / steps * 2;
      for (let i = 0; i < steps; i++) ctx.drawImage(source, (i / (steps - 1) - 0.5) * spread, 0, W, H);
      break;
    }
    case 'handheld': {
      // 緩慢、不規則的手持晃動（比震動輕很多）
      const source = copy();
      const t = local * 2.2;
      const dx = (Math.sin(t * 1.7) + Math.sin(t * 2.9 + 1)) * 0.5 * W * 0.008 * k;
      const dy = (Math.sin(t * 2.3 + 2) + Math.sin(t * 3.7)) * 0.5 * H * 0.006 * k;
      const rot = Math.sin(t * 1.3) * 0.006 * k;
      ctx.translate(W / 2 + dx, H / 2 + dy);
      ctx.rotate(rot);
      ctx.scale(1.04, 1.04);
      ctx.drawImage(source, -W / 2, -H / 2, W, H);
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
