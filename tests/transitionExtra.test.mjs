import test from 'node:test';
import assert from 'node:assert/strict';
import { beatAll, conflicts, emptyOnly, junctionRows, makePreset, parsePresets, presetTransition, sceneThreshold, soundAll, trimmedCount } from '../src/lib/transitionExtra.ts';

const P = (i, t, overlap = 0.5, start = i * 5) => ({ id: 'c' + i, index: i, start, overlap: i === 0 ? 0 : overlap, ...(t ? { transition: t } : {}) });
const fade = (d = 0.5) => ({ type: 'fade', duration: d });

test('總覽：被縮短與重複同款', () => {
  const placed = [P(0), P(1, fade(1), 0.3), P(2, fade(0.5)), P(3, { type: 'wipe', duration: 0.5 }), P(4)];
  const rows = junctionRows(placed);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.trimmed), [true, false, false, false]);
  assert.deepEqual(rows.map((r) => r.repeat), [false, true, false, false]);
  assert.equal(rows[3].type, undefined);
  assert.equal(trimmedCount(placed), 1);
  assert.equal(rows[0].got, 0.3);
});

test('套用前的衝突數與只填空白', () => {
  const placed = [P(0), P(1, fade()), P(2), P(3, { type: 'wipe', duration: 0.5 })];
  const ids = ['c1', 'c2', 'c3'];
  assert.equal(conflicts(placed, ids, fade()), 1);
  assert.equal(conflicts(placed, ids, undefined), 2);
  assert.equal(conflicts(placed, ['c2'], fade()), 0);
  assert.equal(conflicts(placed, ids, { type: 'fade', duration: 0.8 }), 2);
  assert.deepEqual(emptyOnly(placed, ids), ['c2']);
});

test('換場景靈敏度', () => {
  assert.equal(sceneThreshold(50), 20);
  assert.equal(sceneThreshold(100), 10);
  assert.equal(sceneThreshold(0), 40);
  assert.ok(sceneThreshold(70) < sceneThreshold(30));
  assert.equal(sceneThreshold(500), 10);
});

test('全部對拍：只動有轉場的接點的長度', () => {
  const placed = [P(0), P(1, { type: 'wipe', duration: 0.5, ease: 'out' }), P(2), P(3, fade(1))];
  const m = beatAll(placed, 120, 1);
  assert.deepEqual([...m.keys()], ['c1', 'c3']);
  assert.equal(m.get('c1').duration, 0.5);
  assert.equal(m.get('c1').ease, 'out');
  assert.equal(beatAll(placed, 60, 1, 2).get('c3').duration, 0.5);
  assert.equal(beatAll(placed, 30, 4).get('c1').duration, 2);
});

test('全部加音效：只在有轉場的接點，換音效不重複', () => {
  const d = { media: [], audio: [] };
  const placed = [P(0, undefined, 0, 0), P(1, fade(), 0.5, 5), P(2, undefined, 0, 10), P(3, fade(), 0.5, 15)];
  const track = { id: 't', title: '嗖', url: '/s.mp3', duration: 1, category: 'sfx' };
  let n = 0;
  const a = soundAll(d, placed, track, () => 'i' + ++n);
  assert.equal(a.audio.length, 2);
  assert.deepEqual(a.audio.map((x) => x.junction), ['c1', 'c3']);
  assert.equal(a.media.length, 1);
  const b = soundAll(a, placed, track, () => 'i' + ++n);
  assert.equal(b.audio.length, 2);
  const none = soundAll(b, placed, null, () => 'x');
  assert.equal(none.audio.length, 0);
  assert.equal(soundAll(d, placed, track, () => 'y', false).audio.length, 3);
});

test('我的轉場：存取、壞資料', () => {
  const p = makePreset('a', '  快閃  ', { type: 'flash', duration: 0.3, ease: 'bounce' }, 'sfx1');
  assert.equal(p.name, '快閃');
  assert.deepEqual(presetTransition(p), { type: 'flash', duration: 0.3, ease: 'bounce' });
  assert.equal(parsePresets(JSON.stringify([p]), ['flash', 'fade'])[0].soundId, 'sfx1');
  assert.deepEqual(parsePresets(JSON.stringify([{ ...p, type: 'nope' }]), ['flash']), []);
  assert.deepEqual(parsePresets(JSON.stringify([{ ...p, duration: 99 }]), ['flash']), []);
  assert.deepEqual(parsePresets('壞', ['flash']), []);
  assert.equal(makePreset('b', '', { type: 'fade', duration: 1 }).name, '我的轉場');
  assert.equal(presetTransition(makePreset('c', 'x', { type: 'fade', duration: 1 })).ease, undefined);
});
