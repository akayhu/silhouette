import test from 'node:test';
import assert from 'node:assert/strict';
import { nudgeItems, NUDGE_STEP } from '../src/lib/nudge.ts';

const data = () => ({
  captions: [{ id: 'c', start: 0, end: 1, text: 'a', style: { y: 0.8 } }],
  stickers: [{ id: 's', x: 0.5, y: 0.5 }],
  overlays: [{ id: 'o' }, { id: 'o2', transform: { x: 0.1, y: 0, scale: 1, rotation: 0, fit: 'cover' } }],
  clips: [],
});

test('方向鍵微調：字幕、貼紙、疊加各自移動，沒選到的不動', () => {
  const { data: d, count } = nudgeItems(data(), [{ type: 'caption', id: 'c' }, { type: 'sticker', id: 's' }, { type: 'overlay', id: 'o' }], NUDGE_STEP, -NUDGE_STEP);
  assert.equal(count, 3);
  assert.equal(d.captions[0].style.x, 0.505);
  assert.equal(d.captions[0].style.y, 0.795);
  assert.equal(d.stickers[0].x, 0.505);
  assert.equal(d.overlays[0].transform.x, 0.005);
  assert.equal(d.overlays[1].transform.x, 0.1);
});

test('方向鍵微調：選到主軌片段等不能移動的項目就是 0，字幕不會移出畫面', () => {
  const d0 = data();
  assert.equal(nudgeItems(d0, [{ type: 'clip', id: 'x' }], 1, 0).count, 0);
  const far = nudgeItems(d0, [{ type: 'caption', id: 'c' }], 9, 9).data;
  assert.equal(far.captions[0].style.x, 1);
  assert.equal(far.captions[0].style.y, 1);
});
