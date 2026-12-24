import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const formatUrl = url(await compile('format.ts'));
const captionsUrl = url((await compile('captions.ts')).replace("from './format'", `from '${formatUrl}'`));
const timelineUrl = url((await compile('timeline.ts')).replace("from './format'", `from '${formatUrl}'`).replace("from './captions'", `from '${captionsUrl}'`));
const dictUrl = url(await compile('captionDict.ts'));
const lib = await import(url((await compile('aiTools.ts')).replace("from './captions.ts'", `from '${captionsUrl}'`).replace("from './captionDict.ts'", `from '${dictUrl}'`)));
const { mergeCaptions } = await import(captionsUrl);
const { nameKeywords, planBroll } = await import(
  url((await compile('autoBroll.ts')).replace("from './format'", `from '${formatUrl}'`).replace("from './timeline'", `from '${timelineUrl}'`))
);
const { alignScript } = await import(
  url((await compile('scriptAlign.ts')).replace("from './captions'", `from '${captionsUrl}'`).replace("from './timeline'", `from '${timelineUrl}'`))
);

const style = { font: 'Arial', size: 80, color: '#fff', stroke: '#000', background: null, bold: true, y: 0.8, animation: 'none' };
const cap = (id, start, end, text, extra = {}) => ({ id, start, end, text, style, ...extra });
const clip = (extra = {}) => ({ id: 'c1', mediaId: 'talk', in: 0, out: 30, speed: 1, volume: 1, ...extra });

test('主軌指紋：剪過、改速度、加轉場會變；調音量不會；字幕只在需要時比', () => {
  const d = { clips: [clip()], captions: [cap('a', 0, 1, '嗯')] };
  const key = lib.timingKey(d);
  assert.equal(lib.timingKey({ ...d, clips: [clip({ volume: 0.2 })] }), key);
  for (const change of [{ out: 20 }, { speed: 2 }, { transition: { type: 'fade', duration: 0.4 } }, { mediaId: 'x' }]) assert.notEqual(lib.timingKey({ ...d, clips: [clip(change)] }), key);
  const moved = { ...d, captions: [cap('a', 2, 3, '嗯')] };
  assert.equal(lib.timingKey(moved), key);
  assert.notEqual(lib.timingKey(moved, { captions: true }), lib.timingKey(d, { captions: true }));
});

test('重新辨識會蓋掉幾句：花字不算，指定範圍只算範圍內', () => {
  const captions = [cap('a', 0, 1, '一'), cap('b', 5, 6, '二'), cap('f', 5, 6, '花', { role: 'flower' })];
  assert.equal(lib.replacedCount(captions), 2);
  assert.equal(lib.replacedCount(captions, [[4, 8]]), 1);
});

test('辨識結果套用專案字典', () => {
  const captions = [cap('a', 0, 1, '敷衍經營'), cap('b', 1, 2, '沒事')];
  const out = lib.correctCaptions(captions, [{ from: '敷衍', to: '副業' }]);
  assert.equal(out.changed, 1);
  assert.equal(out.captions[0].text, '副業經營');
  assert.equal(lib.correctCaptions(captions, undefined).captions, captions);
});

test('過期翻譯：原文改了才算；舊資料沒記原文不算', () => {
  const fresh = cap('a', 0, 1, '你好', { translation: 'Hi', translationOf: '你好' });
  assert.equal(lib.isStaleTranslation(fresh), false);
  assert.equal(lib.isStaleTranslation({ ...fresh, text: '再見' }), true);
  assert.equal(lib.isStaleTranslation(cap('b', 0, 1, '改過', { translation: 'Hi' })), false);
  assert.equal(lib.needsTranslation({ ...fresh, text: '再見' }), true);
  assert.equal(lib.needsTranslation(fresh), false);
  assert.equal(lib.needsTranslation(cap('c', 0, 1, '沒翻')), true);
});

test('合併兩句都還新的翻譯，不會被當成過期', () => {
  const captions = [cap('a', 0, 1, '一', { translation: 'one', translationOf: '一' }), cap('b', 1, 2, '二', { translation: 'two', translationOf: '二' })];
  const merged = mergeCaptions(captions, new Set(['a', 'b'])).captions[0];
  assert.equal(lib.isStaleTranslation(merged), false);
  const stale = mergeCaptions([captions[0], { ...captions[1], text: '改' }], new Set(['a', 'b'])).captions[0];
  assert.equal(lib.isStaleTranslation(stale), true);
});

test('智能口播設定：讀回、壞值用預設', () => {
  assert.deepEqual(lib.parseCutSettings(null), lib.CUT_DEFAULTS);
  assert.deepEqual(lib.parseCutSettings('{壞掉'), lib.CUT_DEFAULTS);
  assert.deepEqual(lib.parseCutSettings(JSON.stringify({ threshold: -45, minSilence: 99, fillers: false })), { ...lib.CUT_DEFAULTS, threshold: -45, fillers: false });
});

test('只勾某一類；建議門檻依長度加權', () => {
  const items = [{ id: '1', kind: 'silence' }, { id: '2', kind: 'filler' }];
  assert.deepEqual([...lib.onlyKind(items, 'filler')], ['2']);
  assert.equal(lib.suggestThreshold([{ db: -45.4, seconds: 60 }, { db: -22, seconds: 3 }]), -45);
  assert.equal(lib.suggestThreshold([]), null);
});

test('講稿對時回報對得不好的句子', () => {
  const recognized = [cap('r', 0, 2, '大家好歡迎收看'), cap('s', 3, 5, '完全不同的聲音')];
  const out = alignScript('大家好歡迎收看。\n今天介紹咖啡豆。', recognized, style);
  assert.equal(out.captions.length, 2);
  assert.deepEqual(out.weak.map((w) => w.id), [out.captions[1].id]);
});

const media = (id, name) => ({ id, name, kind: 'video', url: id, duration: 10 });
const project = (captions, extra = []) => ({
  aspect: '9:16',
  media: [media('talk', '口播.mp4'), ...extra],
  clips: [clip({ out: 60 })],
  audio: [], captions, stickers: [], overlays: [], markers: [], duration: 60,
});

test('檔名關鍵詞：中文兩字一組、英文單字，相機命名不算', () => {
  assert.deepEqual(nameKeywords('IMG_7400.MOV'), []);
  assert.deepEqual(nameKeywords('咖啡豆.mp4'), ['咖啡', '啡豆']);
  assert.deepEqual(nameKeywords('sunset-beach 2.jpg'), ['sunset', 'beach']);
});

test('字幕提到素材名字時，空鏡放在那一句', () => {
  const d = project([cap('a', 0, 20, '先聊聊別的事情'), cap('b', 20, 26, '這包咖啡很香'), cap('c', 26, 55, '後面繼續講')], [media('x', '街景.mp4'), media('y', '咖啡豆.mp4')]);
  const { data } = planBroll(d);
  const at = data.overlays.find((o) => o.start === 20);
  assert.equal(at?.mediaId, 'y');
  const sorted = data.overlays.map((o) => [o.start, o.out]);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i][0] >= sorted[i - 1][0] + sorted[i - 1][1] + 4 - 1e-9);
});

test('空鏡疏密與秒數', () => {
  const d = project([cap('a', 0, 60, '一直講')], [media('x', 'x.mp4')]);
  const few = planBroll(d, { density: 'few' }).placed;
  const many = planBroll(d, { density: 'many' }).placed;
  assert.ok(few < planBroll(d).placed && planBroll(d).placed < many);
  assert.ok(planBroll(d, { len: 5 }).data.overlays.every((o) => o.out === 5));
});
