import test from 'node:test';
import assert from 'node:assert/strict';
import { batchRename, downloadName, folderOfPath, groupMedia, orientationOf, replaceEverywhere, resClassOf } from '../src/lib/mediaTools.ts';
import { addCommon, canBeCommon, fromEntry, isCommon, MAX_COMMON, parseCommon, removeCommon } from '../src/lib/commonMedia.ts';

const m = (id, extra = {}) => ({ id, name: id, kind: 'video', url: 'x', duration: 10, ...extra });

test('批次改名：取代、前後綴、流水號依序', () => {
  assert.deepEqual(batchRename(['a', 'b'], { prefix: '旅行-' }), ['旅行-a', '旅行-b']);
  assert.deepEqual(batchRename(['IMG 1', 'IMG 2'], { find: 'IMG', replace: '照片', suffix: '!' }), ['照片 1!', '照片 2!']);
  assert.deepEqual(batchRename(['x', 'x', 'x'], { number: { start: 8, pad: 2 } }), ['x 08', 'x 09', 'x 10']);
  assert.equal(batchRename(['a'], { find: 'a', replace: '' })[0], 'a');
  assert.equal(batchRename(['a'], { prefix: 'x'.repeat(200) })[0].length, 80);
});

test('方向與解析度等級', () => {
  assert.equal(orientationOf({ kind: 'video', width: 1080, height: 1920 }), 'portrait');
  assert.equal(orientationOf({ kind: 'video', width: 1920, height: 1080 }), 'landscape');
  assert.equal(orientationOf({ kind: 'image', width: 1000, height: 1020 }), 'square');
  assert.equal(orientationOf({ kind: 'audio' }), null);
  assert.equal(orientationOf({ kind: 'video' }), null);
  assert.equal(resClassOf({ kind: 'video', width: 3840, height: 2160 }), '4k');
  assert.equal(resClassOf({ kind: 'video', width: 1080, height: 1920 }), 'hd');
  assert.equal(resClassOf({ kind: 'video', width: 640, height: 360 }), 'sd');
});

test('分組：類型、方向、日期、來源、資料夾', () => {
  const now = new Date('2026-12-04T15:00:00').getTime();
  const list = [
    m('a', { kind: 'video', width: 1080, height: 1920, added: now - 1000 }),
    m('b', { kind: 'image', width: 1920, height: 1080, added: now - 86400000 }),
    m('c', { kind: 'audio', origin: 'tts', added: now - 30 * 86400000 }),
    m('d', { kind: 'image', builtin: 'grain', folder: '內建素材' }),
  ];
  assert.deepEqual(groupMedia(list, 'type', now).map((g) => g.label), ['影片', '圖片', '音訊']);
  assert.deepEqual(groupMedia(list, 'orientation', now).map((g) => g.label), ['直式', '橫式', '沒有畫面']);
  assert.deepEqual(groupMedia(list, 'date', now).map((g) => g.label), ['今天', '昨天', '更早']);
  assert.deepEqual(groupMedia(list, 'origin', now).map((g) => g.label), ['上傳', '內建素材', '朗讀配音'].sort((x, y) => x.localeCompare(y, 'zh-TW')));
  const f = groupMedia(list, 'folder', now);
  assert.deepEqual(f.map((g) => [g.key, g.items.length]), [[null, 3], ['內建素材', 1]]);
  assert.equal(f[1].folder, '內建素材');
});

test('全部替換：主軌、疊加、音訊都換，種類不同不能換', () => {
  const from = m('old');
  const next = m('new', { duration: 20 });
  const d = {
    clips: [{ id: 'c1', mediaId: 'old', in: 2, out: 6, speed: 1, volume: 1, vocals: { mediaId: 'v' } }, { id: 'c2', mediaId: 'other', in: 0, out: 3, speed: 1, volume: 1 }],
    overlays: [{ id: 'o1', mediaId: 'old', start: 0, in: 0, out: 4, speed: 1, volume: 1, lane: 0, opacity: 1 }],
    audio: [], captions: [], stickers: [], markers: [], media: [from, next], duration: 10, aspect: '9:16',
  };
  const r = replaceEverywhere(d, from, next);
  assert.equal(r.count, 2);
  assert.equal(r.data.clips[0].mediaId, 'new');
  assert.equal(r.data.clips[0].vocals, undefined);
  assert.equal(r.data.clips[1].mediaId, 'other');
  assert.equal(r.data.overlays[0].mediaId, 'new');
  assert.equal(replaceEverywhere(d, from, m('aud', { kind: 'audio' })), null);
  assert.equal(replaceEverywhere(d, from, from), null);
  // 音訊換音訊：長度比新素材長就截短
  const a = m('a1', { kind: 'audio', duration: 30 });
  const b = m('a2', { kind: 'audio', duration: 5 });
  const r2 = replaceEverywhere({ ...d, clips: [], overlays: [], audio: [{ id: 'u', mediaId: 'a1', start: 3, in: 0, out: 20, volume: 1 }] }, a, b);
  assert.equal(r2.data.audio[0].mediaId, 'a2');
  assert.equal(r2.data.audio[0].out, 5);
});

test('資料夾路徑與下載檔名', () => {
  assert.equal(folderOfPath('旅行/day1/a.mp4'), '旅行');
  assert.equal(folderOfPath('a.mp4'), null);
  assert.equal(folderOfPath(''), null);
  assert.equal(downloadName({ name: 'x', kind: 'video', local: { fileName: 'clip.mov', size: 1, type: '' } }), 'clip.mov');
  assert.equal(downloadName({ name: 'a/b', kind: 'image' }, 'image/png'), 'a_b.png');
  assert.equal(downloadName({ name: 'v', kind: 'video' }), 'v.mp4');
});

test('我的常用：只收有本機檔案的、不重複、上限、讀回來會檢查格式', () => {
  const loc = { fileName: 'logo.png', size: 10, type: 'image/png' };
  const logo = m('logo', { kind: 'image', local: loc, thumb: 'data:image/png;base64,xx', tags: ['x'], fav: true, folder: 'f' });
  assert.equal(canBeCommon(m('none')), false);
  let list = addCommon([], logo);
  assert.equal(list.length, 1);
  assert.equal(list[0].url, undefined);
  assert.equal(list[0].tags, undefined);
  assert.equal(addCommon(list, logo).length, 1);
  assert.equal(addCommon(list, m('none')).length, 1);
  assert.ok(isCommon(list, 'logo'));
  assert.equal(removeCommon(list, 'logo').length, 0);
  assert.equal(fromEntry(list[0]).url, 'local:logo');
  const back = parseCommon(JSON.stringify([...list, { id: '../x', name: 'bad', kind: 'video', duration: 1, local: loc }, { id: 'ok', name: 'n', kind: 'video', duration: 1, local: loc, thumb: 'http://evil' }, null]));
  assert.deepEqual(back.map((e) => e.id), ['logo', 'ok']);
  assert.equal(back[1].thumb, undefined);
  assert.deepEqual(parseCommon('不是 json'), []);
  assert.deepEqual(parseCommon(null), []);
  let many = [];
  for (let i = 0; i < MAX_COMMON + 5; i++) many = addCommon(many, m('m' + i, { local: { ...loc, fileName: `f${i}.png` } }));
  assert.equal(many.length, MAX_COMMON);
});
