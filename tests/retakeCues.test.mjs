import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const detectUrl = url(await compile('retakeDetect.ts'));
const { findRetakeCues } = await import(url((await compile('retakeCues.ts')).replace("from './retakeDetect'", `from '${detectUrl}'`)));

const seg = (start, end, text) => ({ start, end, text });

// 來自一支真實的快問快答：講錯後鏡頭外的人指導，講者重講
const real = [
  seg(60.98, 63.06, '那媽媽跟學生都可以做嗎?'),
  seg(66.96, 68.62, '有限定年齡嗎?'),
  seg(69.14, 71.4, '只要你年滿18歲以上都可以'),
  seg(72.1, 76.18, '但是18歲以上好像要加家長性對你講啊'),
  seg(77.06, 78.5, '你講18歲以上好了'),
  seg(79.0, 82.04, '18歲以上都可以啊'),
  seg(82.04, 87.02, '但是如果你沒有滿16歲或18歲那你就要家長同意了'),
];

test('抓到講錯到指導結束的範圍，保留提問和指導後的重講', () => {
  const r = findRetakeCues(real);
  assert.equal(r.length, 1);
  assert.equal(r[0].start, 69.14);
  assert.equal(r[0].end, 78.5);
  assert.match(r[0].text, /你講18歲以上好了/);
  assert.doesNotMatch(r[0].text, /有限定年齡嗎|18歲以上都可以啊/);
});

test('常見指導語：重來、再講一次、從頭、講錯了', () => {
  for (const cue of ['好重來', '再講一次', '我們從頭開始', '啊我講錯了', '這句不要']) {
    assert.equal(findRetakeCues([seg(0, 2, '今天要介紹的是'), seg(2.5, 3.5, cue)]).length, 1, cue);
  }
});

test('一般內容不會被當成指導', () => {
  assert.deepEqual(findRetakeCues([seg(0, 2, '再一次感謝大家'), seg(3, 5, '你只要放上影片上去就可以了'), seg(6, 8, '那這樣子要存貨嗎')]), []);
});

test('停頓很久或太久以前的內容不會被圈進來', () => {
  const r = findRetakeCues([seg(0, 5, '前面正常的內容'), seg(20, 22, '這裡講到一半'), seg(22.5, 23.5, '重來')]);
  assert.equal(r[0].start, 20);
  const long = findRetakeCues([seg(0, 9, '很長的一段'), seg(9.2, 18, '又一段'), seg(18.2, 19, '重來')]);
  assert.equal(long[0].start, 9.2);
});
