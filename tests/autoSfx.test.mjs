import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAutoSfx, removeAutoSfx, sfxIdForTransition } from '../src/lib/autoSfx.ts';

const lib = ['sfx-swipe', 'sfx-glitch', 'sfx-pop', 'sfx-whoosh'].map((id) => ({ id, title: id, category: 'sfx', mood: '', bpm: null, desc: '', duration: 1, url: `/music/${id}.mp3`, peaks: [] }));
const data = () => ({ media: [], audio: [{ id: 'keep', mediaId: 'x', start: 0, in: 0, out: 1, volume: 1 }], stickers: [{ id: 's1', stickerId: 'a', start: 5, end: 7 }, { id: 'e1', stickerId: 'b', effect: {}, start: 5.1, end: 7 }], clips: [] });

test('轉場對應音效，沒對應到的用預設', () => {
  assert.equal(sfxIdForTransition('slideLeft'), 'sfx-swipe');
  assert.equal(sfxIdForTransition('glitch'), 'sfx-glitch');
  assert.equal(sfxIdForTransition('nope'), 'sfx-whoosh');
});

test('自動音效：轉場與貼紙各配一個、特效貼紙不配、太近的只留一個、重按不會越疊越多', () => {
  const j = [{ time: 3, type: 'slideLeft' }, { time: 3.2, type: 'glitch' }, { time: 9, type: 'glitch' }];
  const r = applyAutoSfx(data(), lib, { transitions: true, stickers: true }, j);
  const auto = r.data.audio.filter((a) => a.role === 'auto');
  // 3 秒的轉場、貼紙 5 秒、9 秒的轉場；3.2 太近被略過；效果貼紙略過
  assert.equal(r.added, 3);
  assert.deepEqual(auto.map((a) => +a.start.toFixed(2)), [2.85, 5, 8.85]);
  assert.ok(r.data.audio.some((a) => a.id === 'keep'));
  assert.equal(r.data.media.length, 3);
  const again = applyAutoSfx(r.data, lib, { transitions: true, stickers: false }, j);
  assert.equal(again.data.audio.filter((a) => a.role === 'auto').length, 2);
  assert.equal(removeAutoSfx(again.data).audio.length, 1);
});
