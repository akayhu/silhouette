import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDereverb, checkAudioSpread, copyDenoise, denoiseEnv, dereverbGain, envFromRegions, hissAmount, makeNoiseSample, parseNoiseSamples, scanNoise, suggestFor } from '../src/lib/noiseExtra.ts';

const SR = 8000;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const noise = (sec, amp) => Float32Array.from({ length: sec * SR }, () => rnd() * amp);

test('強度曲線：沒曲線＝1、內插、頭尾維持', () => {
  assert.equal(denoiseEnv(undefined, 1), 1);
  const e = [{ t: 2, v: 0 }, { t: 4, v: 1 }];
  assert.deepEqual([denoiseEnv(e, 0), denoiseEnv(e, 3), denoiseEnv(e, 9)], [0, 0.5, 1]);
});

test('分段掃描：找出中間變吵的區段', () => {
  const x = new Float32Array(10 * SR);
  x.set(noise(10, 0.002));
  x.set(noise(3, 0.06), 4 * SR);
  const r = scanNoise(x, SR, 1, 6);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].from, r[0].to], [4, 7]);
  assert.equal(scanNoise(noise(10, 0.002), SR).length, 0);
  assert.equal(scanNoise(new Float32Array(10 * SR), SR).length, 0);
});

test('區段 → 強度曲線', () => {
  const env = envFromRegions([{ from: 4, to: 7 }], 100, 10, 0.5);
  assert.equal(denoiseEnv(env, 100), 0);
  assert.equal(denoiseEnv(env, 105), 1);
  assert.equal(denoiseEnv(env, 109), 0);
  assert.ok(env.every((p, i) => i === 0 || p.t > env[i - 1].t));
  assert.deepEqual(envFromRegions([], 0, 10), []);
  const edge = envFromRegions([{ from: 0, to: 10 }], 0, 10);
  assert.equal(denoiseEnv(edge, 5), 1);
});

test('整段健檢：後半段才吵也抓得到', () => {
  const x = new Float32Array(60 * SR);
  const speech = (from, to, amp) => { for (let i = from * SR; i < to * SR; i++) x[i] = Math.sin(i / 7) * amp; };
  x.set(noise(60, 0.001));
  for (let s = 0; s < 60; s += 4) speech(s, s + 2, 0.3);
  const quiet = checkAudioSpread(x.slice(0, 30 * SR), SR);
  const whole = checkAudioSpread(x, SR);
  assert.ok(!quiet.issues.includes('noisy'));
  for (let i = 35 * SR; i < 60 * SR; i++) x[i] += rnd() * 0.08;
  const after = checkAudioSpread(x, SR);
  assert.ok(after.issues.includes('noisy'), JSON.stringify(after));
  assert.ok(after.floorDb > whole.floorDb);
});

test('嘶聲量測與推薦', () => {
  const white = noise(2, 0.05);
  const rumble = Float32Array.from({ length: 2 * SR }, (_, i) => Math.sin((2 * Math.PI * 40 * i) / SR) * 0.05);
  assert.ok(hissAmount(white) > 55, String(hissAmount(white)));
  assert.ok(hissAmount(rumble) < 10);
  assert.equal(hissAmount(new Float32Array(100)), 0);
  const rep = (o) => ({ floorDb: -50, levelDb: -20, issues: [], hum: null, ...o });
  assert.equal(suggestFor(rep({}), 40, 70).hiss, 56);
  assert.equal(suggestFor(rep({}), 40, 20).hiss, undefined);
  assert.equal(suggestFor(rep({}), 0, 70).hiss, undefined);
  assert.equal(suggestFor(rep({ issues: ['wind'] }), 40, 0).lowCut, 120);
  assert.equal(suggestFor(rep({ floorDb: -30 }), 40, 0).sample, true);
  assert.equal(suggestFor(rep({}), 40, 0).sample, false);
});

test('去回音：殘響尾巴被壓低、說話本體不動', () => {
  assert.equal(dereverbGain(0.5, 0.5, 1), 1);
  assert.equal(dereverbGain(0.1, 0.5, 0), 1);
  assert.ok(dereverbGain(0.01, 0.5, 1) < 0.3);
  const x = new Float32Array(3 * SR);
  for (let i = 0; i < SR; i++) x[i] = Math.sin(i / 5) * 0.5;
  for (let i = SR; i < 2.5 * SR; i++) x[i] = Math.sin(i / 5) * 0.5 * Math.exp(-(i - SR) / (SR * 0.15));
  const y = applyDereverb(x, SR, 1);
  const rms = (a, from, to) => Math.sqrt(a.slice(from * SR, to * SR).reduce((s, v) => s + v * v, 0) / ((to - from) * SR));
  assert.ok(rms(y, 0.2, 0.9) > rms(x, 0.2, 0.9) * 0.97, '本體不動');
  assert.ok(rms(y, 1.6, 2.2) < rms(x, 1.6, 2.2) * 0.6, '尾巴被壓');
  assert.deepEqual(Array.from(applyDereverb(x, SR, 0).slice(0, 50)), Array.from(x.slice(0, 50)));
});

test('套用降噪：保留目標的雜音樣本與曲線', () => {
  const src = { strength: 80, hiss: 30, lowCut: 100, reverb: 20, noise: { sr: 1, mag: [1] }, subtract: 70, env: [{ t: 0, v: 1 }] };
  const dst = { strength: 10, noise: { sr: 2, mag: [2] }, subtract: 40 };
  const r = copyDenoise(src, dst);
  assert.equal(r.strength, 80); assert.equal(r.lowCut, 100); assert.equal(r.reverb, 20);
  assert.deepEqual(r.noise, dst.noise); assert.equal(r.subtract, 40); assert.equal(r.env, undefined);
  assert.equal(copyDenoise(src, undefined).noise, undefined);
});

test('我的雜音：存取與壞資料', () => {
  const s = makeNoiseSample('a', '  客廳冷氣  ', { sr: 48000, mag: Array.from({ length: 20 }, (_, i) => i / 20) });
  assert.equal(s.name, '客廳冷氣');
  assert.equal(parseNoiseSamples(JSON.stringify([s]))[0].id, 'a');
  assert.deepEqual(parseNoiseSamples('壞掉'), []);
  assert.deepEqual(parseNoiseSamples(JSON.stringify([{ id: 'x', name: 'y', noise: { sr: 1, mag: [1] } }])), []);
  assert.equal(makeNoiseSample('b', '', s.noise).name, '我的雜音');
});
