/** 內建素材：用程式畫出來的背景與特效圖（沒有版權、不用下載），加進素材庫就跟一般圖片一樣用 */
import type { BlendMode } from './blend';

export interface BuiltinSpec {
  id: string;
  name: string;
  group: '背景' | '特效' | '倒數';
  hint: string;
  /** 疊加時建議的混合模式；沒有就是一般疊上去 */
  blend?: BlendMode;
}

export const BUILTINS: BuiltinSpec[] = [
  { id: 'paper', name: '紙紋背景', group: '背景', hint: '米白色紙張，帶細細的纖維' },
  { id: 'weave', name: '布紋背景', group: '背景', hint: '淡灰色的編織紋理' },
  { id: 'dusk', name: '暮色漸層', group: '背景', hint: '紫到橘的柔和漸層，當字幕卡底色' },
  { id: 'grain', name: '底片顆粒', group: '特效', hint: '細細的顆粒，疊在畫面上增加質感', blend: 'overlay' },
  { id: 'bokeh', name: '光斑', group: '特效', hint: '黑底的柔焦光點，疊加用濾色', blend: 'screen' },
  { id: 'leak', name: '漏光', group: '特效', hint: '暖色的光從邊緣漏進來，疊加用濾色', blend: 'screen' },
  { id: 'filmnoise', name: '膠卷雜訊', group: '特效', hint: '刮痕與灰塵，老膠卷的感覺，疊加用濾色', blend: 'screen' },
  { id: 'vignette', name: '暈角', group: '特效', hint: '四周壓暗，讓視線集中在中間' },
  { id: 'count3', name: '倒數 3', group: '倒數', hint: '黑底大數字，每張放 1 秒' },
  { id: 'count2', name: '倒數 2', group: '倒數', hint: '黑底大數字，每張放 1 秒' },
  { id: 'count1', name: '倒數 1', group: '倒數', hint: '黑底大數字，每張放 1 秒' },
];

export const builtinOf = (id: string | undefined) => BUILTINS.find((b) => b.id === id);

/** 固定種子的亂數：同一個素材每次畫出來都一樣 */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;

function paper(c: Ctx, w: number, h: number, r: () => number) {
  c.fillStyle = '#f4efe4';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 900; i++) {
    c.fillStyle = `rgba(120,100,70,${0.03 + r() * 0.05})`;
    c.fillRect(r() * w, r() * h, 1 + r() * 2, 1);
  }
  c.strokeStyle = 'rgba(150,130,100,0.08)';
  for (let i = 0; i < (w * h) / 6000; i++) {
    const x = r() * w;
    const y = r() * h;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (r() - 0.5) * 24, y + (r() - 0.5) * 8);
    c.stroke();
  }
}

function weave(c: Ctx, w: number, h: number) {
  c.fillStyle = '#d9dadd';
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) {
    c.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.07)';
    c.fillRect(0, y, w, 2);
  }
  for (let x = 0; x < w; x += 4) {
    c.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.06)';
    c.fillRect(x, 0, 2, h);
  }
}

function dusk(c: Ctx, w: number, h: number) {
  const g = c.createLinearGradient(0, 0, w * 0.4, h);
  g.addColorStop(0, '#3a2a6b');
  g.addColorStop(0.55, '#b4568f');
  g.addColorStop(1, '#ffb36b');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

function grain(c: Ctx, w: number, h: number, r: () => number) {
  const img = c.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r() < 0.5 ? 0 : 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = Math.floor(r() * 120);
  }
  c.putImageData(img, 0, 0);
}

function bokeh(c: Ctx, w: number, h: number, r: () => number) {
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  const hues = [38, 30, 50, 330, 200];
  for (let i = 0; i < 26; i++) {
    const rad = Math.min(w, h) * (0.04 + r() * 0.11);
    const x = r() * w;
    const y = r() * h;
    const hue = hues[Math.floor(r() * hues.length)];
    const g = c.createRadialGradient(x, y, rad * 0.2, x, y, rad);
    g.addColorStop(0, `hsla(${hue},90%,70%,0.55)`);
    g.addColorStop(0.85, `hsla(${hue},90%,60%,0.35)`);
    g.addColorStop(1, `hsla(${hue},90%,60%,0)`);
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, rad, 0, Math.PI * 2);
    c.fill();
  }
}

function leak(c: Ctx, w: number, h: number) {
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  const spots: [number, number, number, string][] = [
    [0, h * 0.25, h * 0.9, '255,120,40'],
    [w * 0.15, h * 0.8, h * 0.6, '255,60,90'],
    [w, h * 0.05, h * 0.7, '255,190,70'],
  ];
  for (const [x, y, rad, rgb] of spots) {
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${rgb},0.95)`);
    g.addColorStop(0.5, `rgba(${rgb},0.4)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
}

function filmnoise(c: Ctx, w: number, h: number, r: () => number) {
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    const x = r() * w;
    c.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.3})`;
    c.fillRect(x, r() * h * 0.4, 1 + (r() < 0.3 ? 1 : 0), h * (0.3 + r() * 0.7));
  }
  for (let i = 0; i < 160; i++) {
    c.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.6})`;
    const s = 0.8 + r() * 2.2;
    c.beginPath();
    c.arc(r() * w, r() * h, s, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 6; i++) {
    c.beginPath();
    let x = r() * w;
    let y = r() * h;
    c.moveTo(x, y);
    for (let k = 0; k < 5; k++) c.lineTo((x += (r() - 0.5) * 30), (y += (r() - 0.5) * 30));
    c.stroke();
  }
}

function vignette(c: Ctx, w: number, h: number) {
  const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.75)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

function count(c: Ctx, w: number, h: number, n: string) {
  c.fillStyle = '#0d0e12';
  c.fillRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const rad = Math.min(w, h) * 0.3;
  c.strokeStyle = 'rgba(255,255,255,0.25)';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(cx, cy, rad, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.moveTo(cx - rad * 1.5, cy);
  c.lineTo(cx + rad * 1.5, cy);
  c.moveTo(cx, cy - rad * 1.5);
  c.lineTo(cx, cy + rad * 1.5);
  c.stroke();
  c.fillStyle = '#fff';
  c.font = `800 ${rad * 1.5}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(n, cx, cy + rad * 0.06);
}

/** 畫出一張內建素材，回傳 PNG */
export function renderBuiltin(id: string, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const r = rng(id.split('').reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7));
  if (id === 'paper') paper(c, width, height, r);
  else if (id === 'weave') weave(c, width, height);
  else if (id === 'dusk') dusk(c, width, height);
  else if (id === 'grain') grain(c, width, height, r);
  else if (id === 'bokeh') bokeh(c, width, height, r);
  else if (id === 'leak') leak(c, width, height);
  else if (id === 'filmnoise') filmnoise(c, width, height, r);
  else if (id === 'vignette') vignette(c, width, height);
  else if (id.startsWith('count')) count(c, width, height, id.slice(5));
  else throw new Error('沒有這個內建素材');
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('畫不出素材'))), 'image/png'));
}
