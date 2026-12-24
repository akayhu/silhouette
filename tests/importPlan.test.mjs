import test from 'node:test';
import assert from 'node:assert/strict';
import { autoFolder, bytesText, checkSpace, emptyReport, groupErrors, pickConcurrency, runPool, summarizeBatch, validFolderMode } from '../src/lib/importPlan.ts';
import { healthFlags } from '../src/lib/mediaHealth.ts';
import { pickRecordingMime, recordingExt, recordingName } from '../src/lib/screenRecord.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('並行處理：同時不超過上限，結果依原順序', async () => {
  let running = 0, peak = 0;
  const out = await runPool([30, 10, 20, 5, 15], async (ms, i) => { running++; peak = Math.max(peak, running); await sleep(ms); running--; return i; }, { limit: 2 });
  assert.equal(peak, 2);
  assert.deepEqual(out.map((r) => r.value), [0, 1, 2, 3, 4]);
});

test('並行處理：onOrdered 依順序呼叫，後面的先做完也要等前面的', async () => {
  const seen = [];
  await runPool([40, 5, 5], async (ms) => { await sleep(ms); return ms; }, { limit: 3, onOrdered: (i) => seen.push(i) });
  assert.deepEqual(seen, [0, 1, 2]);
});

test('並行處理：一個失敗不影響其他；取消後沒開始的標成略過', async () => {
  const r = await runPool([1, 2, 3], async (n) => { if (n === 2) throw new Error('壞了'); return n; }, { limit: 1 });
  assert.deepEqual(r.map((x) => x.status), ['done', 'failed', 'done']);
  const ac = new AbortController();
  const r2 = await runPool([1, 2, 3, 4], async (n) => { if (n === 2) ac.abort(); await sleep(5); return n; }, { limit: 1, signal: ac.signal });
  assert.deepEqual(r2.map((x) => x.status), ['done', 'done', 'skipped', 'skipped']);
  assert.deepEqual(await runPool([], async () => 1, { limit: 3 }), []);
});

test('同時處理幾個：越大的檔越少', () => {
  assert.equal(pickConcurrency([10e6, 20e6]), 3);
  assert.equal(pickConcurrency([400 * 1024 * 1024]), 2);
  assert.equal(pickConcurrency([2 * 1024 ** 3]), 1);
  assert.equal(pickConcurrency([900 * 1024 * 1024, 900 * 1024 * 1024, 900 * 1024 * 1024, 900 * 1024 * 1024]), 2);
  assert.equal(pickConcurrency([]), 3);
});

test('空間檢查', () => {
  const GB = 1024 ** 3;
  assert.equal(checkSpace(1 * GB, { used: 0, quota: 10 * GB }).ok, true);
  assert.equal(checkSpace(9.9 * GB, { used: 0, quota: 10 * GB }).ok, false);
  assert.equal(checkSpace(1 * GB, { used: 9.5 * GB, quota: 10 * GB }).ok, false);
  assert.equal(checkSpace(5e12, null).ok, true);
  assert.equal(bytesText(1.5 * GB), '1.5 GB');
  assert.equal(bytesText(5 * 1024 * 1024), '5 MB');
  assert.equal(bytesText(2048), '2 KB');
});

test('完成摘要與失敗分組', () => {
  assert.equal(summarizeBatch(emptyReport()), '沒有加入任何檔案');
  const r = { ...emptyReport(), added: 5, reused: 1, failed: [{ name: 'a', message: 'x' }, { name: 'b', message: 'y' }, { name: 'c', message: 'x' }], skipped: 2, bytes: 123 * 1024 * 1024 };
  assert.equal(summarizeBatch(r), '新增 5 個、沿用 1 個、失敗 3 個、略過 2 個（已取消），共 123 MB');
  assert.deepEqual(groupErrors(r.failed), [{ message: 'x', names: ['a', 'c'] }, { message: 'y', names: ['b'] }]);
  const named = groupErrors([{ name: 'a.txt', message: '讀不了「a.txt」。格式不對' }, { name: 'b.txt', message: '讀不了「b.txt」。格式不對' }]);
  assert.equal(named.length, 1);
  assert.deepEqual(named[0].names, ['a.txt', 'b.txt']);
});

test('自動分資料夾', () => {
  const t = new Date(2026, 11, 3, 23, 59).getTime();
  assert.equal(autoFolder('none', { kind: 'video', taken: t }), null);
  assert.equal(autoFolder('date', { kind: 'video', taken: t }), '2026-12-03');
  assert.equal(autoFolder('date', { kind: 'video', added: t }), '2026-12-03');
  assert.equal(autoFolder('date', { kind: 'image' }), '未知日期');
  assert.equal(autoFolder('type', { kind: 'audio' }), '音訊');
  assert.equal(autoFolder('type', { kind: 'image' }), '圖片');
  assert.equal(validFolderMode('x'), 'none');
  assert.equal(validFolderMode('date'), 'date');
});

test('素材體檢', () => {
  const ids = (m, a) => healthFlags(m, a).map((f) => f.id);
  assert.deepEqual(ids({ kind: 'video', width: 1920, height: 1080 }, '16:9'), []);
  assert.deepEqual(ids({ kind: 'video', width: 640, height: 360 }, '16:9'), ['lowres']);
  assert.deepEqual(ids({ kind: 'video', width: 1920, height: 1080 }, '9:16'), ['orientation']);
  assert.deepEqual(ids({ kind: 'image', width: 1080, height: 1920 }, '16:9'), ['orientation']);
  assert.deepEqual(ids({ kind: 'video', width: 1080, height: 1080 }, '9:16'), []);
  assert.deepEqual(ids({ kind: 'video', width: 1080, height: 1920, health: { audio: false, vfr: true } }, '9:16'), ['noaudio', 'vfr']);
  assert.deepEqual(ids({ kind: 'video', width: 1080, height: 1920, health: {} }, '9:16'), []);
  assert.deepEqual(ids({ kind: 'audio' }, '9:16'), []);
  assert.deepEqual(ids({ kind: 'image', width: 1080, height: 1920, health: { audio: false } }, '9:16'), []);
});

test('錄音：格式與檔名', () => {
  assert.equal(pickRecordingMime(() => true, 'audio'), 'audio/mp4;codecs=mp4a.40.2');
  assert.equal(pickRecordingMime((m) => m.startsWith('audio/webm'), 'audio'), 'audio/webm;codecs=opus');
  assert.equal(pickRecordingMime((m) => m.startsWith('video/'), 'audio'), null);
  assert.equal(recordingExt('audio/mp4'), 'm4a');
  assert.equal(recordingExt('audio/webm;codecs=opus'), 'webm');
  assert.equal(recordingName('audio', new Date(2026, 11, 3, 9, 5), 'audio/webm'), '錄音 20261203-0905.webm');
});
