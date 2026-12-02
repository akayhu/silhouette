import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const compile = async (f) => stripTypeScriptTypes(await readFile(new URL('../src/lib/' + f, import.meta.url), 'utf8'));
const url = (c) => 'data:text/javascript;base64,' + Buffer.from(c).toString('base64');
const viz = url(await compile('visualizer.ts'));
const { PROJECT_TEMPLATES, applyTemplate } = await import(url((await compile('projectTemplates.ts')).replace("from './visualizer'", `from '${viz}'`)));

const blank = (aspect = '9:16') => ({ aspect, media: [], clips: [], audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 0 });

test('範本：id 不重複，第一個是空白，其餘都帶背景和音樂波形', () => {
  const ids = PROJECT_TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(PROJECT_TEMPLATES[0].id, 'blank');
  assert.equal(PROJECT_TEMPLATES[0].start, undefined);
  for (const t of PROJECT_TEMPLATES.slice(1)) {
    const d = applyTemplate(blank(), t, t.aspect);
    assert.ok(d.backdrop, t.id);
    assert.equal(d.stickers.length, 1, t.id);
    assert.ok(d.stickers[0].viz && d.stickers[0].end > d.stickers[0].start, t.id);
    assert.equal(d.aspect, t.aspect);
  }
});

test('套用範本：空白專案原樣回傳；使用者改過比例就用改過的比例，其他欄位不被洗掉', () => {
  const base = blank();
  assert.equal(applyTemplate(base, PROJECT_TEMPLATES[0], '9:16'), base);
  assert.equal(applyTemplate(base, undefined, '9:16'), base);
  const music = PROJECT_TEMPLATES.find((t) => t.id === 'music');
  const d = applyTemplate({ ...base, markers: [{ id: 'm', time: 1 }] }, music, '16:9');
  assert.equal(d.aspect, '16:9');
  assert.equal(d.markers.length, 1);
  assert.deepEqual(d.clips, []);
});
