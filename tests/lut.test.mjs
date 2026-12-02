import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCube, sampleLut } from '../src/lib/lutCore.ts';
import { cleanData, pack, unpack, lutBytes } from '../src/lib/projectFileCore.ts';

/** 產生 N³ 的 .cube：fn 把 (r,g,b)（0～1）轉成輸出顏色 */
function cube(n, fn, header = '') {
  const lines = [`TITLE "測試"`, `# 註解`, header, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(fn(r / (n - 1), g / (n - 1), b / (n - 1)).join(' '));
  return lines.join('\n');
}
const near = (a, b, eps = 0.01) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test('恆等調色檔：任何顏色查表都不變', () => {
  const { name, lut } = parseCube(cube(5, (r, g, b) => [r, g, b]));
  assert.equal(name, '測試');
  assert.equal(lut.size, 5);
  assert.equal(lut.data.length, lutBytes(5));
  for (const c of [[0, 0, 0], [1, 1, 1], [0.2, 0.7, 0.4], [1, 0, 0.5]]) assert.ok(near(sampleLut(lut, c), c), String(c));
});

test('紅藍互換的調色檔：資料順序（紅最快、藍最慢）要對', () => {
  const { lut } = parseCube(cube(3, (r, g, b) => [b, g, r]));
  assert.ok(near(sampleLut(lut, [1, 0, 0]), [0, 0, 1]));
  assert.ok(near(sampleLut(lut, [0.25, 0.5, 0.75]), [0.75, 0.5, 0.25]));
});

test('DOMAIN 範圍和數值超出 0～1 都會正規化', () => {
  const text = cube(2, (r, g, b) => [r * 2 - 0.5, g, b], 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1');
  const { lut } = parseCube(text);
  assert.ok(near(sampleLut(lut, [0, 0.5, 0.5]), [0, 0.5, 0.5]));
  assert.ok(near(sampleLut(lut, [1, 0.5, 0.5]), [1, 0.5, 0.5]));
});

test('壞掉或不支援的調色檔會丟出看得懂的訊息', () => {
  assert.throws(() => parseCube('LUT_1D_SIZE 4\n0 0 0'), /1D/);
  assert.throws(() => parseCube('0 0 0'), /LUT_3D_SIZE/);
  assert.throws(() => parseCube('LUT_3D_SIZE 1\n'), /大小/);
  assert.throws(() => parseCube('LUT_3D_SIZE 200\n'), /大小/);
  assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1'), /筆數/);
  assert.throws(() => parseCube('LUT_3D_SIZE 2\nabc def ghi'), /數字/);
});

test('專案檔帶著調色檔打包再讀回來；外來的片段調色檔 id 會被清理', async () => {
  const { lut } = parseCube(cube(3, (r, g, b) => [r, g, b]));
  const data = { aspect: '9:16', media: [], clips: [{ id: 'c', mediaId: 'm', filter: { preset: 'none', lut: 'good-id', lutAmount: 9 } }, { id: 'd', mediaId: 'm', filter: { preset: 'none', lut: '../etc/passwd' } }], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 1 };
  const manifest = { version: 1, name: 'x', thumbnail: null, data, files: [], fonts: [], luts: [{ id: 'good-id', name: '測試', size: 3 }] };
  const out = await unpack(pack(manifest, [new Blob([lut.data])]));
  assert.equal(out.luts.length, 1);
  assert.equal(out.luts[0].size, lutBytes(3));
  assert.equal(out.manifest.data.clips[0].filter.lut, 'good-id');
  assert.equal(out.manifest.data.clips[0].filter.lutAmount, 1);
  assert.equal(out.manifest.data.clips[1].filter.lut, undefined);
  // 舊版專案檔沒有調色檔欄位
  const { luts: _drop, ...legacy } = manifest;
  const old = await unpack(pack(legacy, []));
  assert.deepEqual(old.manifest.luts, []);
  assert.ok(cleanData(data));
});
