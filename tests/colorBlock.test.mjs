import test from 'node:test';
import assert from 'node:assert/strict';
import { blockName, clampSeconds, cleanHex, gradientLine, BLOCK_PRESETS } from '../src/lib/colorBlock.ts';

test('色塊：長度限制、顏色格式、名稱', () => {
  assert.equal(clampSeconds(0), 0.5);
  assert.equal(clampSeconds(999), 60);
  assert.equal(clampSeconds(NaN), 3);
  assert.equal(clampSeconds(2.26), 2.3);
  assert.equal(cleanHex('#ABCDEF', '#000000'), '#abcdef');
  assert.equal(cleanHex('red', '#000000'), '#000000');
  assert.equal(blockName(BLOCK_PRESETS[0].spec), '黑場');
  assert.equal(blockName({ kind: 'solid', color: '#123456', color2: '#123456' }), '色塊 #123456');
});

test('漸層方向：0 度由上往下，90 度由左往右', () => {
  const down = gradientLine(0);
  assert.ok(down.y1 > down.y0 && Math.abs(down.x1 - down.x0) < 1e-9);
  const right = gradientLine(90);
  assert.ok(right.x1 > right.x0 && Math.abs(right.y1 - right.y0) < 1e-9);
});
