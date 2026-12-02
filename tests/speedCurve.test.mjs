import test from 'node:test';
import assert from 'node:assert/strict';
import { clampFactor, curveFactors, factorToUnit, unitToFactor } from '../src/lib/curveMath.ts';

test('倍速限制在 0.25～4，座標換算互為反函數', () => {
  assert.equal(clampFactor(100), 4);
  assert.equal(clampFactor(0), 0.25);
  assert.equal(clampFactor(NaN), 1);
  assert.equal(factorToUnit(0.25), 0);
  assert.equal(factorToUnit(4), 1);
  for (const f of [0.25, 0.5, 1, 2, 3.3, 4]) assert.ok(Math.abs(unitToFactor(factorToUnit(f)) - f) < 1e-9, String(f));
  assert.equal(unitToFactor(-5), 0.25);
  assert.equal(unitToFactor(9), 4);
});

test('從一組曲線變速的小段算出各段倍數', () => {
  const clip = (id, speed, group = 'g') => ({ id, speed, curve: { id: group, speed: 1, preset: 'custom' } });
  const clips = [{ id: 'x', speed: 1 }, clip('a', 0.5), clip('b', 2), clip('c', 1), { id: 'y', speed: 1 }];
  assert.deepEqual(curveFactors(clips, 'b'), [0.5, 2, 1]);
  assert.equal(curveFactors(clips, 'x'), null);
  // 速度本來就不是 1 的片段：倍數是相對套用前的速度
  const fast = [{ id: 'p', speed: 3, curve: { id: 'h', speed: 2, preset: 'custom' } }];
  assert.deepEqual(curveFactors(fast, 'p'), [1.5]);
});
