import test from 'node:test';
import assert from 'node:assert/strict';
import { isDenoiseOn, gateSettings, detectHum, quietestWindow, noiseProfile, checkAudio, strengthFor, boostedVolume, comparePeaks, makeDenoiseLook, parseDenoiseLooks } from '../src/lib/noiseTools.ts';
import { SPECTRAL_WORKLET } from '../src/lib/spectralWorklet.ts';

const SR = 16000;
let seed = 1;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
const make = (sec, fn) => Float32Array.from({ length: Math.floor(sec * SR) }, (_, i) => fn(i / SR));
/** 一秒講話（大聲的 440 Hz）、一秒停頓，一直輪流；加上背景 */
const talk = (bg) => make(4, (t) => (Math.floor(t) % 2 ? 0 : 0.3 * Math.sin(2 * Math.PI * 440 * t)) + bg(t));
const rms = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

test('降噪是否開啟與雜訊閘參數', () => {
  assert.equal(isDenoiseOn(undefined), false);
  assert.equal(isDenoiseOn({ strength: 0, subtract: 50 }), false);
  assert.equal(isDenoiseOn({ strength: 0, hum: 60 }), true);
  assert.equal(gateSettings({ strength: 0 }).threshold, 0);
  assert.ok(Math.abs(gateSettings({ strength: 50 }).threshold - 0.023) < 1e-9);
  const custom = gateSettings({ strength: 50, threshold: 100, reduce: 20, release: 600 });
  assert.ok(Math.abs(custom.threshold - 0.06) < 1e-9);
  assert.deepEqual([custom.depth, custom.release], [0.2, 0.6]);
});

test('哼聲偵測：60 Hz 與 50 Hz 分得出來，乾淨的不誤報', () => {
  const clean = talk(() => 0.001 * rand());
  assert.equal(detectHum(clean, SR), null);
  assert.equal(detectHum(talk((t) => 0.02 * Math.sin(2 * Math.PI * 60 * t) + 0.01 * Math.sin(2 * Math.PI * 120 * t)), SR), 60);
  assert.equal(detectHum(talk((t) => 0.02 * Math.sin(2 * Math.PI * 50 * t)), SR), 50);
});

test('找最安靜的一段，略過完全靜音', () => {
  const x = make(3, (t) => (t < 1 ? 0 : t < 2 ? 0.3 * rand() : 0.01 * rand()));
  const at = quietestWindow(x, SR, 0.5);
  assert.ok(at >= 2 && at <= 2.5, String(at));
});

test('健檢：太吵、爆音、太小聲', () => {
  assert.deepEqual(checkAudio(talk(() => 0.001 * rand()), SR).issues, []);
  assert.ok(checkAudio(talk(() => 0.05 * rand()), SR).issues.includes('noisy'));
  assert.ok(checkAudio(make(2, (t) => Math.max(-1, Math.min(1, 1.6 * Math.sin(2 * Math.PI * 300 * t)))), SR).issues.includes('clip'));
  assert.deepEqual(checkAudio(make(4, (t) => (Math.floor(t) % 2 ? 0 : 0.02 * Math.sin(2 * Math.PI * 440 * t))), SR).issues, ['quiet']);
  assert.deepEqual(checkAudio(new Float32Array(SR), SR).issues, []);
  assert.equal(strengthFor(-50), 0);
  assert.equal(strengthFor(-35), 60);
  assert.equal(boostedVolume(-60, 1), 2);
});

test('頻譜扣除：取樣到的雜音明顯變小，說話的音還在', () => {
  let Processor;
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', SPECTRAL_WORKLET)(class {}, (_, c) => (Processor = c), SR);
  const noise = make(1, () => 0.05 * rand());
  const profile = noiseProfile(noise, SR);
  assert.equal(profile.mag.length, 257);
  const run = (x, amount) => {
    const node = new Processor({ processorOptions: profile });
    const out = new Float32Array(x.length);
    for (let p = 0; p + 128 <= x.length; p += 128) node.process([[x.subarray(p, p + 128)]], [[out.subarray(p, p + 128)]], { amount: [amount] });
    return out.subarray(2048);
  };
  const more = make(2, () => 0.05 * rand());
  assert.ok(rms(run(more, 1)) < rms(more) * 0.35, String(rms(run(more, 1)) / rms(more)));
  // 力道 0 = 原樣通過（只差固定延遲）
  assert.ok(Math.abs(rms(run(more, 0)) - rms(more)) < rms(more) * 0.05);
  const voice = make(2, (t) => 0.3 * Math.sin(2 * Math.PI * 1000 * t));
  assert.ok(rms(run(voice, 1)) > rms(voice) * 0.85);
  assert.equal(noiseProfile(new Float32Array(SR), SR), null);
});

test('前後波形與我的降噪', () => {
  const c = comparePeaks([0.5, 0.5, 0.1, 0.1], [0.5, 0.5, 0.01, 0.1], 2);
  assert.deepEqual(c.cut, [false, false]);
  assert.deepEqual(comparePeaks([0.5, 0.1], [0.5, 0.01], 2).cut, [false, true]);
  const look = makeDenoiseLook('a', '', { strength: 30, volumeBefore: 1 });
  assert.deepEqual(look, { id: 'a', name: '我的降噪', denoise: { strength: 30 } });
  assert.equal(parseDenoiseLooks(JSON.stringify([look, { id: 'b' }])).length, 1);
});
