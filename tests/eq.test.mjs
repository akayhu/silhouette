import test from 'node:test';
import assert from 'node:assert/strict';
import { createEqChain, EQ_BANDS, EQ_LIMIT, EQ_PRESETS, normalizeEq } from '../src/lib/eq.ts';

test('整理：收斂到 ±12 dB、0.5 為單位，全 0 當作沒設定', () => {
  assert.equal(normalizeEq(undefined), undefined);
  assert.equal(normalizeEq({ low: 0, mid: 0, high: 0 }), undefined);
  assert.equal(normalizeEq({ low: 'x', mid: NaN }), undefined);
  assert.deepEqual(normalizeEq({ low: 99, mid: -99, high: 2.26 }), { low: EQ_LIMIT, mid: -EQ_LIMIT, high: 2.5 });
});

test('預設組合的數值都在範圍內', () => {
  for (const p of EQ_PRESETS) for (const v of Object.values(p.eq)) assert.ok(Math.abs(v) <= EQ_LIMIT, p.id);
  assert.equal(new Set(EQ_PRESETS.map((p) => p.id)).size, EQ_PRESETS.length);
});

test('濾波器：低頻架、中頻、高頻架依序串起來，設定會寫進增益；清除後回到 0', () => {
  const made = [];
  const ctx = {
    createBiquadFilter() {
      const f = { type: '', frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, next: null, connect(n) { this.next = n; return n; } };
      made.push(f);
      return f;
    },
  };
  const chain = createEqChain(ctx);
  assert.deepEqual(made.map((f) => f.type), ['lowshelf', 'peaking', 'highshelf']);
  assert.deepEqual(made.map((f) => f.frequency.value), [EQ_BANDS.low, EQ_BANDS.mid, EQ_BANDS.high]);
  assert.equal(made[0].next, made[1]);
  assert.equal(made[1].next, made[2]);
  assert.equal(chain.input, made[0]);
  assert.equal(chain.output, made[2]);
  chain.set({ low: 6, mid: -3, high: 99 });
  assert.deepEqual(made.map((f) => f.gain.value), [6, -3, EQ_LIMIT]);
  chain.set(undefined);
  assert.deepEqual(made.map((f) => f.gain.value), [0, 0, 0]);
});
