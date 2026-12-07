import test from 'node:test';
import assert from 'node:assert/strict';
import { charsPerSec, speakUnits, estimateScript, ttsKey, sliceSegments, joinSegments, batchTexts, pushDraftVersion, parsePrefs, toggleFavorite, recordVoiceUse, emptyPrefs, assessRecording, assessClone, addTake, voiceOnly } from '../src/lib/voiceAssist.ts';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const { duckGainAt, originalDuckOf, voiceoverRanges } = await import(url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`)));

test('配音長度估算', () => {
  assert.equal(charsPerSec(180), 4.2);
  assert.ok(charsPerSec(300) > charsPerSec(110));
  assert.equal(charsPerSec(10), charsPerSec(110));
  assert.equal(speakUnits('我有 iPhone 15'), 2 + 2 + 2);
  const t = estimateScript([{ speak: '一二三四五六七八', rate: 1, pause: 1 }, { speak: '一二三四', rate: 1, pause: null }], 180, 0.2);
  assert.ok(Math.abs(t - (12 / 4.2 + 1)) < 0.01, String(t));
});

test('快取鍵、切段接段、分批', () => {
  assert.equal(ttsKey('a', 180, ' 好 '), ttsKey('a', 180, '好'));
  assert.notEqual(ttsKey('a', 180, '好'), ttsKey('a', 200, '好'));
  const x = Float32Array.from({ length: 100 }, (_, i) => i);
  const parts = sliceSegments(x, 10, [{ start: 0, end: 2 }, { start: 5, end: 6 }]);
  assert.deepEqual(parts.map((p) => p.length), [20, 10]);
  const j = joinSegments(parts, 10, 0.5);
  assert.deepEqual(j.segments, [{ start: 0, end: 2 }, { start: 2.5, end: 3.5 }]);
  assert.equal(j.samples[25], 50);
  assert.deepEqual(batchTexts(['aaaa', 'bbbb', 'cc'], 8, 10), [['aaaa', 'bbbb'], ['cc']]);
  assert.deepEqual(batchTexts(['a', 'b', 'c'], 100, 2), [['a', 'b'], ['c']]);
});

test('草稿版本與常用聲音', () => {
  let h = [];
  for (let i = 0; i < 7; i++) h = pushDraftVersion(h, '稿' + i, i);
  assert.equal(h.length, 5);
  assert.equal(h[0].text, '稿6');
  assert.equal(pushDraftVersion(h, '稿4', 99)[0].text, '稿4');
  assert.equal(pushDraftVersion(h, '  ', 1), h);
  let p = toggleFavorite(emptyPrefs(), 'v1');
  assert.deepEqual(toggleFavorite(p, 'v1').favorites, []);
  for (const v of ['a', 'b', 'c', 'd', 'e']) p = recordVoiceUse(p, v, 200, 0.3);
  assert.deepEqual(p.recent, ['e', 'd', 'c', 'b']);
  assert.deepEqual(p.settings.a, { rate: 200, gap: 0.3 });
  assert.deepEqual(parsePrefs('壞'), emptyPrefs());
  assert.deepEqual(parsePrefs(JSON.stringify(p)).favorites, ['v1']);
});

const sr = 8000;
const make = (parts) => { const out = []; let seed = 3; for (const [sec, amp, noise] of parts) for (let i = 0; i < sec * sr; i++) { seed = (seed * 16807) % 2147483647; out.push(amp * Math.sin((2 * Math.PI * 200 * i) / sr) + noise * (seed / 2147483647 - 0.5) * 2); } return Float32Array.from(out); };

test('錄音檢查：安靜清楚、太小聲、破音、噪音大', () => {
  assert.equal(assessRecording(make([[1, 0, 0.001], [2, 0.3, 0.001]]), sr).ok, true);
  assert.match(assessRecording(make([[1, 0, 0.0005], [2, 0.01, 0.0005]]), sr).advice.join(), /音量太小/);
  assert.match(assessRecording(make([[2, 1.5, 0]]).map((v) => Math.max(-1, Math.min(1, v))), sr).advice.join(), /破掉/);
  assert.match(assessRecording(make([[1, 0, 0.05], [2, 0.15, 0.05]]), sr).advice.join(), /噪音/);
  const c = assessClone(make([[4, 0, 0.001], [1, 0.3, 0.001]]), sr);
  assert.match(c.advice.join(), /建議錄/);
  assert.match(c.advice.join(), /空白太多/);
  assert.equal(assessClone(make([[0.5, 0, 0.001], [8, 0.3, 0.001]]), sr).ok, true);
});

test('多次錄音與只留人聲', () => {
  let t = {};
  for (let i = 0; i < 8; i++) t = addTake(t, 'c', 'm' + i);
  assert.equal(t.c.length, 6);
  assert.equal(t.c.at(-1), 'm7');
  const d = { clips: [{ volume: 1 }], overlays: [{ volume: 1 }], audio: [{ mediaId: 'v' }, { mediaId: 'm' }], media: [{ id: 'v', origin: 'tts' }, { id: 'm', origin: 'library' }] };
  const r = voiceOnly(d);
  assert.equal(r.count, 1);
  assert.equal(r.data.clips[0].volume, 0);
  assert.equal(r.data.audio[0].mediaId, 'v');
  assert.equal(d.clips[0].volume, 1);
});

test('旁白壓低原聲：只看配音片段，不看字幕', () => {
  const d = { duck: { original: 0.3 }, media: [{ id: 'v', origin: 'record' }, { id: 'm', origin: 'library' }], audio: [{ id: 'a', mediaId: 'v', start: 5, in: 0, out: 2 }, { id: 'b', mediaId: 'm', start: 0, in: 0, out: 20 }] };
  const r = voiceoverRanges(d);
  assert.deepEqual(r, [{ start: 5, end: 7 }]);
  assert.equal(duckGainAt(r, 6, originalDuckOf(d)), 0.3);
  assert.equal(duckGainAt(r, 1, originalDuckOf(d)), 1);
  assert.equal(originalDuckOf({}), 1);
});
