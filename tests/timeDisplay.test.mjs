import test from 'node:test';
import assert from 'node:assert/strict';
import { getTimeMode, setTimeMode, subscribeTimeMode, timecode } from '../src/lib/format.ts';

test('時間碼：時:分:秒:格，30 格一秒', () => {
  assert.equal(timecode(0), '00:00:00:00');
  assert.equal(timecode(12.5), '00:00:12:15');
  assert.equal(timecode(65), '00:01:05:00');
  assert.equal(timecode(3661 + 1 / 30), '01:01:01:01');
  assert.equal(timecode(-3), '00:00:00:00');
  // 59.99 秒四捨五入成 60 秒，格數不會變成 30
  assert.equal(timecode(59.99), '00:01:00:00');
  assert.equal(timecode(1, 24), '00:00:01:00');
  assert.equal(timecode(1.5, 24), '00:00:01:12');
});

test('切換格式會通知訂閱的人；設成一樣的不通知', () => {
  assert.equal(getTimeMode(), 'seconds');
  let n = 0;
  const off = subscribeTimeMode(() => n++);
  setTimeMode('timecode');
  setTimeMode('timecode');
  assert.equal(getTimeMode(), 'timecode');
  assert.equal(n, 1);
  setTimeMode('seconds');
  assert.equal(n, 2);
  off();
  setTimeMode('timecode');
  assert.equal(n, 2);
  setTimeMode('seconds');
});
