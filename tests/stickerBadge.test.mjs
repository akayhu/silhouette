import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLabel, labelSvg, LABEL_SHAPES, LABEL_THEMES, MAX_LABEL, textUnits } from '../src/lib/stickerBadge.ts';
import { faceCounts, faceList, faceWarnings, removeFaces, replaceFaces } from '../src/lib/stickerFace.ts';

test('清理輸入：空白、換行、長度上限', () => {
  assert.equal(cleanLabel('  買一  送一\n'), '買一 送一');
  assert.equal([...cleanLabel('一二三四五六七八九十甲乙丙丁')].length, MAX_LABEL);
  assert.equal(cleanLabel('   '), '');
});

test('字寬估算：全形 1、半形 0.58、空白 0.3', () => {
  assert.equal(textUnits('你好'), 2);
  assert.equal(Math.round(textUnits('ab') * 100), 116);
  assert.equal(textUnits(' '), 0.3);
});

test('每種形狀與配色都畫得出來，文字被跳脫、寬度隨字數變長', () => {
  for (const s of LABEL_SHAPES) for (const t of LABEL_THEMES) {
    const r = labelSvg('開賣', s.id, t.id);
    assert.ok(r && r.svg.startsWith('<svg') && r.svg.includes('開賣') && r.width > 0 && r.height > 0, s.id + t.id);
  }
  assert.equal(labelSvg('', 'pill', 'red'), null);
  assert.equal(labelSvg('<b>&', 'pill', 'red').svg.includes('&lt;b&gt;&amp;'), true);
  assert.ok(labelSvg('今晚八點準時開賣喔', 'pill', 'red').width > labelSvg('開賣', 'pill', 'red').width);
  assert.equal(labelSvg('字', 'pill', 'nope').svg.includes('#e53935'), true);
  assert.ok(labelSvg('字', 'burst', 'blue').height > labelSvg('字', 'pill', 'blue').height);
});

test('標籤清單沿用表情的整理，改用 badge- 前綴', () => {
  const st = (id, sid, start) => ({ id, stickerId: sid, start, end: start + 3, x: 0.5, y: 0.4, scale: 1, rotation: 0, opacity: 1, animation: 'pop' });
  const list = [st('a', 'badge-new', 5), st('b', 'face-smile', 1), st('c', 'badge-sale', 2)];
  assert.deepEqual(faceList(list, 'badge-').map((s) => s.id), ['c', 'a']);
  assert.deepEqual(faceCounts(list, 'badge-'), { 'badge-sale': 1, 'badge-new': 1 });
  const crowd = [0, 1, 2, 3].map((t, i) => st('x' + i, 'badge-' + i, t));
  assert.match(faceWarnings(crowd, (x) => x, 'badge-', '標籤')[0], /擠了 4 個以上標籤/);
  assert.equal(replaceFaces(list, new Set(['a', 'b']), 'badge-hot', 'badge-').changed, 1);
  assert.equal(removeFaces(list, new Set(['a', 'b']), 'badge-').removed, 1);
});
