import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/timeStretch.ts', import.meta.url), 'utf8'));
const { timeStretch } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const SR = 48000;
const sine = (hz, seconds) => Float32Array.from({ length: SR * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR));
function measure(x) {
  const from = SR / 10;
  const to = x.length - SR / 10;
  let crossings = 0;
  for (let i = from + 1; i < to; i++) if (x[i - 1] < 0 && x[i] >= 0) crossings++;
  let quietest = 1;
  for (let i = from; i + 960 < to; i += 960) {
    let peak = 0;
    for (let j = 0; j < 960; j++) peak = Math.max(peak, Math.abs(x[i + j]));
    quietest = Math.min(quietest, peak);
  }
  return { hz: crossings / ((to - from) / SR), quietest };
}

for (const speed of [0.5, 0.75, 1.5, 2, 3]) {
  test(`${speed} 倍速：長度跟著改變，音高和音量不變`, () => {
    for (const hz of [180, 440]) {
      const [out] = timeStretch([sine(hz, 2)], speed, SR);
      assert.equal(out.length, Math.round((SR * 2) / speed));
      const m = measure(out);
      assert.ok(Math.abs(m.hz - hz) < hz * 0.02, `${hz}Hz → ${m.hz}`);
      assert.ok(m.quietest > 0.45, `音量掉到 ${m.quietest}`);
    }
  });
}

test('雙聲道一起處理，空輸入不出錯', () => {
  const out = timeStretch([sine(300, 1), sine(300, 1)], 1.5, SR);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], out[1]);
  assert.equal(timeStretch([new Float32Array(0)], 2, SR)[0].length, 1);
});
