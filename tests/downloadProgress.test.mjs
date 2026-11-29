import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/downloadProgress.ts', import.meta.url), 'utf8'));
const { createDownloadTracker } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const progress = (file, loaded, total) => ({ status: 'progress', file, loaded, total });
const ENC = 'onnx/encoder_model.onnx';
const DEC = 'onnx/decoder_model_merged_q4.onnx';

test('小設定檔下載完不算進度', () => {
  const t = createDownloadTracker();
  assert.equal(t(progress('config.json', 2000, 2000)), 0);
  assert.equal(t(progress('tokenizer.json', 5000, 5000)), 0);
});

test('事先知道所有權重檔大小時，一個下載完不會顯示 100%', () => {
  const t = createDownloadTracker();
  t({ status: 'progress_total', files: { 'config.json': { loaded: 1, total: 1 }, [ENC]: { loaded: 0, total: 30 }, [DEC]: { loaded: 0, total: 70 } } });
  assert.equal(t(progress(ENC, 30, 30)), 30);
  assert.equal(t(progress(DEC, 35, 70)), 65);
});

test('有權重檔剛開始、大小未知時先不往上跳', () => {
  const t = createDownloadTracker();
  t({ status: 'initiate', file: ENC });
  t({ status: 'initiate', file: DEC });
  assert.equal(t(progress(ENC, 30, 30)), 0);
  assert.equal(t(progress(DEC, 0, 70)), 30);
});

test('全部下載完最多 99%，數字只增不減', () => {
  const t = createDownloadTracker();
  t(progress(ENC, 30, 30));
  assert.equal(t(progress(DEC, 70, 70)), 99);
  assert.equal(t(progress('onnx/extra.onnx_data', 0, 100)), 99);
});
