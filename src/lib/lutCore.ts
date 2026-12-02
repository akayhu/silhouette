/**
 * 調色檔（.cube 3D LUT）的解析。LUT 是一張「顏色對照表」：輸入每個顏色，查表得到調色後的顏色。
 * 這裡只做純計算（不碰瀏覽器），方便測試。
 */

/** 沒有效果的 2×2×2 查表：只做銳化時墊著用 */
export const IDENTITY_LUT: Lut3D = {
  size: 2,
  data: new Uint8Array(Array.from({ length: 8 }, (_, i) => {
    const r = i % 2;
    const b = Math.floor(i / 2) % 2;
    const g = Math.floor(i / 4);
    return { r, g, b, at: (g * 4 + b * 2 + r) * 4 };
  }).sort((a, b) => a.at - b.at).flatMap(({ r, g, b }) => [r * 255, g * 255, b * 255, 255])),
};

export const MAX_LUT_FILE_BYTES = 8 * 1024 * 1024;
/** 邊長上限：65³ 約 27 萬格，再大的調色檔對短影音沒有差別 */
export const MAX_LUT_SIZE = 65;

export interface Lut3D {
  /** 邊長 N（表有 N×N×N 格） */
  size: number;
  /** 排成「N 個藍色切片橫向排開」的貼圖：寬 N×N、高 N，每格 RGBA 各 1 位元組 */
  data: Uint8Array;
}

const num = (s: string) => {
  const v = Number(s);
  if (!Number.isFinite(v)) throw new Error('調色檔裡有讀不懂的數字');
  return v;
};

/** 解析 .cube 文字；只支援 3D LUT。格式錯誤丟出看得懂的訊息 */
export function parseCube(text: string): { name: string; lut: Lut3D } {
  let name = '';
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  let values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const [head, ...rest] = line.split(/\s+/);
    switch (head) {
      case 'TITLE':
        name = line.slice(5).trim().replace(/^"|"$/g, '');
        break;
      case 'LUT_1D_SIZE':
        throw new Error('這是 1D 調色檔，目前只支援 3D（LUT_3D_SIZE）的 .cube');
      case 'LUT_3D_SIZE': {
        size = Math.floor(num(rest[0] ?? ''));
        if (size < 2 || size > MAX_LUT_SIZE) throw new Error(`調色檔的大小要在 2～${MAX_LUT_SIZE} 之間`);
        values = new Array<number>();
        break;
      }
      case 'DOMAIN_MIN':
        min = rest.slice(0, 3).map(num);
        break;
      case 'DOMAIN_MAX':
        max = rest.slice(0, 3).map(num);
        break;
      case 'LUT_3D_INPUT_RANGE':
      case 'LUT_IN_VIDEO_RANGE':
      case 'LUT_OUT_VIDEO_RANGE':
        break;
      default: {
        // 資料列：三個 0～1 的小數
        if (!size) throw new Error('調色檔缺少 LUT_3D_SIZE，不是正確的 .cube 檔');
        if (rest.length < 2) throw new Error('調色檔格式不正確');
        values.push(num(head), num(rest[0]), num(rest[1]));
      }
    }
  }
  if (!size) throw new Error('調色檔缺少 LUT_3D_SIZE，不是正確的 .cube 檔');
  const cells = size ** 3;
  if (values.length !== cells * 3) throw new Error(`調色檔資料筆數不對（應該有 ${cells} 筆，實際 ${Math.floor(values.length / 3)} 筆）`);

  const data = new Uint8Array(cells * 4);
  const norm = (v: number, c: number) => {
    const span = max[c] - min[c];
    return Math.min(1, Math.max(0, span > 0 ? (v - min[c]) / span : v));
  };
  // .cube 的順序：紅色變最快，再來綠色，最後藍色；貼圖是第 b 片藍色切片放在 x = b×N 起的位置
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const from = (r + g * size + b * size * size) * 3;
        const to = (g * size * size + b * size + r) * 4;
        data[to] = Math.round(norm(values[from], 0) * 255);
        data[to + 1] = Math.round(norm(values[from + 1], 1) * 255);
        data[to + 2] = Math.round(norm(values[from + 2], 2) * 255);
        data[to + 3] = 255;
      }
    }
  }
  return { name: name.slice(0, 60), lut: { size, data } };
}

/** 用同樣的方式查表（三線性內插），給測試和預覽縮圖用；rgb 都是 0～1 */
export function sampleLut(lut: Lut3D, rgb: [number, number, number]): [number, number, number] {
  const n = lut.size;
  const at = (r: number, g: number, b: number) => {
    const i = (g * n * n + b * n + r) * 4;
    return [lut.data[i] / 255, lut.data[i + 1] / 255, lut.data[i + 2] / 255];
  };
  const [fr, fg, fb] = rgb.map((v) => Math.min(1, Math.max(0, v)) * (n - 1));
  const [r0, g0, b0] = [Math.floor(fr), Math.floor(fg), Math.floor(fb)];
  const [r1, g1, b1] = [Math.min(n - 1, r0 + 1), Math.min(n - 1, g0 + 1), Math.min(n - 1, b0 + 1)];
  const [tr, tg, tb] = [fr - r0, fg - g0, fb - b0];
  const out: [number, number, number] = [0, 0, 0];
  for (const [dr, wr] of [[r0, 1 - tr], [r1, tr]] as const)
    for (const [dg, wg] of [[g0, 1 - tg], [g1, tg]] as const)
      for (const [db, wb] of [[b0, 1 - tb], [b1, tb]] as const) {
        const c = at(dr, dg, db);
        const w = wr * wg * wb;
        out[0] += c[0] * w;
        out[1] += c[1] * w;
        out[2] += c[2] * w;
      }
  return out;
}
