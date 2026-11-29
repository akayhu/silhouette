import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const detect = url(await compile('retakeDetect.ts'));
const cues = url((await compile('retakeCues.ts')).replace("from './retakeDetect'", `from '${detect}'`));
const repeats = url(await compile('repeatPhrases.ts'));
const { findRepeats } = await import(repeats);
const { findRetakeCues } = await import(cues);
const { suggestCuts } = await import(url((await compile('cutSuggestions.ts')).replace("from './repeatPhrases'", `from '${repeats}'`).replace("from './retakeCues'", `from '${cues}'`)));

/** 每個字 0.2 秒；一個字串是一句字幕 */
function captions(...lines) {
  let t = 0;
  return lines.map((text) => {
    const words = [...text].map((c) => ({ text: c, start: t, end: (t += 0.2) }));
    return { start: words[0].start, end: t, text, words };
  });
}

test('重講跨過字幕換行也抓得到，建議剪掉前面那次', () => {
  const r = findRepeats(captions('如果有個副業每天只剩十分鐘你願', '意嘗試嗎再一次如果有個副業每天', '只剩十分鐘你願意嘗試嗎願意'));
  assert.equal(r.length, 1);
  assert.equal(r[0].start, 0);
  assert.equal(r[0].text, '如果有個副業每天只剩十分鐘你願意嘗試嗎再一次');
});

test('口吃式重複和連續起頭併成一段', () => {
  const r = findRepeats(captions('我覺得是每個月我覺得是每個月月薪三萬'));
  assert.equal(r.length, 1);
  assert.equal(r[0].text, '我覺得是每個月');
});

test('排比、笑聲和沒有逐字時間的句子不會被建議剪掉', () => {
  assert.deepEqual(findRepeats(captions('月薪三萬還是每個月五千哪一個容易')), []);
  assert.deepEqual(findRepeats(captions('哈哈哈哈哈哈對對對對對')), []);
  assert.deepEqual(findRepeats([{ words: undefined }]), []);
});

test('句子中間的指導語只圈到指導語為止，不吃掉後面的重講', () => {
  const caps = captions('你願意嘗試嗎再一次如果有個副業');
  const r = findRetakeCues(caps);
  assert.equal(r.length, 1);
  assert.equal(r[0].text, '你願意嘗試嗎再一次'.slice(-r[0].text.length));
  assert.ok(r[0].end <= caps[0].words[8].end + 1e-9);
});

test('新增的指導語說法，以及不該誤判的一般用法', () => {
  const one = (text) => findRetakeCues([{ start: 0, end: 2, text }]).length;
  for (const cue of ['再一次', '然後你就會說', '你要說而且我是', '你可以講']) assert.equal(one(cue), 1, cue);
  for (const normal of ['再一次感謝大家', '如果你要說哪裡好', '你要說的我都懂']) assert.equal(one(normal), 0, normal);
});

test('重講和指導語重疊時併成一段並列出兩種原因', () => {
  const r = suggestCuts(captions('如果有個副業你願意嗎再一次如果有個副業你願意嗎'));
  assert.equal(r.length, 1);
  assert.deepEqual([...r[0].reasons].sort(), ['指導語', '重講']);
  assert.equal(r[0].start, 0);
});

test('講完停很久之後再提起不算重講', () => {
  const first = captions('你覺得月薪三萬哪一個容易')[0];
  const later = captions('你覺得月薪三萬哪一個容易')[0];
  const shift = first.end + 5;
  later.words = later.words.map((w) => ({ ...w, start: w.start + shift, end: w.end + shift }));
  assert.deepEqual(findRepeats([first, later]), []);
});
