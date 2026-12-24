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

import { autoSfxList, cleanAutoSettings, cleanSfxAdd, DEFAULT_AUTO, isTuned, pinAuto, quieterAuto, removeAutoOne, sfxAddPlan, sfxWarnings, swapAutoSfx } from '../src/lib/autoSfx.ts';

const lib2 = [...lib, { ...lib[0], id: 'sfx-swoosh-soft', url: '/music/sfx-swoosh-soft.mp3' }, { ...lib[0], id: 'sfx-boing', url: '/music/sfx-boing.mp3' }];
const cap = (id, start, end, text) => ({ id, start, end, text });
const base2 = () => ({ media: [], audio: [], stickers: [{ id: 's1', stickerId: 'a', start: 20, end: 22 }], clips: [], captions: [cap('c1', 0, 4, '大家好今天要來開箱'), cap('c2', 2, 8, '第二句太近'), cap('c3', 10, 14, '這是第三句話')] });

test('字幕與重點特寫也能配；字幕太近的只配一個；轉場優先於字幕', () => {
  const d = base2();
  const r = applyAutoSfx(d, lib2, { transitions: true, stickers: false, captions: true, highlights: true }, [{ time: 10.1, type: 'slideLeft' }], { highlights: [30] });
  const auto = r.data.audio.filter((a) => a.role === 'auto');
  const kinds = autoSfxList(r.data).map((x) => x.kind);
  assert.deepEqual(kinds, ['字幕', '轉場', '重點特寫']);
  // c1 配（0 秒）、c2 太近略過、c3(10) 被 9.95 的轉場搶走
  assert.equal(auto.length, 3);
  assert.ok(auto.every((a) => a.auto && a.auto.vol0 === a.volume));
});

test('講話中的音效自動小聲，不講話維持原音量；可關閉', () => {
  const d = base2();
  const r = applyAutoSfx(d, lib2, { transitions: true, stickers: false }, [{ time: 2, type: 'glitch' }, { time: 17, type: 'glitch' }], { volume: 0.8 });
  const [a, b] = autoSfxList(r.data).map((x) => x.volume);
  assert.equal(a, 0.52);
  assert.equal(b, 0.8);
  const off = applyAutoSfx(d, lib2, { transitions: true, stickers: false }, [{ time: 2, type: 'glitch' }], { volume: 0.8, duck: false });
  assert.equal(autoSfxList(off.data)[0].volume, 0.8);
});

test('每種轉場可指定音效、可調提前量', () => {
  const r = applyAutoSfx(base2(), lib2, { transitions: true, stickers: false }, [{ time: 17, type: 'slideLeft' }], { map: { slideLeft: 'sfx-pop' }, lead: 0.4 });
  const a = r.data.audio[0];
  assert.equal(r.data.media.find((m) => m.id === a.mediaId).url, '/music/sfx-pop.mp3');
  assert.equal(+a.start.toFixed(2), 16.6);
  assert.equal(sfxIdForTransition('slideLeft', { slideLeft: 'sfx-pop' }), 'sfx-pop');
  assert.equal(sfxIdForTransition('glitch', { slideLeft: 'sfx-pop' }), 'sfx-glitch');
});

test('重配時手動調過、換過或釘住的留下，沒動的才重配', () => {
  const j = [{ time: 17, type: 'slideLeft' }, { time: 40, type: 'glitch' }];
  let r = applyAutoSfx(base2(), lib2, { transitions: true, stickers: false }, j);
  const [first, second] = r.data.audio;
  assert.equal(isTuned(first), false);
  // 把第一個挪位置（手動調過）、第二個不動
  const moved = { ...r.data, audio: r.data.audio.map((a) => (a.id === first.id ? { ...a, start: a.start + 0.3 } : a)) };
  assert.equal(isTuned(moved.audio[0]), true);
  const again = applyAutoSfx(moved, lib2, { transitions: true, stickers: false }, j);
  assert.equal(again.kept, 1);
  assert.ok(again.data.audio.some((a) => a.id === first.id));
  assert.ok(!again.data.audio.some((a) => a.id === second.id));
  assert.equal(again.data.audio.filter((a) => a.role === 'auto').length, 2); // 保留的 + 重配的 40 秒那個，16.85 附近不重複
  const pinned = pinAuto(r.data, second.id, true);
  assert.equal(isTuned(pinned.audio[1]), true);
  assert.equal(applyAutoSfx(pinned, lib2, { transitions: true, stickers: false }, []).kept, 1);
});

test('單獨刪、換音效（換了就算手動，重配保留）', () => {
  const r = applyAutoSfx(base2(), lib2, { transitions: true, stickers: false }, [{ time: 17, type: 'slideLeft' }, { time: 40, type: 'glitch' }]);
  const [a, b] = r.data.audio;
  assert.equal(removeAutoOne(r.data, a.id).audio.length, 1);
  const sw = swapAutoSfx(r.data, b.id, lib2.find((x) => x.id === 'sfx-boing'));
  const nb = sw.audio.find((x) => x.id === b.id);
  assert.equal(sw.media.find((m) => m.id === nb.mediaId).url, '/music/sfx-boing.mp3');
  assert.equal(nb.start, b.start);
  assert.equal(isTuned(nb), true);
  assert.equal(swapAutoSfx(r.data, 'nope', lib2[0]), r.data);
});

test('用量提醒：太密、跟配樂一樣大聲；一鍵調小不動手動調過的', () => {
  const mk = (id, start, vol, extra = {}) => ({ id, mediaId: 'x', start, in: 0, out: 1, volume: vol, role: 'auto', auto: { kind: 'sticker', label: '', start0: start, vol0: vol }, ...extra });
  const d = { audio: [{ id: 'm', mediaId: 'mm', start: 0, in: 0, out: 60, volume: 0.5 }, mk('a', 1, 0.7), mk('b', 1.5, 0.7), mk('c', 2, 0.7), mk('d', 2.5, 0.7), mk('e', 30, 0.3), mk('t', 40, 0.9, { auto: { kind: 'sticker', label: '', start0: 41, vol0: 0.9 } })] };
  const isMusic = (a) => a.id === 'm';
  const w = sfxWarnings(d, isMusic);
  assert.equal(w.dense, 1);
  assert.equal(w.loud, 5); // a b c d t 都 ≥ 0.5；e 0.3 不算
  assert.equal(w.texts.length, 2);
  const q = quieterAuto(d, 0.5);
  assert.equal(q.audio.find((x) => x.id === 'a').volume, 0.35);
  assert.equal(q.audio.find((x) => x.id === 'a').auto.vol0, 0.35);
  assert.equal(isTuned(q.audio.find((x) => x.id === 'a')), false);
  assert.equal(q.audio.find((x) => x.id === 't').volume, 0.9); // 手動調過的不動
  assert.equal(sfxWarnings({ audio: [] }, isMusic).texts.length, 0);
});

test('設定與單個加入選項：壞值換預設；講話中加入會小聲、可提前', () => {
  assert.deepEqual(cleanAutoSettings(null), DEFAULT_AUTO);
  const c = cleanAutoSettings({ transitions: 'x', captions: true, volume: 9, lead: -1, map: { slideLeft: 'sfx-pop', bad: '../x', 'a b': 'sfx-x', zoom: 5 }, evil: 1 });
  assert.deepEqual([c.transitions, c.captions, c.volume, c.lead, c.map], [true, true, 1, 0, { slideLeft: 'sfx-pop' }]);
  assert.deepEqual(cleanSfxAdd(undefined), { volMode: 'auto', volume: 0.8, lead: 0 });
  const d = { captions: [cap('c', 0, 4, 'x')] };
  assert.deepEqual(sfxAddPlan({ volMode: 'auto', volume: 0.8, lead: 0.2 }, d, 2), { volume: 0.65, start: 1.8 });
  assert.deepEqual(sfxAddPlan({ volMode: 'auto', volume: 0.8, lead: 0.2 }, d, 9), { volume: 1, start: 8.8 });
  assert.deepEqual(sfxAddPlan({ volMode: 'custom', volume: 0.3, lead: 0.5 }, d, 0.2), { volume: 0.3, start: 0 });
});
