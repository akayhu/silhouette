import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { animPose, STILL, IN_OUT, LOOPS } = await import(url(await compile('elementAnim.ts')));
const { nextCut } = await import(url((await compile('cuts.ts')).replace("from './timeline'", `from '${timeline}'`)));
const { familyFor, checkFontFile } = await import(url(await compile('customFonts.ts')));
const { SHAPES, newShape, shapeName, drawShape } = await import(url(await compile('shapes.ts')));

test('動畫：進場從看不見到定位，出場反過來，中間不動', () => {
  for (const { id } of IN_OUT) {
    const anim = { in: id, out: id };
    assert.ok(animPose(anim, 0, 4).alpha < 0.01, `${id} 開頭`);
    assert.deepEqual(animPose(anim, 2, 4), STILL, `${id} 中間`);
    assert.ok(animPose(anim, 4, 4).alpha < 0.01, `${id} 結尾`);
    for (const t of [0.1, 0.49, 3.6, 3.99]) for (const v of Object.values(animPose(anim, t, 4))) assert.ok(Number.isFinite(v));
  }
  assert.ok(animPose({ in: 'slideUp' }, 0.1, 4).dy > 0, '往上滑是從下面來');
  assert.ok(animPose({ in: 'slideLeft' }, 0.1, 4).dx > 0);
  assert.deepEqual(animPose(undefined, 0, 4), STILL);
});

test('動畫：循環持續作用，很短的元素進出場不重疊', () => {
  for (const { id } of LOOPS) assert.ok([0.13, 0.77, 2.31].some((t) => JSON.stringify(animPose({ loop: id }, t, 9)) !== JSON.stringify(STILL)), id);
  assert.equal(animPose({ in: 'fade', out: 'fade' }, 0.2, 0.4).alpha, 1);
});

test('跳到上一個／下一個剪接點', () => {
  const clips = [{ in: 0, out: 3, speed: 1 }, { in: 0, out: 2, speed: 1 }];
  assert.equal(nextCut(clips, 1, 1), 3);
  assert.equal(nextCut(clips, 3, 1), 5);
  assert.equal(nextCut(clips, 3, -1), 0);
  assert.equal(nextCut(clips, 5, 1), 5);
  assert.equal(nextCut([], 2, -1), 2);
});

test('自訂字型：檔名轉代號、擋掉不支援或太大的檔案', () => {
  assert.deepEqual(familyFor('My"Brand\'.TTF'), { family: '自訂 MyBrand', label: 'MyBrand' });
  assert.equal(familyFor('.otf').label, '自訂字型');
  assert.equal(checkFontFile({ name: 'a.woff2', size: 10 }), null);
  assert.match(checkFontFile({ name: 'a.exe', size: 10 }), /只支援/);
  assert.match(checkFontFile({ name: 'a.ttf', size: 21 * 1024 * 1024 }), /太大/);
});

test('圖形：每種都畫得出來', () => {
  for (const { kind, name } of SHAPES) {
    const calls = [];
    const ctx = new Proxy({}, { get: (_, k) => (...args) => calls.push([k, args]), set: () => true });
    drawShape(ctx, newShape(kind), 300);
    assert.ok(calls.some(([k]) => k === 'stroke' || k === 'fill'), kind);
    assert.ok(calls.every(([, args]) => args.every((a) => typeof a !== 'number' || Number.isFinite(a))), kind);
    assert.equal(shapeName(kind), name);
  }
});
