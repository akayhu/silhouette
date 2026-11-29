import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { createHash } from 'node:crypto';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/cutoutMask.ts', import.meta.url), 'utf8'));
const { toInput, toAlpha } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('像素轉模型輸入：RGB 分開排列、忽略透明度', () => {
  const input = toInput([255, 0, 51, 9, 0, 255, 102, 9, 0, 0, 0, 9, 255, 255, 255, 9], 2);
  assert.deepEqual([...input].map((v) => Math.round(v * 10) / 10), [1, 0, 0, 1, 0, 1, 0, 1, 0.2, 0.4, 0, 1]);
});

test('遮罩轉透明度：低值歸零、高值拉滿、中間漸層', () => {
  const alpha = toAlpha([0, 0.2, 0.3, 0.525, 0.75, 1]);
  assert.deepEqual([3, 7, 11, 19, 23].map((i) => alpha[i]), [0, 0, 0, 255, 255]);
  assert.ok(alpha[15] > 100 && alpha[15] < 160);
});

test('收錄的模型檔沒有被改動', async () => {
  const bytes = await readFile(new URL('../public/models/selfie-segmentation.onnx', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '3241ac4ad8aa35bdaf33946776db29f7c283a413aa0b0dacb9483594b4531aad');
});
