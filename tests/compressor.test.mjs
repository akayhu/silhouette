import test from 'node:test';
import assert from 'node:assert/strict';
import { compSettings, createCompChain, normalizeComp } from '../src/lib/compressor.ts';

test('整理：0 和壞資料都當作沒開，其他收斂到 1～100', () => {
  assert.equal(normalizeComp(0), undefined);
  assert.equal(normalizeComp(-5), undefined);
  assert.equal(normalizeComp('x'), undefined);
  assert.equal(normalizeComp(NaN), undefined);
  assert.equal(normalizeComp(37.4), 37);
  assert.equal(normalizeComp(999), 100);
});

test('強度越大，門檻越低、比例越高、補回的音量越多；關閉時完全不動', () => {
  const off = compSettings(undefined);
  assert.equal(off.ratio, 1);
  assert.equal(off.makeup, 0);
  const light = compSettings(30);
  const strong = compSettings(90);
  assert.ok(strong.threshold < light.threshold);
  assert.ok(strong.ratio > light.ratio);
  assert.ok(strong.makeup > light.makeup);
  assert.ok(strong.makeup <= 18);
  assert.ok(light.threshold < 0 && light.ratio > 1);
});

test('壓縮器：參數寫進節點，補回的音量換成倍數；關掉後回到不處理', () => {
  const made = {};
  const param = () => ({ value: 0 });
  const ctx = {
    createDynamicsCompressor: () => (made.comp = { threshold: param(), ratio: param(), knee: param(), attack: param(), release: param(), connect(n) { this.next = n; return n; } }),
    createGain: () => (made.gain = { gain: { value: 1 } }),
  };
  const chain = createCompChain(ctx);
  assert.equal(chain.input, made.comp);
  assert.equal(chain.output, made.gain);
  assert.equal(made.comp.next, made.gain);
  chain.set(60);
  const s = compSettings(60);
  assert.equal(made.comp.threshold.value, s.threshold);
  assert.equal(made.comp.ratio.value, s.ratio);
  assert.ok(Math.abs(made.gain.gain.value - Math.pow(10, s.makeup / 20)) < 1e-12);
  chain.set(undefined);
  assert.equal(made.comp.ratio.value, 1);
  assert.equal(made.gain.gain.value, 1);
});
