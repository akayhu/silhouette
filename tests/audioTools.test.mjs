import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const load = async (file) => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'))).toString('base64'));
const { detectBeats, beatTimes, projectBeatTimes } = await load('beats.ts');
const { fadeFromDrag, maxFade } = await load('fade.ts');
const { createMicMonitor } = await load('micLevel.ts');

const SR = 11025;
/** 每一拍敲一下的聲音，加一點底噪 */
function clicks(bpm, offset, seconds = 20) {
  let seed = 7;
  const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * 0.01;
  const x = Float32Array.from({ length: SR * seconds }, noise);
  for (let t = offset; t < seconds; t += 60 / bpm) {
    const from = Math.round(t * SR);
    for (let i = 0; i < 600 && from + i < x.length; i++) x[from + i] += 0.8 * Math.exp(-i / 120) * Math.sin(i / 3);
  }
  return x;
}

test('節拍：找出速度和第一拍', () => {
  for (const [bpm, offset] of [[90, 0.2], [120, 0], [128, 0.31], [150, 0.1]]) {
    const r = detectBeats(clicks(bpm, offset), SR);
    assert.ok(r, `${bpm} 沒找到`);
    assert.ok(Math.abs(r.bpm - bpm) < 0.6, `${bpm} → ${r.bpm}`);
    // 起點差整數拍是同一組拍點
    const diff = (((r.offset - offset) % (60 / bpm)) + 60 / bpm) % (60 / bpm);
    assert.ok(Math.min(diff, 60 / bpm - diff) < 0.04, `起點 ${offset} → ${r.offset}`);
  }
});

test('節拍：已知速度只找起點；沒有節奏的聲音回傳 null', () => {
  assert.ok(Math.abs(detectBeats(clicks(100, 0.4), SR, 100).offset - 0.4) < 0.04);
  assert.equal(detectBeats(new Float32Array(SR * 10), SR), null);
  assert.equal(detectBeats(Float32Array.from({ length: SR * 10 }, (_, i) => 0.3 * Math.sin(i / 5)), SR), null);
  assert.equal(detectBeats(new Float32Array(100), SR), null);
});

test('節拍：換算到時間軸要考慮裁剪、位置和速度', () => {
  const beat = { bpm: 120, offset: 0.25 };
  assert.deepEqual(beatTimes({ start: 10, in: 1, out: 2.5 }, beat), [10.25, 10.75, 11.25]);
  assert.deepEqual(beatTimes({ start: 0, in: 0.25, out: 1.25, speed: 2 }, beat), [0, 0.25, 0.5]);
  const d = { media: [{ id: 'm', beat }], audio: [{ mediaId: 'm', start: 0, in: 0, out: 1, beats: true }, { mediaId: 'm', start: 5, in: 0, out: 1 }] };
  assert.deepEqual(projectBeatTimes(d), [0.25, 0.75]);
});

test('淡入淡出拖曳：方向正確、有上下限', () => {
  const clip = { in: 0, out: 20, fadeIn: 1, fadeOut: 1 };
  assert.equal(fadeFromDrag(clip, 'fadeIn', 0.5), 1.5);
  assert.equal(fadeFromDrag(clip, 'fadeOut', -0.5), 1.5);
  assert.equal(fadeFromDrag(clip, 'fadeIn', -9), 0);
  assert.equal(fadeFromDrag(clip, 'fadeIn', 99), 5);
  assert.equal(maxFade({ in: 0, out: 4, speed: 2 }), 1);
});

test('麥克風提醒：爆音會停留一下，持續沒聲音才提醒', () => {
  const m = createMicMonitor();
  assert.equal(m(0.3, 0), null);
  assert.equal(m(1, 1), 'clip');
  assert.equal(m(0.3, 2), 'clip');
  assert.equal(m(0.3, 3), null);
  assert.equal(m(0, 4), null);
  assert.equal(m(0, 6.6), 'silent');
  assert.equal(m(0.2, 7), null);
});
