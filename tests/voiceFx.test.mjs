import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/voiceFx.ts', import.meta.url), 'utf8'));
const { VOICE_WORKLET, VOICE_EFFECTS, voiceMode } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const SR = 48000;
let Processor;
new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', VOICE_WORKLET)(class {}, (_, c) => (Processor = c), SR);

function run(mode, hz, seconds = 1) {
  const fx = new Processor();
  const out = new Float32Array(SR * seconds);
  for (let at = 0; at + 128 <= out.length; at += 128) {
    const input = Float32Array.from({ length: 128 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * (at + i)) / SR));
    const buf = new Float32Array(128);
    fx.process([[input]], [[buf]], { mode: [mode] });
    out.set(buf, at);
  }
  return out;
}
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** 某個頻率的能量 */
function power(x, hz) {
  let re = 0, im = 0;
  for (let i = SR / 10; i < x.length; i++) (re += x[i] * Math.cos((2 * Math.PI * hz * i) / SR)), (im += x[i] * Math.sin((2 * Math.PI * hz * i) / SR));
  return Math.hypot(re, im);
}

test('原聲不改；每種效果都有聲音、不爆音、和原聲不同', () => {
  const dry = run(0, 300);
  assert.ok(Math.abs(rms(dry) - 0.4 / Math.SQRT2) < 0.01);
  for (const { id } of VOICE_EFFECTS) {
    const x = run(voiceMode(id), 300);
    assert.ok(rms(x) > 0.05, `${id} 太小聲`);
    assert.ok(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), `${id} 爆音`);
    assert.ok(x.some((v, i) => Math.abs(v - dry[i]) > 0.05), `${id} 沒變化`);
  }
});

/** 目標頻率附近的能量（簡易變調會在兩側分出旁波，看一個窄頻帶） */
const band = (x, hz) => Math.max(...[-10, -5, 0, 5, 10].map((d) => power(x, hz + d)));

test('花栗鼠升高音調、低沉降低', () => {
  const up = run(voiceMode('chipmunk'), 300);
  assert.ok(band(up, 450) > band(up, 300) * 3);
  const down = run(voiceMode('deep'), 400);
  assert.ok(band(down, 300) > band(down, 400) * 3);
});

test('電話濾掉低頻', () => {
  assert.ok(rms(run(voiceMode('telephone'), 80)) < rms(run(voiceMode('telephone'), 1000)) * 0.5);
});

test('空間混響：輸入停了之後還有殘響，大廳比小房間拖得久，音量不爆', () => {
  const gen = (mode) => {
    const fx = new Processor();
    const out = new Float32Array(SR * 3);
    for (let at = 0; at + 128 <= out.length; at += 128) {
      const input = Float32Array.from({ length: 128 }, (_, i) => (at + i < 2400 ? 0.5 * Math.sin((2 * Math.PI * 300 * (at + i)) / SR) : 0));
      const buf = new Float32Array(128);
      fx.process([[input]], [[buf]], { mode: [mode] });
      out.set(buf, at);
    }
    return out;
  };
  const tail = (x, a, b) => rms(x.slice(Math.round(a * SR), Math.round(b * SR)));
  const room = gen(voiceMode('room'));
  const hall = gen(voiceMode('hall'));
  assert.ok(tail(room, 0.1, 0.3) > 0.01, '小房間要有殘響');
  assert.ok(tail(hall, 0.5, 0.7) > 0.03, '大廳殘響拖得久');
  assert.ok(tail(hall, 0.5, 0.7) > tail(room, 0.5, 0.7) * 5, '大廳比小房間久');
  assert.ok(tail(hall, 2.5, 2.9) < tail(hall, 0.1, 0.3) * 0.1, '殘響要慢慢消失');
  for (const x of [room, hall]) assert.ok(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
});
