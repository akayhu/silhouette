import test from 'node:test';
import assert from 'node:assert/strict';
import { fft, levelsAt, normalizeViz, WINDOW } from '../src/lib/visualizer.ts';

const sine = (hz, amp = 0.4, rate = 44100, seconds = 2) => ({ data: Float32Array.from({ length: rate * seconds }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate)), rate });

test('傅立葉轉換：1000Hz 的正弦波，能量集中在對的頻率格', () => {
  const rate = 44100;
  const re = Float32Array.from({ length: WINDOW }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / rate));
  const im = new Float32Array(WINDOW);
  fft(re, im);
  const mag = Array.from({ length: WINDOW / 2 }, (_, i) => Math.hypot(re[i], im[i]));
  const peak = mag.indexOf(Math.max(...mag));
  assert.ok(Math.abs(peak * (rate / WINDOW) - 1000) < rate / WINDOW * 1.5);
});

test('波形高度：低音和高音落在不同的長條，安靜時趴下，沒有聲音全是 0', () => {
  const low = levelsAt([{ pcm: sine(150), pos: 0.5, gain: 1 }], 24);
  const high = levelsAt([{ pcm: sine(5000), pos: 0.5, gain: 1 }], 24);
  assert.equal(low.length, 24);
  const argmax = (a) => a.indexOf(Math.max(...a));
  assert.ok(argmax(low) < 8, `低音應在左邊，實際 ${argmax(low)}`);
  assert.ok(argmax(high) > 14, `高音應在右邊，實際 ${argmax(high)}`);
  assert.ok(Math.max(...low) > 0.8);
  const quiet = levelsAt([{ pcm: sine(150), pos: 0.5, gain: 0.01 }], 24);
  assert.ok(Math.max(...quiet) < Math.max(...low) - 0.3);
  assert.deepEqual(levelsAt([], 12), new Array(12).fill(0));
  assert.ok(levelsAt([{ pcm: sine(150), pos: 99, gain: 1 }], 12).every((v) => v === 0), '超過素材長度沒有聲音');
});

test('同一個時間點永遠長一樣（匯出和預覽一致），多個聲源會混在一起', () => {
  const a = levelsAt([{ pcm: sine(300), pos: 0.3, gain: 1 }], 16);
  const b = levelsAt([{ pcm: sine(300), pos: 0.3, gain: 1 }], 16);
  assert.deepEqual(a, b);
  const mixed = levelsAt([{ pcm: sine(150), pos: 0.3, gain: 1 }, { pcm: sine(5000), pos: 0.3, gain: 1 }], 24);
  assert.ok(Math.max(...mixed.slice(0, 8)) > 0.6 && Math.max(...mixed.slice(16)) > 0.6);
});

test('整理設定：壞資料用預設值，數量收斂', () => {
  assert.equal(normalizeViz(undefined), undefined);
  assert.deepEqual(normalizeViz({ style: 'x', color: 'red', count: 999 }), { style: 'bars', color: '#ff5a3c', count: 48 });
  assert.equal(normalizeViz({ count: 1 }).count, 8);
  assert.equal(normalizeViz({ style: 'dots', color: '#00FF00', count: 20 }).style, 'dots');
});
