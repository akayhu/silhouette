import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCurvePreset, copyCurve, CURVE_PRESETS, endPulls, exportMyCurves, flipChannel, flipCurve, histBars, importMyCurves, makeMyCurve, nudgePoint, parseMyCurves, pullEnd, sampleX, setPointValues, to255 } from '../src/lib/curveKit.ts';
import { curveAt, normalizeCurves } from '../src/lib/colorCurves.ts';
import { scaleAdjust, scaleCurveSet } from '../src/lib/adjustKit.ts';

const S = [{ x: 0, y: 0 }, { x: 0.25, y: 0.15 }, { x: 0.75, y: 0.85 }, { x: 1, y: 1 }];

test('預設全都是有效曲線，套預設只取代有的通道', () => {
  assert.ok(CURVE_PRESETS.length >= 10);
  for (const p of CURVE_PRESETS) assert.ok(normalizeCurves(p.curves), p.id);
  const cur = normalizeCurves({ g: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] });
  const a = applyCurvePreset(cur, CURVE_PRESETS.find((p) => p.id === 'lift').curves);
  assert.ok(a.g && a.master);
  const b = applyCurvePreset(cur, CURVE_PRESETS.find((p) => p.id === 'cross').curves);
  assert.ok(b.r && b.b && b.g);
  const inv = CURVE_PRESETS.find((p) => p.id === 'invert').curves.master;
  assert.ok(curveAt(inv, 0) > 0.99 && curveAt(inv, 1) < 0.01);
});

test('點的數值輸入與方向鍵微調', () => {
  assert.deepEqual(setPointValues(S, 1, 64, 128)[1], { x: 64 / 255, y: 128 / 255 });
  assert.equal(setPointValues(S, 0, 100, 128)[0].x, 0);
  assert.equal(setPointValues(S, 1, 255, 0)[1].x < 0.75, true);
  const n = nudgePoint(S, 1, 0.01, -0.02)[1];
  assert.ok(Math.abs(n.x - 0.26) < 1e-9 && Math.abs(n.y - 0.13) < 1e-9);
  assert.equal(to255(0.5), 128); assert.equal(to255(2), 255);
});

test('頭尾橫向拉（黑點白點）：加平的點、移動、拉回去就拿掉、點數到上限不加', () => {
  const base = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  const a = pullEnd(base, 'start', 0.2);
  assert.deepEqual(a, [{ x: 0, y: 0 }, { x: 0.2, y: 0 }, { x: 1, y: 1 }]);
  assert.equal(curveAt(a, 0.1), 0);
  assert.ok(curveAt(a, 0.6) < 0.6);
  const b = pullEnd(a, 'start', 0.3);
  assert.equal(b.length, 3); assert.equal(b[1].x, 0.3);
  assert.equal(pullEnd(b, 'start', 0.01).length, 2);
  const c = pullEnd(base, 'end', 0.15);
  assert.deepEqual(c[1], { x: 0.85, y: 1 }); assert.equal(c.length, 3);
  assert.ok(curveAt(c, 0.95) === 1);
  assert.equal(pullEnd(pullEnd(c, 'start', 0.2), 'start', 0.01).length, 3);
  { const e = endPulls(pullEnd(c, 'start', 0.2)); assert.ok(Math.abs(e.start - 0.2) < 1e-9 && Math.abs(e.end - 0.15) < 1e-9); }
  assert.deepEqual(endPulls(S), { start: 0, end: 0 });
  const full = Array.from({ length: 10 }, (_, i) => ({ x: i / 9, y: (i / 9) ** 2 }));
  assert.equal(pullEnd(full, 'start', 0.05).length, 10);
});

test('通道複製與翻轉', () => {
  const cs = { master: S };
  const c = copyCurve(cs, 'master', ['r', 'g', 'b']);
  assert.ok(c.r && c.g && c.b && c.master);
  assert.ok(Math.abs(c.r[1].y - 0.15) < 1e-9);
  assert.notEqual(c.r, c.g);
  assert.equal(copyCurve(undefined, 'master', ['r']), undefined);
  const fy = flipCurve(S, 'y'); assert.equal(fy[0].y, 1); assert.equal(fy[3].y, 0);
  const fx = flipCurve(S, 'x'); assert.deepEqual(fx[0], { x: 0, y: 1 }); assert.ok(fx.every((p, i) => i === 0 || p.x > fx[i - 1].x));
  assert.ok(flipChannel(cs, 'master', 'y').master);
  assert.ok(Math.abs(flipChannel(flipChannel(cs, 'master', 'y'), 'master', 'y').master[1].y - 0.15) < 1e-9);
});

test('吸色位置：亮度與單色通道', () => {
  assert.ok(Math.abs(sampleX([255, 255, 255], 'master') - 1) < 1e-9);
  assert.equal(sampleX([0, 0, 0], 'master'), 0);
  assert.equal(sampleX([255, 0, 0], 'r'), 1);
  assert.equal(sampleX([255, 0, 0], 'g'), 0);
  assert.ok(Math.abs(sampleX([255, 0, 0], 'master') - 0.2126) < 1e-9);
});

test('我的曲線：存、讀、匯出匯入、壞資料', () => {
  assert.equal(makeMyCurve('  ', { master: S }, 'x'), null);
  assert.equal(makeMyCurve('名', undefined, 'x'), null);
  const m = makeMyCurve('我的 S', { master: S }, 'a');
  assert.equal(m.name, '我的 S');
  const list = parseMyCurves(JSON.stringify([m, { id: 1 }, null, { id: 'b', name: 'z', curves: {} }]));
  assert.equal(list.length, 1);
  assert.deepEqual(parseMyCurves('壞'), []);
  const r = importMyCurves(exportMyCurves([m]), [m], () => 'n1');
  assert.equal(r.added, 1); assert.ok(r.list.some((x) => x.name === '我的 S（匯入）'));
  const many = Array.from({ length: 20 }, (_, i) => ({ ...m, id: 'k' + i, name: 'k' + i }));
  assert.equal(importMyCurves(exportMyCurves([m]), many, () => 'q').added, 0);
});

test('曲線強度：往對角線縮放、0 等於沒曲線、200 加倍、不重複縮放', () => {
  const f = { curves: { master: S }, curveScale: 50 };
  const s = scaleAdjust(f);
  assert.ok(Math.abs(s.curves.master[1].y - 0.2) < 1e-9);
  assert.equal(s.curveScale, undefined);
  assert.ok(Math.abs(scaleAdjust({ curves: { master: S }, curveScale: 200 }).curves.master[1].y - 0.05) < 1e-9);
  assert.equal(scaleAdjust({ curves: { master: S }, curveScale: 200 }).curves.master[2].y, 0.95);
  assert.equal(normalizeCurves(scaleCurveSet({ master: S }, 0)), undefined);
  assert.equal(scaleAdjust({ curveScale: 50 }).curves, undefined);
  const both = scaleAdjust({ curves: { master: S }, curveScale: 50, adjustScale: 50, scaleLook: true });
  assert.ok(Math.abs(both.curves.master[1].y - 0.225) < 1e-9);
});

test('直方圖壓縮', () => {
  const bins = new Array(256).fill(0); bins[128] = 10; bins[0] = 1000;
  const bars = histBars(bins, 64);
  assert.equal(bars.length, 64); assert.equal(bars[32], 1);
  assert.ok(bars.slice(1, 63).every((v) => v <= 1));
});
