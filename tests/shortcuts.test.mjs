import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, actionFor, codeName, comboFromEvent, comboKeys, comboOf, findConflict, sanitizeOverrides } from '../src/lib/shortcuts.ts';

const ev = (code, o = {}) => ({ code, metaKey: false, ctrlKey: false, shiftKey: false, ...o });

test('預設快捷鍵和以前一樣：空白鍵、K 播放，⌘B 分割，Q／W 裁剪，M 標記', () => {
  assert.equal(actionFor(ev('Space'), {}), 'play');
  assert.equal(actionFor(ev('KeyK'), {}), 'play2');
  assert.equal(actionFor(ev('KeyB', { metaKey: true }), {}), 'split');
  assert.equal(actionFor(ev('KeyB', { ctrlKey: true }), {}), 'split');
  assert.equal(actionFor(ev('KeyQ'), {}), 'trimLeft');
  assert.equal(actionFor(ev('KeyW'), {}), 'trimRight');
  assert.equal(actionFor(ev('KeyM'), {}), 'marker');
  assert.equal(actionFor(ev('KeyD', { metaKey: true }), {}), 'duplicate');
  // 沒按 ⌘ 的 B 不是分割；固定功能的鍵不屬於可自訂的功能
  assert.equal(actionFor(ev('KeyB'), {}), null);
  assert.equal(actionFor(ev('KeyZ', { metaKey: true }), {}), null);
  assert.equal(actionFor(ev('Delete'), {}), null);
});

test('J／L：有沒有按 Shift 都算，由程式決定退 1 秒或 5 秒；組成和解散靠 Shift 區分', () => {
  assert.equal(actionFor(ev('KeyJ'), {}), 'back');
  assert.equal(actionFor(ev('KeyJ', { shiftKey: true }), {}), 'back');
  assert.equal(actionFor(ev('KeyL', { shiftKey: true }), {}), 'forward');
  assert.equal(actionFor(ev('KeyG', { metaKey: true }), {}), 'group');
  assert.equal(actionFor(ev('KeyG', { metaKey: true, shiftKey: true }), {}), 'ungroup');
  assert.equal(actionFor(ev('KeyI'), {}), 'setIn');
  assert.equal(actionFor(ev('KeyO'), {}), 'setOut');
});

test('自訂後：新的鍵生效、原本的鍵不再觸發', () => {
  const overrides = { marker: { code: 'KeyN' }, split: { code: 'KeyS', mod: true, shift: true } };
  assert.equal(actionFor(ev('KeyN'), overrides), 'marker');
  assert.equal(actionFor(ev('KeyM'), overrides), null);
  assert.equal(actionFor(ev('KeyS', { metaKey: true, shiftKey: true }), overrides), 'split');
  assert.equal(actionFor(ev('KeyS', { metaKey: true }), overrides), null);
  assert.deepEqual(comboOf('trimLeft', overrides), { code: 'KeyQ' });
});

test('按鍵轉換：只按修飾鍵還在等，其他轉成設定', () => {
  assert.equal(comboFromEvent(ev('ShiftLeft', { shiftKey: true })), null);
  assert.equal(comboFromEvent(ev('MetaLeft', { metaKey: true })), null);
  assert.deepEqual(comboFromEvent(ev('KeyX')), { code: 'KeyX' });
  assert.deepEqual(comboFromEvent(ev('KeyX', { ctrlKey: true, shiftKey: true })), { code: 'KeyX', mod: true, shift: true });
});

test('衝突：固定按鍵、其他功能已經用的都不能設；自己原本的鍵可以再設一次', () => {
  assert.match(findConflict('marker', { code: 'KeyZ', mod: true }, {}), /復原/);
  assert.match(findConflict('marker', { code: 'Delete' }, {}), /刪除/);
  assert.match(findConflict('marker', { code: 'KeyQ' }, {}), /向左裁剪/);
  assert.match(findConflict('marker', { code: 'Space' }, {}), /播放/);
  assert.equal(findConflict('marker', { code: 'KeyM' }, {}), null);
  assert.equal(findConflict('marker', { code: 'KeyN' }, {}), null);
  // 預設的所有功能彼此、和固定按鍵之間都沒有衝突
  for (const a of ACTIONS) assert.equal(findConflict(a.id, a.combo, {}), null, a.id);
});

test('顯示名稱', () => {
  assert.equal(codeName('KeyQ'), 'Q');
  assert.equal(codeName('Digit5'), '5');
  assert.equal(codeName('Space'), 'Space');
  assert.equal(codeName('ArrowLeft'), '←');
  assert.deepEqual(comboKeys({ code: 'KeyG', mod: true, shift: true }, '⌘'), ['⌘', 'Shift', 'G']);
});

test('讀回儲存的設定：壞資料、不認得的功能、互相衝突的都丟掉', () => {
  assert.deepEqual(sanitizeOverrides(null), {});
  assert.deepEqual(sanitizeOverrides('x'), {});
  const out = sanitizeOverrides({ marker: { code: 'KeyN' }, nope: { code: 'KeyA' }, split: { code: 'ShiftLeft' }, trimLeft: { code: 'KeyZ', mod: true }, setIn: { code: 'KeyN' }, back: { code: '<script>' } });
  assert.deepEqual(sanitizeOverrides({ marker: { code: 'KeyN' } }).marker, { code: 'KeyN' });
  assert.equal(out.nope, undefined);
  assert.equal(out.split, undefined);
  assert.equal(out.trimLeft, undefined);
  assert.equal(out.back, undefined);
  // marker 和 setIn 都想用 N：只留一個
  assert.equal([out.marker, out.setIn].filter(Boolean).length, 1);
});
