import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSeam, seamGain } from '../src/lib/seam.ts';
import { slicePeaks, timeAtFraction, viewWindow } from '../src/lib/waveSlice.ts';
import { MIX_PRESETS, applyMixPreset } from '../src/lib/mixPresets.ts';

test('剪接點淡化：整理與倍率', () => {
  assert.equal(normalizeSeam(0), undefined);
  assert.equal(normalizeSeam('x'), undefined);
  assert.equal(normalizeSeam(9), 0.3);
  assert.equal(normalizeSeam(0.123), 0.12);
  assert.equal(seamGain(0, 5, 0, true, true), 1);
  assert.equal(seamGain(0, 5, 0.1, true, true), 0);
  assert.equal(seamGain(0, 5, 0.1, false, true), 1);
  assert.equal(seamGain(5, 5, 0.1, true, true), 0);
  assert.equal(seamGain(5, 5, 0.1, true, false), 1);
  assert.equal(seamGain(2.5, 5, 0.1, true, true), 1);
  assert.ok(Math.abs(seamGain(0.05, 5, 0.1, true, true) - 0.5) < 1e-9);
});

test('波形放大：切段、正規化、時間換算與視窗', () => {
  const s = new Float32Array(1000);
  s[600] = 0.5;
  s[100] = 0.25;
  const p = slicePeaks(s, 1000, 0.5, 0.75, 5);
  assert.equal(p.length, 5);
  assert.equal(Math.max(...p), 1);
  assert.deepEqual(slicePeaks(s, 1000, 0.9, 0.9, 4), [0, 0, 0, 0]);
  assert.equal(timeAtFraction(2, 6, 0.5), 4);
  assert.equal(timeAtFraction(2, 6, 3), 6);
  assert.deepEqual(viewWindow(10, 5, 2), { from: 2.5, to: 7.5 });
  assert.deepEqual(viewWindow(10, 0, 4), { from: 0, to: 2.5 });
  assert.deepEqual(viewWindow(10, 10, 4), { from: 7.5, to: 10 });
});

test('混音場景：配樂、音效、人聲各依預設調整，閃避設定一起換', () => {
  const d = {
    clips: [{ id: 'c', mediaId: 'v', volume: 1 }, { id: 'c2', mediaId: 'v', volume: 0 }],
    audio: [{ id: 'm', mediaId: 'mus', volume: 0.5 }, { id: 's', mediaId: 'fx', volume: 1 }, { id: 'v', mediaId: 'tts', volume: 1 }],
    duck: undefined,
  };
  const cat = (id) => ({ mus: 'music', fx: 'sfx', tts: 'voice' })[id];
  const talk = applyMixPreset(d, MIX_PRESETS.find((p) => p.id === 'talk'), cat);
  assert.equal(talk.data.audio[0].volume, 0.2);
  assert.equal(talk.data.audio[2].comp, 45);
  assert.equal(talk.data.clips[0].comp, 45);
  assert.equal(talk.data.clips[0].volume, 1);
  assert.deepEqual(talk.data.duck, { off: false, amount: 0.2 });
  const mv = applyMixPreset(d, MIX_PRESETS.find((p) => p.id === 'mv'), cat);
  assert.equal(mv.data.audio[0].volume, 1);
  assert.equal(mv.data.clips[0].volume, 0.15);
  assert.equal(mv.data.clips[1].volume, 0); // 本來就靜音的不動
  assert.equal(mv.data.duck.off, true);
});
