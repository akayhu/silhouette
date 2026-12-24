import test from 'node:test';
import assert from 'node:assert/strict';
import { beatItems, bpmOf, DEFAULT_BEAT_PLAN, DEFAULT_METER_OPTS, DEFAULT_VIZ_OPTS, extendMeters, groupOf, liveList, liveWarnings, meterItem, recolorLive, removeLive, selectBeats, vizItem } from '../src/lib/liveKit.ts';
import { countdownPhase, drawMeter, isCountdownKind, METER_KINDS, normalizeMeter, DEFAULT_METERS } from '../src/lib/meter.ts';
import { drawVisualizer, normalizeViz, VIZ_STYLES } from '../src/lib/visualizer.ts';

const fakeCtx = () => { const calls = []; return new Proxy({ globalAlpha: 1 }, { get: (t, k) => (k === 'calls' ? calls : k in t ? t[k] : (...a) => { calls.push([k, ...a]); return { addColorStop() {} }; }), set: (t, k, v) => ((t[k] = v), true) }); };
const beats = Array.from({ length: 16 }, (_, i) => i * 0.5);
let n = 0; const id = () => 'i' + n++;

test('節拍：每 N 拍、強拍、每小節第一拍，BPM 估算', () => {
  assert.equal(bpmOf(beats), 120);
  assert.equal(bpmOf([1]), null);
  assert.deepEqual(selectBeats(beats, 'every', 4, 8), [0, 2, 4, 6]);
  assert.deepEqual(selectBeats(beats, 'bar', 4, 8), [0, 2, 4, 6]);
  assert.deepEqual(selectBeats(beats, 'strong', 4, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(selectBeats(beats, 'strong', 4, 3), [0, 1, 2]);
  assert.deepEqual(selectBeats(beats, 'every', 0, 2), [0, 0.5, 1, 1.5]);
});

test('節拍特效：輪播、強度、長度、不超過下一拍，排除要指定位置的', () => {
  const items = beatItems(beats, { ...DEFAULT_BEAT_PLAN, every: 2, kinds: ['flash', 'pulse', 'spotlight'], strength: 80, length: 5 }, 8, id);
  assert.deepEqual(items.slice(0, 4).map((i) => i.effect.kind), ['flash', 'pulse', 'flash', 'pulse']);
  assert.equal(items[0].effect.strength, 80);
  assert.equal(items[0].end, 1);
  assert.ok(items.every((i) => i.effect.auto === 'beat'));
  assert.deepEqual(beatItems(beats, { ...DEFAULT_BEAT_PLAN, kinds: ['spotlight'] }, 8, id), []);
});

test('音樂波形：樣式、配色漸層、位置、時長', () => {
  assert.equal(VIZ_STYLES.length, 7);
  const a = vizItem(DEFAULT_VIZ_OPTS, 2, 20, 'a');
  assert.deepEqual([a.stickerId, a.start, a.end, a.y, a.scale, a.viz.color], ['viz:bars', 2, 20, 0.82, 0.7, '#ff5a3c']);
  const b = vizItem({ ...DEFAULT_VIZ_OPTS, style: 'ring', palette: 'sunset', length: 5, pos: 'middle', size: 'L', count: 99 }, 1, 20, 'b');
  assert.deepEqual([b.stickerId, b.end, b.y, b.scale, b.viz.color2, b.viz.count], ['viz:ring', 6, 0.5, 1, '#ff3b6b', 48]);
  assert.equal(vizItem(DEFAULT_VIZ_OPTS, 5, 5, 'c').end, 6);
  assert.equal(normalizeViz({ style: 'hill', color: '#00ff00', color2: 'bad', count: 20 }).color2, undefined);
  assert.equal(normalizeViz({ style: 'ring', color2: '#112233' }).color2, '#112233');
});

test('新波形樣式都畫得出來、數字有限', () => {
  for (const { id: style } of VIZ_STYLES) {
    for (const color2 of [undefined, '#ffffff']) {
      const ctx = fakeCtx();
      drawVisualizer(ctx, { style, color: '#ff0000', color2, count: 8 }, [0, 0.2, 0.5, 1, 0.3, 0.1, 0.9, 0.4], 100);
      assert.ok(ctx.calls.some(([k]) => k === 'fill' || k === 'stroke'), style);
      assert.ok(ctx.calls.every((c) => c.slice(1).every((a) => typeof a !== 'number' || Number.isFinite(a))), style);
    }
  }
});

test('進度條與倒數：7 種都畫得出來、倒數大字彈跳、normalize', () => {
  assert.equal(METER_KINDS.length, 7);
  for (const { id: kind } of METER_KINDS) {
    for (const p of [0, 0.4, 1]) {
      const ctx = fakeCtx();
      drawMeter(ctx, DEFAULT_METERS[kind], p, 3, 100, 0.1);
      assert.ok(ctx.calls.some(([k]) => ['fill', 'stroke', 'fillText', 'fillRect'].includes(k)), `${kind} ${p}`);
      assert.ok(ctx.calls.every((c) => c.slice(1).every((a) => typeof a !== 'number' || Number.isFinite(a))), kind);
    }
  }
  assert.equal(normalizeMeter({ kind: 'hourglass' }).color, '#ffd23c');
  assert.equal(normalizeMeter({ kind: 'bad' }), undefined);
  assert.equal(isCountdownKind('bignum'), true);
  assert.equal(isCountdownKind('thin'), false);
  assert.ok(Math.abs(countdownPhase(0, 3)) < 1e-9);
  assert.ok(Math.abs(countdownPhase(0.25, 3) - 0.25) < 1e-9);
  assert.ok(countdownPhase(2.99, 3) > 0.98);
  const first = fakeCtx(); drawMeter(first, DEFAULT_METERS.bignum, 0, 3, 100, 0);
  const late = fakeCtx(); drawMeter(late, DEFAULT_METERS.bignum, 0, 3, 100, 0.9);
  assert.notDeepEqual(first.calls.find(([k]) => k === 'scale'), late.calls.find(([k]) => k === 'scale'));
});

test('進度條與倒數加入：長度、位置、配色', () => {
  const p = meterItem(DEFAULT_METER_OPTS, 3, 30, 'p');
  assert.deepEqual([p.stickerId, p.start, p.end, p.y], ['meter:progress', 3, 30, 0.05]);
  const s = meterItem({ ...DEFAULT_METER_OPTS, kind: 'segments', palette: 'mint', pos: 'bottom' }, 0, 30, 's');
  assert.deepEqual([s.meter.color, s.y, s.end], ['#00c58e', 0.95, 30]);
  const c = meterItem({ ...DEFAULT_METER_OPTS, kind: 'bignum', seconds: 3, pos: 'middle' }, 4, 30, 'c');
  assert.deepEqual([c.end, c.y, c.scale], [7, 0.5, 1.2]);
  assert.equal(meterItem({ ...DEFAULT_METER_OPTS, kind: 'thin' }, 29.5, 30, 't').end, 31.5);
});

test('清單、提醒、批次換色、補長、刪除', () => {
  const v = (i, s, e, extra = {}) => ({ id: i, stickerId: 'viz:bars', viz: { style: 'bars', color: '#ff5a3c', count: 24 }, start: s, end: e, x: 0.5, y: 0.8, scale: 0.7, rotation: 0, opacity: 1, animation: 'none', ...extra });
  const m = (i, kind, s, e) => ({ id: i, stickerId: `meter:${kind}`, meter: { ...DEFAULT_METERS[kind] }, start: s, end: e, x: 0.5, y: 0.05, scale: 1, rotation: 0, opacity: 1, animation: 'none' });
  const list = [v('a', 5, 20), m('b', 'progress', 0, 10), m('c', 'bignum', 2, 2.5), { id: 'z', stickerId: 'fx:flash', effect: { kind: 'flash', strength: 50, auto: 'beat' }, start: 0, end: 0.3 }];
  assert.deepEqual(liveList(list).map((s) => s.id), ['b', 'c', 'a']);
  assert.deepEqual(list.map(groupOf), ['viz', 'meter', 'meter', 'beat']);
  const w = liveWarnings(list, 0, 30);
  assert.equal(w.length, 3);
  assert.match(w.join('|'), /波形會是平的/);
  assert.match(w.join('|'), /1 個進度條沒有走到影片結尾/);
  assert.match(w.join('|'), /不到 1 秒/);
  assert.deepEqual(liveWarnings([v('a', 0, 5)], 1, 30), []);
  assert.match(liveWarnings([v('a', 0, 5), v('b', 1, 5), v('c', 2, 5)], 1, 30)[0], /3 個以上音樂波形/);
  const rc = recolorLive(list, new Set(['a', 'b', 'z']), 'sunset');
  assert.equal(rc.changed, 2);
  assert.deepEqual([rc.stickers[0].viz.color2, rc.stickers[1].meter.color], ['#ff3b6b', '#ff9f1c']);
  const back = recolorLive(rc.stickers, new Set(['a']), 'white');
  assert.equal(back.stickers[0].viz.color2, undefined);
  assert.equal(recolorLive(rc.stickers, new Set(['a']), 'sunset').stickers, rc.stickers);
  const ex = extendMeters(list, new Set(['b', 'c']), 30);
  assert.deepEqual([ex.changed, ex.stickers[1].end, ex.stickers[2].end], [1, 30, 2.5]);
  const rm = removeLive(list, new Set(['a', 'z']));
  assert.deepEqual([rm.removed, rm.stickers.map((s) => s.id)], [1, ['b', 'c', 'z']]);
  assert.equal(removeLive(list, new Set(['z'])).stickers, list);
});
