import test from 'node:test';
import assert from 'node:assert/strict';
import { holdPeak, isClipping, meterFill, overlapsZone, parsePreviewPrefs, peakToDb, screenshotName, stepFrame, validBg, validPlatform, zoneRects } from '../src/lib/previewView.ts';

test('安全區：只有直式選了平台才有遮蓋區，且都在畫面內', () => {
  assert.deepEqual(zoneRects('generic', '9:16'), []);
  assert.deepEqual(zoneRects('tiktok', '16:9'), []);
  for (const p of ['tiktok', 'reels', 'shorts']) {
    const r = zoneRects(p, '9:16');
    assert.equal(r.length, 3);
    for (const z of r) assert.ok(z.x >= 0 && z.y >= 0 && z.x + z.w <= 1.0001 && z.y + z.h <= 1.0001, `${p} ${z.label}`);
  }
});

test('字幕框有沒有被平台介面蓋到', () => {
  const r = zoneRects('tiktok', '9:16');
  assert.equal(overlapsZone(r, 0.5, 0.5, 0.6, 0.08), null);
  assert.equal(overlapsZone(r, 0.5, 0.9, 0.6, 0.08).label, '標題與音樂');
  assert.equal(overlapsZone(r, 0.5, 0.03, 0.4, 0.04).label, '頂部頻道列');
  assert.equal(overlapsZone(r, 0.9, 0.6, 0.1, 0.05).label, '右側按鈕');
});

test('音量表：dB、條長、爆音、峰值保持', () => {
  assert.equal(peakToDb(1), 0);
  assert.ok(Math.abs(peakToDb(0.5) - -6.02) < 0.01);
  assert.equal(peakToDb(0), -Infinity);
  assert.equal(meterFill(0), 1);
  assert.equal(meterFill(-60), 0);
  assert.equal(meterFill(-30), 0.5);
  assert.equal(meterFill(-Infinity), 0);
  assert.equal(meterFill(6), 1);
  assert.equal(isClipping(0.995), true);
  assert.equal(isClipping(0.8), false);
  assert.ok(Math.abs(holdPeak(0.9, 0.2, 0.5) - 0.6) < 1e-9);
  assert.equal(holdPeak(0.3, 0.7, 0.1), 0.7);
  assert.equal(holdPeak(0.1, 0, 5), 0);
});

test('逐格：貼齊格線、夾在範圍內', () => {
  assert.ok(Math.abs(stepFrame(1.01, 1, 30, 10) - 31 / 30) < 1e-9);
  assert.ok(Math.abs(stepFrame(1, -1, 30, 10) - 29 / 30) < 1e-9);
  assert.equal(stepFrame(0, -1, 30, 10), 0);
  assert.equal(stepFrame(10, 1, 30, 10), 10);
});

test('截圖檔名：去掉不能用的字元', () => {
  assert.equal(screenshotName('我的 影片/1', 75.5), '我的-影片-1-01m15.50s.png');
  assert.equal(screenshotName('', 3), '預覽-00m03.00s.png');
});

test('偏好：壞資料回預設、不認得的值回預設', () => {
  assert.deepEqual(parsePreviewPrefs(null), { platform: 'generic', bg: 'default', meter: false });
  assert.deepEqual(parsePreviewPrefs('壞掉'), { platform: 'generic', bg: 'default', meter: false });
  assert.deepEqual(parsePreviewPrefs('{"platform":"reels","bg":"gray","meter":true}'), { platform: 'reels', bg: 'gray', meter: true });
  assert.equal(validPlatform('x'), 'generic');
  assert.equal(validBg('x'), 'default');
});
