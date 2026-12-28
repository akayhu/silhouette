import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustRgb, hueShiftDeg, hueSat, nearestBand, normalizeHsl } from '../src/lib/colorBands.ts';
import { addCustom, applyBandPreset, applyBandSuggestion, BAND_PRESETS, bandStats, customLabel, exportMyBands, getBand, hueStrip, importMyBands, isolateBand, makeMyBands, newCustomId, parseMyBands, removeCustom, setBand, suggestBands } from '../src/lib/bandKit.ts';
import { scaleAdjust, scaleHslSet } from '../src/lib/adjustKit.ts';
import { keepColor } from '../src/lib/filterExtra.ts';

const sat = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(mx + mn - 1)); };
const px = (r, g, b, n = 50) => Array.from({ length: n }).flatMap(() => [r, g, b, 255]);

test('範圍倍數：窄的只影響很接近的顏色，寬的連較遠的也會動', () => {
  const near = [0.2, 0.7, 0.3]; // 偏青綠
  const narrow = normalizeHsl({ green: { h: 0, s: 80, l: 0, range: 0.4 } });
  const wide = normalizeHsl({ green: { h: 0, s: 80, l: 0, range: 2 } });
  const normal = normalizeHsl({ green: { h: 0, s: 80, l: 0 } });
  const yellowish = [0.6, 0.65, 0.2]; // 離綠 120 比較遠
  assert.ok(Math.abs(sat(...adjustRgb(yellowish, narrow)) - sat(...yellowish)) < 0.01);
  assert.ok(sat(...adjustRgb(yellowish, wide)) > sat(...adjustRgb(yellowish, normal)) + 0.02);
  assert.equal(normal.green.range, undefined);
  assert.equal(narrow.green.range, 0.4);
  assert.equal(normalizeHsl({ green: { h: 0, s: 10, l: 0, range: 99 } }).green.range, 2.5);
  void near;
});

test('低飽和敏感度：灰灰的綠預設不動、拉高就會動', () => {
  const dull = [0.45, 0.52, 0.46];
  const base = { green: { h: 0, s: 100, l: 0 } };
  const off = normalizeHsl(base);
  const on = normalizeHsl({ ...base, sens: 100 });
  const d0 = sat(...adjustRgb(dull, off)) - sat(...dull);
  const d1 = sat(...adjustRgb(dull, on)) - sat(...dull);
  assert.ok(d1 > d0 + 0.02, `${d0} vs ${d1}`);
  assert.equal(normalizeHsl({ ...base, sens: 0 }).sens, undefined);
  assert.equal(normalizeHsl({ sens: 50 }), undefined);
});

test('自訂色帶：整理、上限、運算、增刪', () => {
  let h = addCustom(undefined, 200.4, 'c-1');
  assert.deepEqual(h.custom[0], { id: 'c-1', hue: 200, h: 0, s: 0, l: 0, range: 0.6 });
  h = setBand(h, 'c-1', { s: 100 });
  assert.equal(getBand(h, 'c-1').s, 100);
  const rgb = [0.2, 0.55, 0.8]; // 色相約 203
  assert.ok(sat(...adjustRgb(rgb, h)) > sat(...rgb) + 0.05);
  const far = [0.8, 0.3, 0.3];
  assert.ok(Math.abs(sat(...adjustRgb(far, h)) - sat(...far)) < 0.01);
  for (let i = 2; i < 10; i++) h = addCustom(h, i * 30, `c-${i}`);
  assert.equal(h.custom.length, 6);
  assert.equal(newCustomId(normalizeHsl({ custom: [{ id: 'c-1', hue: 0, h: 0, s: 0, l: 0 }] })), 'c-2');
  assert.equal(removeCustom(h, 'c-1').custom.length, 5);
  assert.equal(removeCustom(addCustom(undefined, 10, 'c-1'), 'c-1'), undefined);
  assert.equal(customLabel('c-3'), '自訂 3');
  assert.equal(normalizeHsl({ custom: [{ id: 5, hue: 3 }, null, { id: 'c-1', hue: 'x' }] }), undefined);
  assert.equal(normalizeHsl({ custom: [{ id: 'c-1', hue: -30, h: 500, s: 0, l: 0 }] }).custom[0].hue, 330);
});

test('標準色帶 setBand 與工具', () => {
  const h = setBand(undefined, 'green', { s: 40 });
  assert.equal(h.green.s, 40);
  assert.equal(setBand(h, 'green', { s: 0 }), undefined);
  assert.equal(nearestBand(125), 'green'); assert.equal(nearestBand(355), 'red');
  assert.equal(hueShiftDeg(100), 40);
  const s = hueSat(255, 0, 0); assert.equal(Math.round(s.hue), 0); assert.equal(s.sat, 1);
  const strip = hueStrip(120, 50);
  assert.equal(strip.hues.length, 9); assert.equal(strip.at, 0.75); assert.equal(Math.round(strip.result), 140);
  assert.equal(Math.round(hueStrip(10, -100).result), 330);
});

test('只看這個色：其他色帶飽和度 -100，自訂色帶也算', () => {
  const h = addCustom(setBand(undefined, 'green', { s: 40 }), 200, 'c-1');
  const iso = isolateBand(h, 'green');
  assert.equal(iso.green.s, 0); assert.equal(iso.red.s, -100); assert.equal(iso.custom[0].s, -100);
  const iso2 = isolateBand(h, 'c-1');
  assert.equal(iso2.custom[0].s, 0); assert.equal(iso2.green.s, -100);
  assert.equal(iso.green.range, undefined);
});

test('畫面色彩分布：各色帶佔比、平均飽和度、灰色不算', () => {
  const data = [...px(30, 200, 60, 60), ...px(220, 40, 40, 20), ...px(128, 128, 128, 40)];
  const st = bandStats(data, 1);
  assert.equal(Math.round(st.chromaFrac * 100), 67);
  assert.equal(Math.round(st.bands.green.share * 100), 75);
  assert.equal(Math.round(st.bands.red.share * 100), 25);
  assert.ok(st.bands.green.sat > 0.7);
  assert.equal(st.bands.blue.share, 0);
  assert.equal(bandStats([], 1).chromaFrac, 0);
});

test('建議：過飽和與膚色偏色，套用是疊加在目前選色上', () => {
  const vivid = bandStats(px(0, 255, 0, 100), 1);
  const s1 = suggestBands(vivid);
  assert.equal(s1.patch.green.s, -20); assert.ok(s1.reasons[0].includes('綠'));
  const red = bandStats(px(200, 90, 70, 100), 1); // 色相約 9°，偏紅膚色
  const s2 = suggestBands(red);
  assert.equal(s2.patch.orange.h, 10); assert.equal(s2.patch.red.h, 10);
  const yellowSkin = bandStats(px(200, 160, 80, 100), 1); // 色相約 40°
  assert.equal(suggestBands(yellowSkin).patch.orange.h, -10);
  assert.deepEqual(suggestBands(bandStats(px(200, 140, 110, 100), 1)).patch, {});
  const cur = normalizeHsl({ green: { h: 0, s: 30, l: 0 } });
  assert.equal(applyBandSuggestion(cur, s1).green.s, 10);
  assert.equal(applyBandSuggestion(undefined, s1).green.s, -20);
});

test('預設全都有效，套預設保留自訂色帶', () => {
  assert.ok(BAND_PRESETS.length >= 8);
  for (const p of BAND_PRESETS) assert.ok(normalizeHsl(p.hsl), p.id);
  const cur = addCustom(setBand(undefined, 'blue', { s: 10 }), 100, 'c-1');
  const a = applyBandPreset(cur, BAND_PRESETS.find((p) => p.id === 'autumn').hsl);
  assert.equal(a.custom.length, 1); assert.equal(a.green.h, -35); assert.equal(a.blue.s, 10);
});

test('我的選色：存、讀、匯出匯入', () => {
  assert.equal(makeMyBands(' ', { red: { h: 0, s: 5, l: 0 } }, 'a'), null);
  assert.equal(makeMyBands('x', undefined, 'a'), null);
  const m = makeMyBands('我的', { red: { h: 0, s: 5, l: 0 } }, 'a');
  assert.equal(parseMyBands(JSON.stringify([m, null, { id: 3 }])).length, 1);
  assert.deepEqual(parseMyBands('壞'), []);
  const r = importMyBands(exportMyBands([m]), [m], () => 'n');
  assert.equal(r.added, 1); assert.ok(r.list.some((x) => x.name === '我的（匯入）'));
  const many = Array.from({ length: 20 }, (_, i) => ({ ...m, id: 'k' + i, name: 'k' + i }));
  assert.equal(importMyBands(exportMyBands([m]), many, () => 'q').added, 0);
});

test('選色強度：縮放色帶與自訂色帶，範圍與敏感度不變', () => {
  const hsl = { green: { h: 40, s: 60, l: -20, range: 1.5 }, custom: [{ id: 'c-1', hue: 200, h: 10, s: 50, l: 0, range: 0.6 }], sens: 40 };
  const s = scaleHslSet(hsl, 0.5);
  assert.deepEqual(s.green, { h: 20, s: 30, l: -10, range: 1.5 });
  assert.equal(s.custom[0].s, 25); assert.equal(s.custom[0].hue, 200); assert.equal(s.sens, 40);
  const f = scaleAdjust({ hsl, hslScale: 0 });
  assert.equal(f.hslScale, undefined); assert.equal(f.hsl.green.s, 0);
  assert.equal(scaleAdjust({ hsl, hslScale: 200 }).hsl.green.s, 100);
  const both = scaleAdjust({ hsl, adjustScale: 50, scaleLook: true });
  assert.equal(both.hsl.green.s, 30); assert.equal(both.hsl.sens, 40); assert.equal(both.hsl.custom.length, 1);
  assert.equal(scaleAdjust({ hslScale: 50 }).hsl, undefined);
});

test('留色不弄壞自訂色帶與敏感度', () => {
  const hsl = normalizeHsl({ custom: [{ id: 'c-1', hue: 20, h: 0, s: 10, l: 0 }], sens: 30, red: { h: 0, s: 10, l: 0 } });
  const kept = keepColor('green', ['red', 'green', 'blue'], hsl);
  assert.equal(kept.custom.length, 1); assert.equal(kept.sens, 30); assert.equal(kept.red.s, -100);
});
