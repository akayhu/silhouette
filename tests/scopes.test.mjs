import test from 'node:test';
import assert from 'node:assert/strict';
import { clipping, histogram, waveform } from '../src/lib/scopes.ts';

const px = (...rgba) => Uint8ClampedArray.from(rgba.flat());

test('直方圖：各通道分別計數，亮度用 Rec.709；透明的畫素不算', () => {
  const h = histogram(px([255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [10, 10, 10, 0]));
  assert.equal(h.count, 3);
  assert.equal(h.r[255], 1);
  assert.equal(h.g[255], 1);
  assert.equal(h.b[255], 1);
  assert.equal(h.r[0], 2);
  assert.equal(h.l[54], 1); // 純紅的亮度 ≈ 0.2126*255
  assert.equal(h.l[182], 1); // 純綠 ≈ 0.7152*255
  assert.equal(h.l[18], 1); // 純藍 ≈ 0.0722*255
});

test('死黑與過曝比例', () => {
  const data = [];
  for (let i = 0; i < 100; i++) data.push(i < 20 ? [0, 0, 0, 255] : i < 25 ? [255, 255, 255, 255] : [128, 128, 128, 255]);
  const c = clipping(histogram(px(...data)));
  assert.equal(c.shadows, 20);
  assert.equal(c.highlights, 5);
  assert.deepEqual(clipping(histogram(new Uint8ClampedArray(0))), { shadows: 0, highlights: 0 });
});

test('波形：左半黑右半白，左邊的畫素落在最下列、右邊落在最上列', () => {
  const w = 4;
  const h = 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(x < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * w + x) * 4);
  const outW = 4;
  const outH = 8;
  const out = waveform(data, w, h, outW, outH);
  assert.equal(out[(outH - 1) * outW + 0], 2); // 黑：最下列、第一欄，兩個畫素
  assert.equal(out[(outH - 1) * outW + 1], 2);
  assert.equal(out[0 * outW + 2], 2); // 白：最上列
  assert.equal(out[0 * outW + 3], 2);
  assert.equal(out.reduce((s, v) => s + v, 0), 8);
});
