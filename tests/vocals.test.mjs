import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const load = async (file) => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(await readFile(new URL('../src/lib/' + file, import.meta.url), 'utf8'))).toString('base64'));
const { vocalsCover, vocalsMedia, estimateMinutes } = await load('vocals.ts');
const { encodeWav } = await load('wav.ts');

const media = [{ id: 's', url: 'blob:s' }, { id: 'gone', url: '' }];
const clip = (over = {}) => ({ in: 2, out: 8, vocals: { mediaId: 's', from: 2, to: 8 }, ...over });

test('片段在分離範圍內（裁短、分割後）就用人聲', () => {
  assert.equal(vocalsMedia(clip(), media).id, 's');
  assert.equal(vocalsMedia(clip({ in: 3, out: 5 }), media).id, 's');
});

test('拉長超出範圍、關掉、檔案不在或沒分離過就用原聲', () => {
  assert.equal(vocalsCover(clip({ out: 9 })), false);
  for (const c of [clip({ out: 9 }), clip({ in: 1 }), clip({ vocals: { mediaId: 's', from: 2, to: 8, off: true } }), clip({ vocals: { mediaId: 'gone', from: 2, to: 8 } }), clip({ vocals: undefined })]) {
    assert.equal(vocalsMedia(c, media), undefined);
  }
});

test('預估時間：沒有顯示卡抓比較久，至少 1 分鐘', () => {
  assert.equal(estimateMinutes(5, true), 1);
  assert.equal(estimateMinutes(60, true), 3);
  assert.equal(estimateMinutes(60, false), 6);
});

test('WAV 檔頭和長度正確', async () => {
  const view = new DataView(await encodeWav(Float32Array.of(1, -2), Float32Array.of(0, 0.5), 44100).arrayBuffer());
  assert.equal(view.byteLength, 52);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(48, true), -32767);
});
