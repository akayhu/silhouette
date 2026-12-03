import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTone, panAt, pitchRatio } from '../src/lib/tone.ts';

test('變調與聲像：整理、限制範圍、預設值當作沒有', () => {
  assert.equal(normalizeTone(undefined), undefined);
  assert.equal(normalizeTone({ pitch: 0, pan: 0 }), undefined);
  assert.equal(normalizeTone({ pan: 0.3, panTo: 0.3 }).panTo, undefined);
  assert.deepEqual(normalizeTone({ pitch: 99, pan: -5, panTo: 1 }), { pitch: 12, pan: -1, panTo: 1 });
  assert.deepEqual(normalizeTone({ pitch: 2.4 }), { pitch: 2 });
  assert.equal(normalizeTone({ pitch: 'x', pan: NaN }), undefined);
});

test('音高比例與聲像滑動', () => {
  assert.equal(pitchRatio(0), 1);
  assert.ok(Math.abs(pitchRatio(12) - 2) < 1e-9 && Math.abs(pitchRatio(-12) - 0.5) < 1e-9);
  assert.equal(panAt(undefined, 0.5), 0);
  assert.equal(panAt({ pan: 0.4 }, 0.9), 0.4);
  assert.equal(panAt({ pan: -1, panTo: 1 }, 0.5), 0);
  assert.equal(panAt({ pan: -1, panTo: 1 }, 2), 1);
});
