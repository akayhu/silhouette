import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (file) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'));
const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const formatUrl = url(await compile('format.ts'));
const captionsUrl = url((await compile('captions.ts')).replace("from './format'", `from '${formatUrl}'`));
const timelineUrl = url((await compile('timeline.ts')).replace("from './format'", `from '${formatUrl}'`).replace("from './captions'", `from '${captionsUrl}'`));
const filterExtraUrl = url(await compile('filterExtra.ts'));
const adjustKitUrl = url(await compile('adjustKit.ts'));
const filtersUrl = url((await compile('filters.ts')).replace("from './filterExtra.ts'", `from '${filterExtraUrl}'`).replace("from './adjustKit.ts'", `from '${adjustKitUrl}'`));
const photoToolsUrl = url(await compile('photoTools.ts'));
const { planPhotoFlash, planMixedPhotos, photoFlashPhotos, pickFlashMusic } = await import(
  url((await compile('photoFlash.ts')).replace("from './filters'", `from '${filtersUrl}'`).replace("from './photoTools'", `from '${photoToolsUrl}'`).replace("from './format'", `from '${formatUrl}'`).replace("from './timeline'", `from '${timelineUrl}'`))
);
const { layoutMain, mainDuration } = await import(timelineUrl);

const img = (id) => ({ id, name: id, kind: 'image', url: id, duration: 3 });
const vid = (id) => ({ id, name: id, kind: 'video', url: id, duration: 30 });
const track = (id, bpm, category = 'music') => ({ id, title: id, category, mood: 'x', bpm, desc: '', duration: 10, url: '/m/' + id, peaks: [] });
const lib = [track('slow', 70), track('mid', 118), track('fast', 140), track('sfx', 120, 'sfx')];
const photoClip = (id, mediaId) => ({ id, mediaId, in: 0, out: 3, speed: 1, volume: 1 });
const base = (extra = {}) => ({
  aspect: '9:16', media: [img('p1'), img('p2'), img('p3'), img('p4')],
  clips: ['p1', 'p2', 'p3', 'p4'].map((m, i) => photoClip('c' + i, m)),
  audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 12, ...extra,
});
const opts = { secondsPerPhoto: 1, softFilter: true, music: true };

test('每張照片 1 秒、慢慢放大，換張閃白（第一張沒有轉場）', () => {
  const r = planPhotoFlash(base(), lib, opts);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.clips.map((c) => c.out - c.in), [1, 1, 1, 1]);
  assert.ok(r.data.clips.every((c) => c.motion === 'zoomIn'));
  assert.equal(r.data.clips[0].transition, undefined);
  assert.ok(r.data.clips.slice(1).every((c) => c.transition.type === 'flash' && c.transition.duration <= 0.4 + 1e-9));
  assert.ok(Math.abs(r.duration - mainDuration(r.data.clips)) < 1e-9);
  assert.equal(layoutMain(r.data.clips).length, 4);
});

test('柔和色調可以關掉；開啟時每張都套奶油色調', () => {
  assert.ok(planPhotoFlash(base(), lib, opts).data.clips.every((c) => c.filter.preset === 'cream'));
  assert.ok(planPhotoFlash(base(), lib, { ...opts, softFilter: false }).data.clips.every((c) => !c.filter));
});

test('配樂挑節奏最接近 120 的音樂（不挑音效），蓋滿整支影片、結尾淡出', () => {
  assert.equal(pickFlashMusic(lib).id, 'mid');
  const r = planPhotoFlash(base({ clips: Array.from({ length: 30 }, (_, i) => photoClip('c' + i, 'p1')) }), lib, opts);
  const songs = r.data.audio.filter((a) => a.role === 'template');
  assert.ok(songs.length >= 2);
  const end = Math.max(...songs.map((a) => a.start + (a.out - a.in)));
  assert.ok(Math.abs(end - r.duration) < 1e-6);
  assert.ok(songs.at(-1).fadeOut > 0);
});

test('重新套用只換掉上次配的快閃音樂，使用者自己加的音訊不動', () => {
  const mine = { id: 'mine', mediaId: 'p1', start: 0, in: 0, out: 5, volume: 1 };
  const once = planPhotoFlash(base({ audio: [mine] }), lib, opts).data;
  const twice = planPhotoFlash(once, lib, opts).data;
  assert.equal(twice.audio.filter((a) => a.role === 'template').length, once.audio.filter((a) => a.role === 'template').length);
  assert.ok(twice.audio.some((a) => a.id === 'mine'));
});

test('主軌有影片時不套用並說明原因；主軌鎖定也不動', () => {
  const withVideo = base({ media: [img('p1'), vid('v')], clips: [photoClip('c0', 'p1'), { id: 'c1', mediaId: 'v', in: 0, out: 10, speed: 1, volume: 1 }] });
  const r = planPhotoFlash(withVideo, lib, opts);
  assert.equal(r.ok, false);
  assert.match(r.reason, /照片/);
  assert.equal(planPhotoFlash(base({ locks: { main: true } }), lib, opts).ok, false);
});

test('主軌是空的時，改用素材庫裡還沒用到的照片排進去', () => {
  const d = base({ clips: [], overlays: [{ id: 'o', mediaId: 'p4', start: 0, in: 0, out: 2, speed: 1, volume: 0, lane: 0, opacity: 1 }] });
  assert.deepEqual(photoFlashPhotos(d).map((m) => m.id), ['p1', 'p2', 'p3']);
  const r = planPhotoFlash(d, lib, opts);
  assert.equal(r.ok, true);
  assert.equal(r.photos, 3);
  assert.equal(planPhotoFlash(base({ media: [], clips: [] }), lib, opts).ok, false);
});

test('停留秒數有上下限', () => {
  assert.equal(planPhotoFlash(base(), lib, { ...opts, secondsPerPhoto: 0.01 }).data.clips[0].out, 0.4);
  assert.equal(planPhotoFlash(base(), lib, { ...opts, secondsPerPhoto: 99 }).data.clips[0].out, 3);
});

test('運鏡與轉場風格：交替運鏡、淡化轉場、不加轉場', () => {
  const r = planPhotoFlash(base(), lib, { ...opts, music: false, motionStyle: 'alternate', transition: 'fade' });
  assert.deepEqual(layoutMain(r.data.clips).map((c) => c.motion), ['zoomIn', 'zoomOut', 'zoomIn', 'zoomOut']);
  assert.equal(r.data.clips[1].transition.type, 'fade');
  assert.equal(planPhotoFlash(base(), lib, { ...opts, transition: 'none' }).data.clips[1].transition, undefined);
});

test('保留：重排時沿用各張原本的運鏡與轉場，自己設的濾鏡不被蓋掉', () => {
  const clips = base().clips.map((c, i) => ({ ...c, motion: i === 1 ? 'punch' : 'zoomOut', transition: i === 2 ? { type: 'zoom', duration: 0.5 } : undefined, filter: i === 3 ? { preset: 'mine', intensity: 1 } : undefined }));
  const r = planPhotoFlash(base({ clips }), lib, { ...opts, music: false, motionStyle: 'keep', transition: 'keep' });
  assert.equal(r.data.clips[1].motion, 'punch');
  assert.equal(r.data.clips[2].transition.type, 'zoom');
  assert.equal(r.data.clips[3].filter.preset, 'mine');
  assert.equal(r.data.clips[0].filter.preset, 'cream');
});

test('對拍：配樂 bpm 100（一拍 0.6 秒），每張的起點都落在拍點上', () => {
  const l = [track('x', 100)];
  const r = planPhotoFlash(base(), l, { ...opts, secondsPerPhoto: 1, beatSync: true });
  const starts = layoutMain(r.data.clips).map((c) => c.start);
  for (const s of starts) assert.ok(Math.abs(s / 0.6 - Math.round(s / 0.6)) < 1e-6, String(s));
  // 沒有 bpm 資料 → 退回固定秒數
  const none = planPhotoFlash(base(), [track('y', null)], { ...opts, beatSync: true });
  assert.deepEqual(none.data.clips.map((c) => c.out), [1, 1, 1, 1]);
});

test('最後一張停久、逐張調整（順序、秒數、略過）', () => {
  const clips = base().clips;
  const hold = planPhotoFlash(base(), lib, { ...opts, music: false, endHold: 2, transition: 'none' });
  assert.equal(hold.data.clips[3].out, 2);
  const items = [{ mediaId: 'p3', clipId: 'c2' }, { mediaId: 'p1', clipId: 'c0', sec: 2 }, { mediaId: 'p2', clipId: 'c1', skip: true }, { mediaId: 'p4', clipId: 'c3', motion: 'none' }];
  const r = planPhotoFlash(base({ clips }), lib, { ...opts, music: false, transition: 'none', items });
  assert.deepEqual(r.data.clips.map((c) => c.mediaId), ['p3', 'p1', 'p4']);
  assert.deepEqual(r.data.clips.map((c) => c.out), [1, 2, 1]);
  assert.equal(r.data.clips[2].motion, 'none');
  assert.equal(r.photos, 3);
  assert.equal(planPhotoFlash(base({ clips }), lib, { ...opts, items: items.map((i) => ({ ...i, skip: true })) }).ok, false);
});

test('混合專案：只動照片片段，影片原樣', () => {
  const d = base({ media: [img('p1'), vid('v1'), img('p2')], clips: [photoClip('a', 'p1'), { ...photoClip('b', 'v1'), out: 9 }, photoClip('c', 'p2')] });
  const r = planMixedPhotos(d, { motionStyle: 'alternate', transition: 'flash', softFilter: true });
  assert.equal(r.count, 2);
  assert.deepEqual(r.data.clips[1], d.clips[1]);
  assert.deepEqual(r.data.clips.map((c) => c.out), [3, 9, 3]);
  assert.equal(r.data.clips[2].transition.type, 'flash');
  assert.equal(planMixedPhotos({ ...d, clips: [d.clips[1]] }, {}).ok, false);
  assert.equal(planMixedPhotos({ ...d, locks: { main: true } }, {}).ok, false);
});
