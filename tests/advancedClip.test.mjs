import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const format = url(await compile('format.ts'));
const captions = url((await compile('captions.ts')).replace("from './format'", `from '${format}'`));
const timeline = url((await compile('timeline.ts')).replace("from './format'", `from '${format}'`).replace("from './captions'", `from '${captions}'`));
const { layoutMain } = await import(timeline);
const curveMath = url(await compile('curveMath.ts'));
const { applyCurve, removeCurve, canCurve, curveFactors } = await import(url((await compile('speedCurve.ts')).replace("from './format'", `from '${format}'`).replace("from './timeline'", `from '${timeline}'`).replaceAll("from './curveMath'", `from '${curveMath}'`)));
const { cropRect, cropToRatio, poseAt, setKeyframe, basePose, NO_CROP } = await import(url(await compile('pose.ts')));
const { toReversed, fromReversed } = await import(url(await compile('reverseClip.ts')));

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

test('裁切：取剩下的那塊；依比例置中裁', () => {
  assert.deepEqual(cropRect({ l: 0.1, t: 0.2, r: 0.1, b: 0 }, 100, 200), { sx: 10, sy: 40, sw: 80, sh: 160 });
  const square = cropToRatio(1920, 1080, 1);
  near((1 - square.l - square.r) * 1920, 1080, 0.5);
  assert.equal(square.t, 0);
  const tall = cropToRatio(1000, 1000, 2);
  near((1 - tall.t - tall.b) * 1000, 500, 0.5);
  assert.ok(cropToRatio(4000, 100, 1).l <= 0.45);
  assert.deepEqual(cropRect(NO_CROP, 10, 10), { sx: 0, sy: 0, sw: 10, sh: 10 });
});

test('關鍵影格：內插、頭尾維持、附近的改原本那個', () => {
  const base = basePose({ x: 0, y: 0, scale: 1, rotation: 0 });
  assert.equal(poseAt(undefined, 1), null);
  let k = setKeyframe(undefined, 1, { scale: 1 }, base);
  k = setKeyframe(k, 3, { scale: 2, x: 0.4 }, base);
  assert.equal(poseAt(k, 0).scale, 1);
  near(poseAt(k, 2).scale, 1.5);
  near(poseAt(k, 2).x, 0.2);
  assert.equal(poseAt(k, 9).scale, 2);
  const edited = setKeyframe(k, 3.05, { opacity: 0.5 }, base);
  assert.equal(edited.length, 2);
  assert.deepEqual([edited[1].t, edited[1].scale, edited[1].opacity], [3, 2, 0.5]);
});

const data = () => ({
  media: [],
  clips: [{ id: 'a', mediaId: 'v', in: 2, out: 10, speed: 1, volume: 1, filter: { id: 'x' } }, { id: 'b', mediaId: 'v', in: 0, out: 3, speed: 1, volume: 1 }],
  audio: [{ id: 'm', mediaId: 'x', start: 8, in: 0, out: 1, volume: 1 }],
  captions: [{ id: 'mid', start: 4, end: 5, text: '中' }, { id: 'after', start: 9, end: 10, text: '後' }],
  stickers: [],
  overlays: [],
});

test('曲線變速：切成 8 段、保留設定，字幕跟著畫面移動', () => {
  const d = data();
  const r = applyCurve(d, 'a', 'accelerate').data;
  const pieces = r.clips.filter((c) => c.curve);
  assert.equal(pieces.length, 8);
  assert.deepEqual([pieces[0].in, pieces[7].out, pieces[0].speed, pieces[7].speed, pieces[3].filter.id], [2, 10, 0.5, 2, 'x']);
  const placed = layoutMain(r.clips);
  const end = placed[7].end;
  // 後面的片段和字幕整體順延（或提前）同樣的量
  near(r.captions[1].start, 9 + (end - 8));
  near(r.audio[0].start, 8 + (end - 8));
  // 片段中間的字幕：仍落在同一個素材時間
  const at = r.captions[0].start;
  const piece = placed.find((c) => at >= c.start && at < c.end);
  near(piece.in + (at - piece.start) * piece.speed, 2 + 4);
});

test('曲線變速：可換另一種、可完全還原；太短的片段不套用', () => {
  const d = data();
  const twice = applyCurve(applyCurve(d, 'a', 'accelerate').data, 'a', 'rush');
  assert.equal(twice.data.clips.length, 9);
  assert.equal(twice.data.clips[3].speed, 2.5);
  const back = removeCurve(twice.data, twice.data.clips[5].id).data;
  assert.equal(back.clips.length, 2);
  assert.deepEqual([back.clips[0].in, back.clips[0].out, back.clips[0].speed, back.clips[0].curve], [2, 10, 1, undefined]);
  near(back.captions[0].start, 4);
  near(back.captions[1].start, 9);
  assert.equal(canCurve({ in: 0, out: 1 }), false);
  assert.equal(applyCurve({ ...d, clips: [{ id: 's', in: 0, out: 1, speed: 1 }] }, 's', 'rush').data.clips.length, 1);
});

test('倒放：還原回原素材同一段，裁短過也對得上', () => {
  const clip = { id: 'c', mediaId: 'orig', in: 2, out: 6, speed: 1, volume: 1, keyframes: [{ t: 3, scale: 2 }], vocals: { mediaId: 's', from: 0, to: 9 } };
  const rev = toReversed(clip, 'rev', 4);
  assert.deepEqual([rev.mediaId, rev.in, rev.out, rev.keyframes[0].t, rev.vocals], ['rev', 0, 4, 3, undefined]);
  assert.deepEqual(fromReversed(rev), { ...clip, curve: undefined });
  // 倒放後只留前 1 秒 = 原素材的最後 1 秒
  const trimmed = fromReversed({ ...rev, in: 0, out: 1 });
  assert.deepEqual([trimmed.in, trimmed.out], [5, 6]);
});

test('自己畫的曲線：每段倍速照設定，讀回來一樣，超出範圍會夾住', () => {
  const d = data();
  const applied = applyCurve(d, 'a', [1, 0.5, 2, 9, 1, 1, 0.01, 1]);
  const pieces = applied.data.clips.filter((c) => c.curve);
  assert.equal(pieces.length, 8);
  assert.equal(pieces[0].curve.preset, 'custom');
  assert.deepEqual(curveFactors(applied.data.clips, applied.id), [1, 0.5, 2, 4, 1, 1, 0.25, 1]);
  // 再改一次：還是 8 段，不會越疊越多
  const again = applyCurve(applied.data, applied.id, [2, 2, 2, 2, 2, 2, 2, 2]);
  assert.equal(again.data.clips.filter((c) => c.curve).length, 8);
  assert.deepEqual(curveFactors(again.data.clips, again.id), [2, 2, 2, 2, 2, 2, 2, 2]);
  // 移除後回到單一片段
  assert.equal(removeCurve(again.data, again.id).data.clips.filter((c) => c.curve).length, 0);
});
