import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, movePoint, normalizeEnv, rampSamples, removePoint, volumeAt } from '../src/lib/volumeEnv.ts';
import { copyStyle, pasteStyle } from '../src/lib/clipStyle.ts';
import { chaptersOf, chapterText, chapterWarnings, stamp } from '../src/lib/chapters.ts';
import { applyTimelapse, clearTimelapse, lapseBlocked } from '../src/lib/timelapse.ts';

test('音量曲線：兩點之間直線變化，頭尾維持，沒有曲線就是 1 倍', () => {
  assert.equal(volumeAt(undefined, 3), 1);
  const env = [{ t: 2, v: 1 }, { t: 4, v: 0.2 }, { t: 6, v: 1 }];
  assert.equal(volumeAt(env, 0), 1);
  assert.ok(Math.abs(volumeAt(env, 3) - 0.6) < 1e-9);
  assert.equal(volumeAt(env, 4), 0.2);
  assert.ok(Math.abs(volumeAt(env, 5) - 0.6) < 1e-9);
  assert.equal(volumeAt(env, 9), 1);
});

test('音量曲線：整理、新增、移動、刪除', () => {
  assert.equal(normalizeEnv('x'), undefined);
  assert.equal(normalizeEnv([]), undefined);
  assert.deepEqual(normalizeEnv([{ t: 5, v: 9 }, { t: 1, v: -1 }, { t: NaN, v: 1 }]), [{ t: 1, v: 0 }, { t: 5, v: 2 }]);
  // 沒有曲線時加第一個點：頭尾先補 1 倍，只動新增的那一段
  const first = addPoint(undefined, 3, 0.3, 0, 10);
  assert.deepEqual(first, [{ t: 0, v: 1 }, { t: 3, v: 0.3 }, { t: 10, v: 1 }]);
  // 移動不能越過前後的點
  const moved = movePoint(first, 1, 99, 5);
  assert.ok(moved[1].t < 10 && moved[1].t > 0);
  assert.equal(moved[1].v, 2);
  assert.deepEqual(removePoint([{ t: 1, v: 1 }], 0), undefined);
  assert.equal(removePoint(first, 1)?.length, 2);
});

test('匯出取樣：和預覽用同一個函數，頭尾與中間一致', () => {
  const calls = [];
  const param = { setValueAtTime: (v, t) => calls.push(['set', v, t]), linearRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]) };
  const env = [{ t: 0, v: 1 }, { t: 1, v: 0 }];
  rampSamples(param, 10, 1, (local) => volumeAt(env, local), 0.25);
  assert.deepEqual(calls[0], ['set', 1, 10]);
  assert.deepEqual(calls.at(-1), ['ramp', 0, 11]);
  assert.equal(calls.find((c) => c[2] === 10.5)[1], 0.5);
});

const base = () => ({
  aspect: '9:16',
  media: [],
  clips: [
    { id: 'a', mediaId: 'm', in: 0, out: 8, speed: 1, volume: 1, filter: { preset: 'warm' }, transform: { x: 0.1, y: 0, scale: 1, rotation: 0, fit: 'cover' }, motion: 'zoomIn', beauty: { smooth: 30, whiten: 0, rosy: 0 } },
    { id: 'b', mediaId: 'm', in: 0, out: 8, speed: 1, volume: 1, filter: { preset: 'cool' }, chroma: { color: '#0f0' } },
  ],
  overlays: [{ id: 'o', mediaId: 'm', start: 0, in: 0, out: 4, speed: 1, volume: 1, lane: 0, opacity: 1 }],
  audio: [], captions: [], stickers: [], markers: [], duration: 8,
});

test('貼上屬性：來源有的覆蓋、沒有的清掉；不碰時間和素材', () => {
  const d = base();
  const style = copyStyle(d, { type: 'clip', id: 'a' });
  assert.equal(style.kind, 'clip');
  const { data, count } = pasteStyle(d, style, [{ type: 'clip', id: 'b' }]);
  assert.equal(count, 1);
  const b = data.clips.find((c) => c.id === 'b');
  assert.equal(b.filter.preset, 'warm');
  assert.equal(b.motion, 'zoomIn');
  assert.equal(b.chroma, undefined);
  assert.equal(b.in, 0);
  assert.equal(b.out, 8);
  // 複製的是複本，改來源不影響已貼的
  assert.notEqual(b.filter, d.clips[0].filter);
});

test('貼上屬性：主軌貼到疊加軌不帶位置大小，其他外觀照貼', () => {
  const d = base();
  const style = copyStyle(d, { type: 'clip', id: 'a' });
  const { data } = pasteStyle(d, style, [{ type: 'overlay', id: 'o' }, { type: 'caption', id: 'x' }]);
  const o = data.overlays[0];
  assert.equal(o.filter.preset, 'warm');
  assert.equal(o.beauty.smooth, 30);
  assert.equal(o.transform, undefined);
  assert.equal(o.motion, undefined);
  assert.equal(copyStyle(d, { type: 'caption', id: 'x' }), null);
});

test('章節：只收勾選的、補開頭、時間戳格式、規則提醒', () => {
  assert.equal(stamp(65), '1:05');
  assert.equal(stamp(3723), '1:02:03');
  const markers = [
    { id: '1', time: 30, label: '開箱', chapter: true },
    { id: '2', time: 12 },
    { id: '3', time: 70, chapter: true },
    { id: '4', time: 200, chapter: true, label: '超出長度' },
  ];
  const list = chaptersOf(markers, 100);
  assert.deepEqual(list, [{ time: 0, title: '開頭' }, { time: 30, title: '開箱' }, { time: 70, title: '章節 2' }]);
  assert.equal(chapterText(list), '0:00 開頭\n0:30 開箱\n1:10 章節 2');
  assert.deepEqual(chapterWarnings(list), []);
  assert.equal(chapterWarnings(list.slice(0, 2)).length, 1);
  assert.equal(chapterWarnings([{ time: 0, title: 'a' }, { time: 5, title: 'b' }, { time: 9, title: 'c' }]).length, 1);
  // 第一章剛好在 0 秒就不再補
  assert.equal(chaptersOf([{ id: 'z', time: 0, chapter: true }], 50)[0].title, '章節 1');
});

test('縮時：加速並靜音，還原回原速和原音量；太短、曲線變速不能縮', () => {
  const d = base();
  d.clips[0].volume = 0.7;
  const fast = applyTimelapse(d, 'a', 8);
  const a = fast.clips[0];
  assert.equal(a.speed, 8);
  assert.equal(a.volume, 0);
  assert.equal(a.timelapse.volume, 0.7);
  // 連續換倍數不會把「原音量」覆蓋成 0
  assert.equal(applyTimelapse(fast, 'a', 16).clips[0].timelapse.volume, 0.7);
  const back = clearTimelapse(applyTimelapse(fast, 'a', 16), 'a').clips[0];
  assert.equal(back.speed, 1);
  assert.equal(back.volume, 0.7);
  assert.equal(back.timelapse, undefined);
  assert.ok(lapseBlocked({ in: 0, out: 1, speed: 1 }, 16));
  assert.ok(lapseBlocked({ in: 0, out: 10, curve: {} }, 4));
  assert.equal(lapseBlocked({ in: 0, out: 10 }, 4), null);
  assert.equal(applyTimelapse(d, 'a', 4).clips[1].speed, 1);
});

test('標記的顏色與備註：顏色只能用清單裡的，備註去空白並限制長度', async () => {
  const { cleanMarkerExtras, MARKER_COLORS, MAX_NOTE } = await import('../src/lib/chapters.ts');
  assert.deepEqual(cleanMarkerExtras({}), {});
  assert.deepEqual(cleanMarkerExtras({ color: MARKER_COLORS[2], note: '  補鏡頭  ' }), { color: MARKER_COLORS[2], note: '補鏡頭' });
  assert.deepEqual(cleanMarkerExtras({ color: 'red', note: '   ' }), {});
  assert.deepEqual(cleanMarkerExtras({ color: 5, note: 5 }), {});
  assert.equal(cleanMarkerExtras({ note: 'x'.repeat(500) }).note.length, MAX_NOTE);
});

test('淡入淡出曲線：四種形狀的端點一致、緩入比直線慢、緩出比直線快，淡入淡出疊在一起取小的', async () => {
  const { shapeGain, fadeGain } = await import('../src/lib/fade.ts');
  for (const s of ['linear', 'smooth', 'slow', 'fast']) {
    assert.equal(shapeGain(s, 0), 0);
    assert.equal(shapeGain(s, 1), 1);
  }
  assert.ok(shapeGain('slow', 0.5) < 0.5 && shapeGain('fast', 0.5) > 0.5);
  assert.equal(shapeGain('smooth', 0.5), 0.5);
  assert.equal(shapeGain(undefined, 0.3), 0.3);
  const a = { fadeIn: 2, fadeOut: 2, fadeShape: 'slow' };
  assert.equal(fadeGain(a, 0, 10), 0);
  assert.equal(fadeGain(a, 5, 10), 1);
  assert.equal(fadeGain(a, 10, 10), 0);
  assert.equal(fadeGain({}, 3, 10), 1);
  // 淡入比片段還長時不會超過全音量
  assert.ok(fadeGain({ fadeIn: 9 }, 1, 4) <= 1);
});
