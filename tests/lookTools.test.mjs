import test from 'node:test';
import assert from 'node:assert/strict';
import { filterList, makeLook, parseLooks, whiteBalance, colorIssues, skinWeight, identityPixels, cubeText } from '../src/lib/lookTools.ts';
import { parseCube } from '../src/lib/lutCore.ts';
import { curveAt } from '../src/lib/colorCurves.ts';

const presets = [{ id: 'none', name: '原圖' }, { id: 'food', name: '美食' }, { id: 'noir', name: '黑色電影' }];

test('濾鏡分類與搜尋', () => {
  assert.deepEqual(filterList(presets, '', 'food').map((p) => p.id), ['none', 'food']);
  assert.deepEqual(filterList(presets, '電影', 'food').map((p) => p.id), ['noir']);
  assert.equal(filterList(presets, '', 'all').length, 3);
});

test('我的濾鏡：不帶強度曲線，壞資料丟掉', () => {
  const f = { preset: 'food', intensity: 1, brightness: 5, contrast: 0, saturation: 0, temperature: 0, vignette: 0, grain: 0, intensityEnv: [{ t: 0, v: 1 }] };
  const look = makeLook('a', '  ', f);
  assert.equal(look.name, '我的濾鏡');
  assert.equal(look.filter.intensityEnv, undefined);
  assert.equal(parseLooks(JSON.stringify([look, { id: 'x', name: 'y', filter: { preset: 'food' } }])).length, 1);
  assert.deepEqual(parseLooks('{'), []);
});

test('白平衡：點到的顏色變成灰色，過暗或爆掉不處理', () => {
  const curves = whiteBalance([200, 170, 140], { master: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  const out = [['r', 200], ['g', 170], ['b', 140]].map(([c, v]) => curveAt(curves[c], v / 255));
  assert.ok(Math.max(...out) - Math.min(...out) < 0.01, JSON.stringify(out));
  assert.ok(curves.master);
  assert.equal(whiteBalance([255, 255, 255]), null);
  assert.equal(whiteBalance([10, 10, 10]), null);
});

test('曝光與偏色檢查', () => {
  const at = (v) => { const h = new Array(256).fill(0); h[v] = 100; return h; };
  assert.deepEqual(colorIssues({ l: at(30), r: at(30), g: at(30), b: at(30) }), ['dark']);
  assert.deepEqual(colorIssues({ l: at(220), r: at(220), g: at(220), b: at(220) }), ['bright']);
  assert.deepEqual(colorIssues({ l: at(120), r: at(180), g: at(115), b: at(90) }), ['cast']);
  assert.deepEqual(colorIssues({ l: at(120), r: at(125), g: at(120), b: at(115) }), []);
});

test('膚色判斷', () => {
  for (const [r, g, b] of [[224, 172, 141], [198, 134, 101], [141, 85, 60]]) assert.ok(skinWeight(r, g, b) > 0.6, `${r},${g},${b}`);
  for (const [r, g, b] of [[40, 120, 220], [50, 160, 70], [255, 255, 255], [128, 128, 128], [230, 20, 20]]) assert.ok(skinWeight(r, g, b) < 0.3, `${r},${g},${b}`);
});

test('匯出 .cube：原樣的圖轉出來就是不改色的對照表', () => {
  const text = cubeText(identityPixels(5), 5, '測試"');
  const { name, lut } = parseCube(text);
  assert.equal(name, '測試');
  assert.equal(lut.size, 5);
  assert.deepEqual([...lut.data], [...identityPixels(5)]);
});
