import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/gif.ts', import.meta.url), 'utf8'));
const { encodeGif, lzw, palette } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

/** 照 GIF 規格解 LZW，用來驗證編碼結果 */
function unlzw(data) {
  let bits = 0, buffer = 0, at = 0, size = 9, table, prev;
  const out = [];
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => [i]); size = 9; prev = null; };
  reset();
  for (;;) {
    while (bits < size) (buffer |= data[at++] << bits), (bits += 8);
    const k = buffer & ((1 << size) - 1);
    buffer >>>= size;
    bits -= size;
    if (k === 256) { reset(); continue; }
    if (k === 257) return out;
    assert.ok(k <= table.length, `壞掉的代碼 ${k}`);
    const entry = k < table.length ? table[k] : [...prev, prev[0]];
    out.push(...entry);
    if (prev && table.length < 4096) table.push([...prev, entry[0]]);
    prev = entry;
    if (table.length === 1 << size && size < 12) size++;
  }
}

test('LZW 壓縮後可以原樣解回來（含超過字典上限的長資料）', () => {
  let seed = 5;
  const random = () => (seed = (seed * 48271) % 2147483647) % 256;
  for (const data of [Uint8Array.of(7), Uint8Array.from({ length: 5000 }, () => 3), Uint8Array.from({ length: 60000 }, random), Uint8Array.from({ length: 30000 }, (_, i) => (i >> 4) & 255)]) {
    assert.deepEqual(unlzw(lzw(data)), [...data]);
  }
});

test('GIF 檔頭、尺寸、影格數和顏色正確', () => {
  const solid = (r, g, b) => { const f = new Uint8ClampedArray(8 * 4 * 4); for (let i = 0; i < f.length; i += 4) f.set([r, g, b, 255], i); return f; };
  const colors = palette([solid(255, 0, 0), solid(0, 0, 255)]);
  assert.equal(colors.length, 2);
  const gif = encodeGif([solid(255, 0, 0), solid(0, 0, 255)], 8, 4, 100);
  assert.equal(String.fromCharCode(...gif.slice(0, 6)), 'GIF89a');
  assert.deepEqual([gif[6], gif[8]], [8, 4]);
  assert.equal(gif.at(-1), 0x3b);
  let frames = 0;
  for (let i = 0; i < gif.length - 2; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xf9) frames++;
  assert.equal(frames, 2);
});
