import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { normalizeRange, trimToRange, removeRange, rangeLength } = await import(url((await compile('range.ts')).replace("from './timeline.ts'", `from '${timeline}'`)));
const { layoutMain } = await import(timeline);

const clip = (id, len = 4) => ({ id, mediaId: 'v', in: 0, out: len, speed: 1, volume: 1 });
const base = () => ({
  aspect: '9:16',
  media: [{ id: 'v', kind: 'video' }],
  clips: [clip('a'), clip('b'), clip('c')],
  audio: [{ id: 'm', mediaId: 'v', start: 0, in: 0, out: 12, volume: 1, fadeIn: 1, fadeOut: 2 }],
  captions: [{ id: 't1', start: 1, end: 3, text: 'A' }, { id: 't2', start: 5, end: 7, text: 'B' }, { id: 't3', start: 9, end: 11, text: 'C' }],
  stickers: [{ id: 's1', start: 4, end: 9, stickerId: 'x', x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, animation: 'none' }],
  overlays: [{ id: 'o1', mediaId: 'v', start: 2, in: 0, out: 8, speed: 2, volume: 0, lane: 0, opacity: 1 }],
  markers: [{ id: 'k1', time: 1 }, { id: 'k2', time: 6 }],
  duration: 12,
});

test('整理範圍：前後對調、夾在影片長度內、太短算沒有', () => {
  assert.deepEqual(normalizeRange(8, 3, 12), { start: 3, end: 8 });
  assert.deepEqual(normalizeRange(-5, 99, 12), { start: 0, end: 12 });
  assert.equal(normalizeRange(3, 3.1, 12), null);
  assert.equal(rangeLength({ start: 2, end: 5 }), 3);
  assert.equal(rangeLength(null), 0);
});

test('剪掉範圍：主軌補上、後面的字幕往前', () => {
  const d = removeRange(base(), { start: 2, end: 6 });
  assert.equal(layoutMain(d.clips).at(-1).end, 8);
  assert.equal(d.captions.find((c) => c.id === 't3').start, 5);
});

test('只匯出範圍：片段、字幕、貼紙、標記都對到新的時間軸', () => {
  const d = trimToRange(base(), { start: 2, end: 8 });
  assert.equal(d.duration, 6);
  const placed = layoutMain(d.clips);
  assert.equal(placed[0].start, 0);
  assert.equal(placed.at(-1).end, 6);
  // 第一段只剩 2～4 秒、第二段整段
  assert.deepEqual(d.clips.map((c) => [c.in, c.out]), [[2, 4], [0, 4]]);
  // 字幕：t1 1–3 裁成 2–3 → 0–1；t2 5–7 → 3–5；t3 在範圍外丟掉
  assert.deepEqual(d.captions.map((c) => [c.id, c.start, c.end]), [['t1', 0, 1], ['t2', 3, 5]]);
  // 貼紙 4–9 裁成 4–8 → 2–6
  assert.deepEqual([d.stickers[0].start, d.stickers[0].end], [2, 6]);
  // 標記：k1 在範圍外，k2 在 6 → 4
  assert.deepEqual(d.markers.map((m) => [m.id, m.time]), [['k2', 4]]);
});

test('只匯出範圍：音訊從範圍開始的那個位置播起，淡入淡出只留還在的那一端', () => {
  const d = trimToRange(base(), { start: 2, end: 8 });
  const a = d.audio[0];
  assert.equal(a.start, 0);
  assert.equal(a.in, 2);
  assert.equal(a.out, 8);
  assert.equal(a.fadeIn, 0);
  assert.equal(a.fadeOut, 0);
  // 範圍涵蓋到音訊結尾時保留淡出
  const tail = trimToRange(base(), { start: 4, end: 12 });
  assert.equal(tail.audio[0].fadeOut, 2);
  // 疊加（2 倍速）：範圍內 6 秒對應素材 12 秒但只有 8 秒長（2→6），從素材第 0 秒起
  const o = trimToRange(base(), { start: 3, end: 8 }).overlays[0];
  assert.equal(o.start, 0);
  assert.equal(o.in, 2);
  assert.equal(o.out, 8);
  // 範圍外的疊加丟掉
  assert.equal(trimToRange(base(), { start: 7, end: 12 }).overlays.length, 0);
});

test('只匯出範圍：貼紙開始被裁掉一段時，追蹤的時間跟著往前移', () => {
  const d = base();
  d.stickers = [{ ...d.stickers[0], start: 1, end: 9, track: { origin: { x: 0.5, y: 0.5 }, points: [{ t: 0, x: 0.1, y: 0.1 }, { t: 4, x: 0.5, y: 0.5 }, { t: 8, x: 0.9, y: 0.9 }], lostAt: 6 } }];
  const out = trimToRange(d, { start: 3, end: 8 });
  const s = out.stickers[0];
  // 貼紙 1–9 裁成 3–8（開始被裁掉 2 秒）→ 範圍內 0–5
  assert.deepEqual([s.start, s.end], [0, 5]);
  assert.deepEqual(s.track.points.map((p) => p.t), [-2, 2, 6]);
  assert.equal(s.track.lostAt, 4);
  // 開始沒被裁掉就不動
  const same = trimToRange(d, { start: 0, end: 8 }).stickers[0];
  assert.deepEqual(same.track.points.map((p) => p.t), [0, 4, 8]);
});

test('拖素材到主軌：依丟下的時間算插入位置（比中心點早才排在前面）', async () => {
  const { mainInsertIndex } = await import(timeline);
  const clips = [clip('a'), clip('b'), clip('c')]; // 0–4、4–8、8–12，中心 2、6、10
  assert.equal(mainInsertIndex(clips, 0), 0);
  assert.equal(mainInsertIndex(clips, 3), 1);
  assert.equal(mainInsertIndex(clips, 7), 2);
  assert.equal(mainInsertIndex(clips, 99), 3);
  assert.equal(mainInsertIndex([], 5), 0);
});
