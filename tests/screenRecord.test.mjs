import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pickRecordingMime, recordingExt, recordingName } from '../src/lib/screenRecord.ts';

test('選格式：優先 MP4，沒有才用 WebM，都不支援回傳 null', () => {
  assert.equal(pickRecordingMime(() => true), 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');
  assert.equal(pickRecordingMime((m) => m.startsWith('video/webm')), 'video/webm;codecs=vp9,opus');
  assert.equal(pickRecordingMime((m) => m === 'video/webm'), 'video/webm');
  assert.equal(pickRecordingMime(() => false), null);
});

test('副檔名與檔名', () => {
  assert.equal(recordingExt('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(recordingExt('video/webm;codecs=vp9'), 'webm');
  assert.equal(recordingName('screen', new Date(2026, 11, 3, 9, 5), 'video/webm'), '螢幕錄影 20261203-0905.webm');
  assert.equal(recordingName('camera', new Date(2026, 0, 31, 23, 59), 'video/mp4'), '鏡頭錄影 20260131-2359.mp4');
});

test('時間顯示', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65.9), '1:05');
  assert.equal(clock(600), '10:00');
});
