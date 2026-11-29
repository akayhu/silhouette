import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const mod = await import(url(await compile('retakeDetect.ts')));

const seg = (start, end, text) => ({ start, end, text });

test('findRetakes：講錯重講，文字幾乎一樣，抓到前一次當作要剪掉的', () => {
  const segments = [seg(0, 2, '今天天氣真的非常好'), seg(3, 5, '今天天氣真的非常好')];
  const pairs = mod.findRetakes(segments);
  assert.deepEqual(pairs, [{ earlierIndex: 0, laterIndex: 1, similarity: 1 }]);
});

test('findRetakes：重講時文字有些微修正，相似度夠高還是抓得到', () => {
  const segments = [seg(0, 2, '這個東西真的好吃誒'), seg(3, 5, '這個東西真的好吃欸')];
  const pairs = mod.findRetakes(segments);
  assert.equal(pairs.length, 1);
  assert.ok(pairs[0].similarity > 0.85);
});

test('findRetakes：句子完全不同的正常對話不會誤判', () => {
  const segments = [seg(0, 2, '今天天氣很好'), seg(3, 5, '我們來介紹今天的產品')];
  assert.deepEqual(mod.findRetakes(segments), []);
});

test('findRetakes：間隔太久（超過時間窗）就不算同一次重錄', () => {
  const segments = [seg(0, 2, '今天天氣真的非常好'), seg(30, 32, '今天天氣真的非常好')];
  assert.deepEqual(mod.findRetakes(segments), []);
});

test('findRetakes：太短的句子（語助詞等級）不列入比對，避免誤判', () => {
  const segments = [seg(0, 1, '對對'), seg(2, 3, '對對')];
  assert.deepEqual(mod.findRetakes(segments), []);
});

test('findRetakes：一次重錄抓到就好，不會跟更後面的句子重複配對', () => {
  const segments = [seg(0, 2, '今天天氣真的非常好'), seg(3, 5, '今天天氣真的非常好'), seg(6, 8, '今天天氣真的非常好')];
  const pairs = mod.findRetakes(segments);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs.map((p) => [p.earlierIndex, p.laterIndex]), [[0, 1], [1, 2]]);
});

// 以下句子來自一支真實的快問快答影片
test('findRetakes：同一個句型問不同的事，不能當成重講剪掉', () => {
  const segments = [seg(14.7, 17.3, '那這樣子需要先花錢嗎?'), seg(18, 25, '如果你做蝦皮分潤當然不用先花錢啊'), seg(27.4, 28.4, '那這樣子要存貨嗎?')];
  assert.deepEqual(mod.findRetakes(segments), []);
  // 辨識結果沒有標點也一樣
  assert.deepEqual(mod.findRetakes([seg(0, 2, '那這樣子需要先花錢嗎'), seg(8, 9, '那這樣子要存貨嗎')]), []);
  assert.deepEqual(mod.findRetakes([seg(0, 2, '那這樣子上班族適合做嗎'), seg(4, 6, '那這樣子要拉人加入嗎')]), []);
});

test('findRetakes：真的把同一個問題或口號重講一次，還是抓得到', () => {
  assert.equal(mod.findRetakes([seg(0, 2, '那我要怎麼一起做?'), seg(4, 6, '那我要怎麼一起做?')]).length, 1);
  assert.equal(mod.findRetakes([seg(104, 108, '底下留言加一我傳完整資訊給你'), seg(111, 114, '底下留言加一我傳完整流程給你')]).length, 1);
  assert.equal(mod.findRetakes([seg(0, 2, '那這樣子我們先看第一個重點'), seg(3, 5, '然後我們先看第一個重點')]).length, 1);
});

test('findRetakes：只有起頭語一樣、內容太短時不算相似', () => {
  assert.deepEqual(mod.findRetakes([seg(0, 1, '那這樣子好'), seg(2, 3, '那這樣子對')]), []);
});
