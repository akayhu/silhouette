import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanData, pack, projectFileName, unpack } from '../src/lib/projectFileCore.ts';

const data = (media = []) => ({ aspect: '9:16', media, clips: [], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 3 });
const local = { id: 'a-1', name: '片段', kind: 'video', url: 'local:a-1', duration: 3, local: { fileName: 'a.mp4', size: 5, type: 'video/mp4' } };
const manifest = () => ({
  version: 1,
  name: '週末 vlog',
  thumbnail: 'data:image/png;base64,AA==',
  data: data([local]),
  files: [{ id: 'a-1', name: 'a.mp4', type: 'video/mp4', size: 5 }],
  fonts: [{ family: '自訂 手寫', label: '手寫', size: 3 }],
});

test('打包再讀回來，內容和檔案一樣', async () => {
  const out = await unpack(pack(manifest(), [new Blob(['hello']), new Blob(['abc'])]));
  assert.equal(out.manifest.name, '週末 vlog');
  assert.equal(out.manifest.data.media[0].url, 'local:a-1');
  assert.equal(await out.files[0].text(), 'hello');
  assert.equal(out.files[0].type, 'video/mp4');
  assert.equal(await out.fonts[0].text(), 'abc');
});

test('不是專案檔、下載不完整、多了資料都會拒絕', async () => {
  const good = pack(manifest(), [new Blob(['hello']), new Blob(['abc'])]);
  await assert.rejects(unpack(new Blob(['這是一般的影片檔'])), /不是片刻剪趣/);
  await assert.rejects(unpack(good.slice(0, good.size - 2)), /大小不符/);
  await assert.rejects(unpack(new Blob([good, 'x'])), /大小不符/);
  await assert.rejects(unpack(good.slice(0, 20)), /損壞/);
});

test('外部網址和奇怪的素材 id 不會被帶進來', () => {
  const cleaned = cleanData(
    data([
      { id: 'x', url: 'https://example.com/track.png', thumb: 'https://example.com/t.png' },
      { id: 'y', url: '/uploads/someone/else.mp4' },
      { id: 'm', url: '/music/sunny.mp3' },
      { id: 'n', url: '/music/../api/auth/export-data' },
      { id: 'l', url: 'https://example.com/a', local: {} },
    ]),
  );
  assert.deepEqual(cleaned.media.map((m) => m.url), ['', '', '/music/sunny.mp3', '', 'local:l']);
  assert.equal(cleaned.media[0].thumb, undefined);
  assert.throws(() => cleanData(data([{ id: '../x', url: '' }])), /不完整/);
  assert.throws(() => cleanData({ aspect: '9:16' }), /不完整/);
});

test('檔名去掉不能用的字元', () => {
  assert.equal(projectFileName('a/b:c?'), 'abc.pianke');
  assert.equal(projectFileName('///'), '專案.pianke');
});
