// 使用教學的清單和圖片、影片檔要對得起來
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { items } = JSON.parse(readFileSync(new URL('src/lib/tutorialSteps.json', root), 'utf8'));
const dir = new URL('public/tutorial/', root);

test('每個功能都有說明和位置圖，會操作的還有影片', () => {
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  for (const item of items) {
    for (const key of ['group', 'title', 'where', 'how', 'result']) assert.ok(item[key], `${item.id} 缺 ${key}`);
    assert.ok(existsSync(new URL(`${item.id}.webp`, dir)), `${item.id} 缺圖`);
    assert.equal(existsSync(new URL(`${item.id}.mp4`, dir)), !item.locationOnly, `${item.id} 影片`);
  }
});

test('教學頁有每一組功能，資料夾沒有多餘的舊檔', () => {
  const page = readFileSync(new URL('src/pages/Tutorial.tsx', root), 'utf8');
  for (const group of new Set(items.map((i) => i.group))) assert.match(page, new RegExp(`id: '${group}'`));
  const ids = new Set(items.map((i) => i.id));
  for (const file of readdirSync(dir)) assert.ok(ids.has(file.replace(/\.(webp|mp4)$/, '')), `多餘的檔案 ${file}`);
});
