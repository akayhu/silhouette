import test from 'node:test';
import assert from 'node:assert/strict';
import { gainToTarget, integratedLoudness } from '../src/lib/lufs.ts';

const sine = (amp, seconds, fs = 48000, f = 1000) => Float32Array.from({ length: Math.round(seconds * fs) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / fs));

test('響度：1kHz 正弦波的量測值符合 BS.1770 的理論值', () => {
  const x = sine(0.1, 5);
  // 雙聲道各 −20 dBFS 的正弦波約 −20.0 LUFS（1kHz 的 K 加權剛好抵消 −0.691 的校正）；單聲道少 3 dB
  assert.ok(Math.abs(integratedLoudness([x, x], 48000) - -20.0) < 0.3);
  assert.ok(Math.abs(integratedLoudness([x], 48000) - -23.0) < 0.3);
  // 取樣率不同，結果也一致
  assert.ok(Math.abs(integratedLoudness([sine(0.1, 5, 44100), sine(0.1, 5, 44100)], 44100) - -20.0) < 0.3);
});

test('響度：整段無聲或太短回傳 null；安靜的段落不拉低結果（閘門）', () => {
  assert.equal(integratedLoudness([new Float32Array(48000 * 3)], 48000), null);
  assert.equal(integratedLoudness([sine(0.1, 0.2)], 48000), null);
  const loud = sine(0.1, 3);
  const quiet = sine(0.00001, 3);
  const mixed = new Float32Array(loud.length + quiet.length);
  mixed.set(loud);
  mixed.set(quiet, loud.length);
  assert.ok(Math.abs(integratedLoudness([mixed], 48000) - integratedLoudness([loud], 48000)) < 0.3);
});

test('要調多少倍：兩倍振幅差約 6 dB，並限制範圍', () => {
  assert.ok(Math.abs(gainToTarget(-20, -14) - 1.995) < 0.01);
  assert.equal(gainToTarget(-60, -14), 4);
  assert.equal(gainToTarget(0, -40), 0.2);
});
