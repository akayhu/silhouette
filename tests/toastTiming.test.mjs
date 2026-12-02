import test from 'node:test';
import assert from 'node:assert/strict';
import { toastDuration } from '../src/lib/toastTiming.ts';

test('錯誤提示停留夠久（依字數，6～15 秒），一般訊息 3.6 秒', () => {
  assert.equal(toastDuration('ok', 'success'), 3600);
  assert.equal(toastDuration('一般', 'info'), 3600);
  assert.equal(toastDuration('短', 'error'), 6000);
  assert.ok(toastDuration('匯出失敗：'.repeat(20), 'error') > 6000);
  assert.equal(toastDuration('字'.repeat(500), 'error'), 15000);
});
