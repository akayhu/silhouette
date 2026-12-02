import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captionsUrl = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timelineUrl = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captionsUrl}'`));
const mod = await import(url((await compile('splitLayout.ts')).replace("from './timeline'", `from '${timelineUrl}'`)));

const W = 1080;
const H = 1920;

test('regionTransform：區域剛好是整個畫布時，置中、縮放是 cover 基準（scale=1）', () => {
  const tf = mod.regionTransform({ x: 0, y: 0, w: W, h: H }, 1920, 1080, W, H);
  assert.equal(tf.x, 0);
  assert.equal(tf.y, 0);
  assert.ok(Math.abs(tf.scale - 1) < 1e-9);
  assert.equal(tf.fit, 'cover');
});

test('regionTransform：上半部區域，中心點在 1/4 高度、縮放比例比整版小', () => {
  const region = { x: 0, y: 0, w: W, h: H / 2 };
  const tf = mod.regionTransform(region, 1920, 1080, W, H);
  assert.ok(Math.abs(tf.y - (-0.25)) < 1e-9, `y 應該是 -0.25，實際 ${tf.y}`);
  assert.equal(tf.x, 0);
  assert.ok(tf.scale < 1, '只填半個畫面需要的縮放應該比整版小');
});

test('regionTransform：子母畫面右下角區域，中心點偏右下', () => {
  const region = { x: W * 0.58, y: H * 0.58, w: W * 0.38, h: H * 0.38 };
  const tf = mod.regionTransform(region, 1920, 1080, W, H);
  assert.ok(tf.x > 0 && tf.y > 0, '右下角區域的中心點應該在畫面中心的右下方');
});

test('splitTransforms：上下對分套用時，主軌跟疊加各自對應不重疊的半邊', () => {
  const preset = { id: 'top-bottom', name: '上下對分', main: (w, h) => ({ x: 0, y: 0, w, h: h / 2 }), overlay: (w, h) => ({ x: 0, y: h / 2, w, h: h / 2 }) };
  const { main, overlay } = mod.splitTransforms(preset, '9:16', { w: 1920, h: 1080 }, { w: 1920, h: 1080 });
  assert.ok(main.y < 0, '主軌（上半部）中心點應該在畫面中心上方');
  assert.ok(overlay.y > 0, '疊加（下半部）中心點應該在畫面中心下方');
  assert.ok(Math.abs(main.y + overlay.y) < 1e-9, '上下對分兩半應該對稱');
});

test('SPLIT_PRESETS：每個版型都有唯一的 id', () => {
  const ids = mod.SPLIT_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('regionTransform：一定帶 clipRegion，且換算成 0–1 比例正確；避免來源長寬比跟區域差很多時蓋到隔壁區域', () => {
  // 一支很寬的橫向素材（模擬手機橫錄），放進左右對分的「左半邊」窄直欄
  const region = { x: 0, y: 0, w: W / 2, h: H };
  const tf = mod.regionTransform(region, 1920, 1080, W, H);
  assert.deepEqual(tf.clipRegion, { x: 0, y: 0, w: 0.5, h: 1 });
  // 即使來源很寬、cover 縮放後畫面會超出窄欄，clipRegion 仍然精準只保留左半邊
  assert.equal(tf.clipRegion.x + tf.clipRegion.w, 0.5);
});

test('splitTransforms：子母畫面版型的 clipRegion 跟版型定義的區域一致', () => {
  const preset = mod.SPLIT_PRESETS.find((p) => p.id === 'pip-br');
  const { overlay } = mod.splitTransforms(preset, '9:16', { w: 1080, h: 1920 }, { w: 1080, h: 1920 });
  assert.ok(Math.abs(overlay.clipRegion.x - 0.58) < 1e-9);
  assert.ok(Math.abs(overlay.clipRegion.w - 0.38) < 1e-9);
});

const area = (r) => r.w * r.h;
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

test('三分、四宮格版型：格數正確、格子互不重疊、剛好鋪滿整個畫面', () => {
  for (const [id, count] of [['three-rows', 3], ['three-cols', 3], ['big-top-two', 3], ['two-big-bottom', 3], ['big-left-two', 3], ['grid-4', 4]]) {
    const preset = mod.SPLIT_PRESETS.find((p) => p.id === id);
    assert.ok(preset, id);
    assert.equal(mod.splitCount(preset), count, id);
    for (const aspect of ['9:16', '16:9', '1:1']) {
      const regions = mod.splitRegions(preset, aspect);
      assert.equal(regions.length, count);
      let total = 0;
      regions.forEach((r, i) => {
        total += area(r);
        regions.slice(i + 1).forEach((o) => assert.ok(overlap(r, o) < 1e-6, `${id} ${aspect} 有格子重疊`));
      });
      const { width, height } = { '9:16': { width: 1080, height: 1920 }, '16:9': { width: 1920, height: 1080 }, '1:1': { width: 1080, height: 1080 } }[aspect];
      assert.ok(Math.abs(total - width * height) < 1, `${id} ${aspect} 沒有鋪滿`);
    }
  }
});

test('splitAll：每一格都帶 clipRegion，對應各自的素材尺寸；缺的尺寸用畫布代替', () => {
  const grid = mod.SPLIT_PRESETS.find((p) => p.id === 'grid-4');
  const tfs = mod.splitAll(grid, '9:16', [{ w: 1920, h: 1080 }, { w: 1080, h: 1920 }, { w: 0, h: 0 }]);
  assert.equal(tfs.length, 4);
  tfs.forEach((t) => assert.ok(t.clipRegion && t.clipRegion.w === 0.5 && t.clipRegion.h === 0.5));
  // 左上、右上、左下、右下
  assert.deepEqual(tfs.map((t) => [t.clipRegion.x, t.clipRegion.y]), [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]);
  // 舊的兩格版型結果跟 splitTransforms 一致
  const two = mod.SPLIT_PRESETS.find((p) => p.id === 'top-bottom');
  const a = mod.splitAll(two, '9:16', [{ w: 1920, h: 1080 }, { w: 1920, h: 1080 }]);
  const b = mod.splitTransforms(two, '9:16', { w: 1920, h: 1080 }, { w: 1920, h: 1080 });
  assert.deepEqual(a, [b.main, b.overlay]);
});
