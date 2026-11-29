/** 最小的動畫 GIF 編碼器：整段共用 256 色調色盤（中位切割），LZW 壓縮 */

type RGB = [number, number, number];

/** 取樣所有影格的顏色，切成最多 256 組 */
export function palette(frames: ArrayLike<number>[], max = 256): RGB[] {
  const counts = new Map<number, number>();
  const step = Math.max(1, Math.floor((frames.length * (frames[0]?.length ?? 0)) / 4 / 60_000));
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i += 4 * step) {
      // 每色取 5 位元
      const key = ((frame[i] >> 3) << 10) | ((frame[i + 1] >> 3) << 5) | (frame[i + 2] >> 3);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  type Entry = { c: RGB; n: number };
  let boxes: Entry[][] = [[...counts].map(([k, n]) => ({ c: [((k >> 10) << 3) | 4, (((k >> 5) & 31) << 3) | 4, ((k & 31) << 3) | 4] as RGB, n }))];
  const spread = (box: Entry[]) => {
    let best = { channel: 0, range: -1 };
    for (let ch = 0; ch < 3; ch++) {
      let lo = 255, hi = 0;
      for (const e of box) (lo = Math.min(lo, e.c[ch])), (hi = Math.max(hi, e.c[ch]));
      if (hi - lo > best.range) best = { channel: ch, range: hi - lo };
    }
    return best;
  };
  while (boxes.length < max) {
    let pick = -1, score = 0, channel = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      const s = spread(box);
      const value = s.range * Math.sqrt(box.reduce((n, e) => n + e.n, 0));
      if (value > score) (score = value), (pick = i), (channel = s.channel);
    });
    if (pick < 0) break;
    const box = boxes[pick].sort((a, b) => a.c[channel] - b.c[channel]);
    const half = box.reduce((n, e) => n + e.n, 0) / 2;
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length - 1; i++) {
      acc += box[i].n;
      cut = i + 1;
      if (acc >= half) break;
    }
    boxes = [...boxes.slice(0, pick), box.slice(0, cut), box.slice(cut), ...boxes.slice(pick + 1)];
  }
  return boxes
    .filter((b) => b.length)
    .map((box) => {
      const total = box.reduce((n, e) => n + e.n, 0);
      return [0, 1, 2].map((ch) => Math.round(box.reduce((s, e) => s + e.c[ch] * e.n, 0) / total)) as RGB;
    });
}

/** 每個像素換成調色盤編號；加一點規律抖色，漸層比較不會一階一階 */
export function indexFrame(rgba: ArrayLike<number>, width: number, colors: RGB[], cache = new Map<number, number>()): Uint8Array {
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const out = new Uint8Array(rgba.length / 4);
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let p = 0; p < out.length; p++) {
    const dither = bayer[(p % width & 3) + (Math.floor(p / width) & 3) * 4] - 7.5;
    const r = clamp(rgba[p * 4] + dither) >> 2, g = clamp(rgba[p * 4 + 1] + dither) >> 2, b = clamp(rgba[p * 4 + 2] + dither) >> 2;
    const key = (r << 12) | (g << 6) | b;
    let index = cache.get(key);
    if (index === undefined) {
      let best = Infinity;
      index = 0;
      for (let i = 0; i < colors.length; i++) {
        const d = (colors[i][0] - r * 4) ** 2 + (colors[i][1] - g * 4) ** 2 + (colors[i][2] - b * 4) ** 2;
        if (d < best) (best = d), (index = i);
      }
      cache.set(key, index);
    }
    out[p] = index;
  }
  return out;
}

/** GIF 的 LZW：8 位元色彩 */
export function lzw(indices: Uint8Array): Uint8Array {
  const out: number[] = [];
  let buffer = 0, bits = 0, size = 9;
  const write = (code: number) => {
    buffer |= code << bits;
    bits += size;
    while (bits >= 8) (out.push(buffer & 255), (buffer >>>= 8), (bits -= 8));
  };
  const CLEAR = 256, END = 257;
  let table = new Map<number, number>();
  let next = 258;
  write(CLEAR);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    write(prefix);
    if (next < 4096) {
      table.set(key, next++);
      // 解碼端晚一步建表，超過才加寬
      if (next > 1 << size && size < 12) size++;
    } else {
      write(CLEAR);
      table = new Map();
      next = 258;
      size = 9;
    }
    prefix = k;
  }
  write(prefix);
  write(END);
  if (bits) out.push(buffer & 255);
  return Uint8Array.from(out);
}

export function encodeGif(frames: ArrayLike<number>[], width: number, height: number, delayMs: number): Uint8Array {
  const colors = palette(frames);
  const cache = new Map<number, number>();
  const bytes: number[] = [];
  const text = (s: string) => bytes.push(...[...s].map((c) => c.charCodeAt(0)));
  const short = (v: number) => bytes.push(v & 255, (v >> 8) & 255);
  text('GIF89a');
  short(width);
  short(height);
  bytes.push(0xf7, 0, 0);
  for (let i = 0; i < 256; i++) bytes.push(...(colors[i] ?? [0, 0, 0]));
  // 無限循環
  bytes.push(0x21, 0xff, 11);
  text('NETSCAPE2.0');
  bytes.push(3, 1, 0, 0, 0);
  for (const frame of frames) {
    bytes.push(0x21, 0xf9, 4, 0);
    short(Math.max(2, Math.round(delayMs / 10)));
    bytes.push(0, 0, 0x2c);
    short(0);
    short(0);
    short(width);
    short(height);
    bytes.push(0, 8);
    const data = lzw(indexFrame(frame, width, colors, cache));
    for (let i = 0; i < data.length; i += 255) {
      const block = data.subarray(i, i + 255);
      bytes.push(block.length);
      for (const b of block) bytes.push(b);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}
