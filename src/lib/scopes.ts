/**
 * 直方圖與波形示波器：調色時看畫面亮度分佈，一眼看出過曝、死黑和偏色。
 * 只讀預覽畫面的畫素，不影響畫面和匯出。
 */
export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  /** 亮度（Rec.709） */
  l: Uint32Array;
  /** 取樣的畫素數 */
  count: number;
}

const luma = (r: number, g: number, b: number) => Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);

/** data 是 RGBA 畫素；透明的畫素不算 */
export function histogram(data: Uint8ClampedArray | Uint8Array): Histogram {
  const h: Histogram = { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), l: new Uint32Array(256), count: 0 };
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 8) continue;
    h.r[data[i]]++;
    h.g[data[i + 1]]++;
    h.b[data[i + 2]]++;
    h.l[luma(data[i], data[i + 1], data[i + 2])]++;
    h.count++;
  }
  return h;
}

/** 亮度在 low 以下（死黑）和 high 以上（過曝）的畫素各占幾 % */
export function clipping(h: Histogram, low = 4, high = 251): { shadows: number; highlights: number } {
  if (!h.count) return { shadows: 0, highlights: 0 };
  let s = 0;
  let hi = 0;
  for (let v = 0; v <= low; v++) s += h.l[v];
  for (let v = high; v < 256; v++) hi += h.l[v];
  return { shadows: (s / h.count) * 100, highlights: (hi / h.count) * 100 };
}

/**
 * 亮度波形：橫軸是畫面由左到右，縱軸是亮度（上方亮、下方暗），每一格數有多少畫素。
 * 回傳 outW×outH 的次數表（列由上到下對應亮度 255→0）。
 */
export function waveform(data: Uint8ClampedArray | Uint8Array, w: number, h: number, outW: number, outH: number): Uint32Array {
  const out = new Uint32Array(outW * outH);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 8) continue;
      const l = luma(data[i], data[i + 1], data[i + 2]);
      const col = Math.min(outW - 1, Math.floor((x * outW) / w));
      const row = Math.min(outH - 1, Math.floor(((255 - l) * outH) / 256));
      out[row * outW + col]++;
    }
  }
  return out;
}

/** 畫直方圖：灰色填滿是亮度，紅綠藍三條線疊在上面；高度用最高的格子（略過頭尾兩格）當 100% */
export function drawHistogram(ctx: CanvasRenderingContext2D, h: Histogram, W: number, H: number) {
  ctx.clearRect(0, 0, W, H);
  let max = 1;
  for (const arr of [h.r, h.g, h.b, h.l]) for (let v = 2; v < 254; v++) max = Math.max(max, arr[v]);
  const y = (n: number) => H - Math.min(1, n / max) * (H - 2);
  ctx.fillStyle = 'rgba(200,200,200,0.35)';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let v = 0; v < 256; v++) ctx.lineTo((v / 255) * W, y(h.l[v]));
  ctx.lineTo(W, H);
  ctx.fill();
  ctx.lineWidth = 1.2;
  for (const [arr, color] of [[h.r, '#ff5050'], [h.g, '#40e060'], [h.b, '#5090ff']] as const) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let v = 0; v < 256; v++) (v ? ctx.lineTo : ctx.moveTo).call(ctx, (v / 255) * W, y(arr[v]));
    ctx.stroke();
  }
}

/** 畫波形：次數越多越亮（開根號讓稀疏的地方也看得到） */
export function drawWaveform(ctx: CanvasRenderingContext2D, counts: Uint32Array, outW: number, outH: number, W: number, H: number) {
  ctx.clearRect(0, 0, W, H);
  let max = 1;
  for (const n of counts) max = Math.max(max, n);
  const cw = W / outW;
  const ch = H / outH;
  for (let row = 0; row < outH; row++) {
    for (let col = 0; col < outW; col++) {
      const n = counts[row * outW + col];
      if (!n) continue;
      ctx.fillStyle = `rgba(80,255,140,${Math.min(1, Math.sqrt(n / max) * 1.4)})`;
      ctx.fillRect(col * cw, row * ch, Math.ceil(cw), Math.ceil(ch));
    }
  }
  // 參考線：25%、50%、75% 亮度
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.moveTo(0, H * f);
    ctx.lineTo(W, H * f);
    ctx.stroke();
  }
}
