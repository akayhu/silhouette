import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, DEFAULT_MIX, planSummary, setTune } from '../src/lib/mixPlan.ts';
import { addSaved, applySaved, cleanSaved, cleanSettings, MAX_SAVED, removeSaved } from '../src/lib/mixStyles.ts';

const motion = (scores) => ({ dt: 0.5, scores });
const src = (id, o = {}) => ({ id, name: id, duration: 20, taken: null, mode: 'motion', speech: null, motion: motion(Array.from({ length: 40 }, (_, i) => (i >= 10 && i < 20 ? 10 : 1))), quality: { dark: false, blur: false, shaky: false }, sig: null, importance: 0.5, ...o });
const three = [src('a'), src('b', { mode: 'speech', speech: { keeps: [[2, 8]], score: 0.8 } }), src('c', { photo: true, duration: 3, motion: null })];

test('每支自己的速度：總長用放進時間軸後的長度算；改回預設會清掉', () => {
  const base = buildPlan(three, { ...DEFAULT_MIX, dedupe: false, perClip: 6 });
  let st = setTune({}, 'a', { speed: 2 });
  const fast = buildPlan(three, { ...DEFAULT_MIX, dedupe: false, perClip: 6 }, st);
  const a = fast.items.find((i) => i.id === 'a');
  assert.equal(a.outSeconds, a.seconds / 2);
  assert.ok(Math.abs(base.total - fast.total - a.seconds / 2) < 1e-9);
  st = setTune(st, 'a', { speed: 1 });
  assert.deepEqual(st.per, {});
  assert.equal(setTune({}, 'a', { speed: 99 }).per.a.speed, 4);
  assert.equal(setTune({}, 'a', { speed: 0.01 }).per.a.speed, 0.25);
  const t = setTune(setTune({}, 'a', { transition: 'zoom', audio: 'mute' }), 'a', { transition: null });
  assert.deepEqual(t.per.a, { audio: 'mute' });
});

test('挑段原因：說話、動態、照片、手動、對拍、開場收尾', () => {
  const p = buildPlan(three, { ...DEFAULT_MIX, dedupe: false, opening: true, ending: true, beatSec: 1 });
  const by = Object.fromEntries(p.items.map((i) => [i.id, i.reason]));
  assert.match(by.b, /說話/);
  assert.match(by.a, /動態/);
  assert.match(by.c, /照片/);
  assert.ok(p.items.some((i) => /放在開頭/.test(i.reason)));
  assert.ok(p.items.some((i) => /放在結尾/.test(i.reason)));
  assert.ok(p.items.filter((i) => !i.photo).every((i) => /拍點/.test(i.reason)));
  const man = buildPlan(three, { ...DEFAULT_MIX, dedupe: false }, { manual: { a: [1, 4] } });
  assert.match(man.items.find((i) => i.id === 'a').reason, /手動/);
  const owned = buildPlan(three, { ...DEFAULT_MIX, dedupe: false, opening: true }, { order: ['a', 'b', 'c'] });
  assert.ok(owned.items.every((i) => !/放在開頭/.test(i.reason)));
});

test('總覽：轉場數、略過幾支、跟目標差很多、加快提醒', () => {
  const s = { ...DEFAULT_MIX, dedupe: false, transition: 'fade' };
  let st = setTune({}, 'b', { transition: 'none' });
  const plan = buildPlan(three, s, st);
  const sum = planSummary(plan, s);
  assert.equal(sum.transitions, 1); // 3 支 → 2 個接點，其中 1 個設「不加」
  assert.equal(sum.warnings.length, 0);
  const far = planSummary(plan, { ...s, targetSec: 100 });
  assert.match(far.warnings[0], /短了約/);
  const near = planSummary(plan, { ...s, targetSec: Math.round(plan.total) });
  assert.equal(near.warnings.length, 0);
  st = setTune(st, 'a', { speed: 1.5 });
  assert.ok(planSummary(buildPlan(three, s, st), s).warnings.some((w) => /加快/.test(w)));
  const dropped = buildPlan([src('x', { quality: { dark: true, blur: false, shaky: false } }), src('y'), src('z')], { ...DEFAULT_MIX, dropBad: true });
  assert.ok(planSummary(dropped, DEFAULT_MIX).warnings.some((w) => /沒有用到/.test(w)));
});

test('存風格：同名取代、上限、不存目標長度與對拍；套用時保留目前的目標與對拍', () => {
  const mine = { ...DEFAULT_MIX, perClip: 4, pieces: 2, opening: true, transition: 'zoom', targetSec: 60, beatSec: 1.2, seed: 2 };
  let l = addSaved([], ' 旅遊短版 ', mine, 'id1');
  assert.equal(l[0].name, '旅遊短版');
  assert.equal('targetSec' in l[0].s, false);
  l = addSaved(l, '旅遊短版', { ...mine, perClip: 9 }, 'id2');
  assert.equal(l.length, 1);
  assert.equal(l[0].s.perClip, 9);
  for (let i = 0; i < 15; i++) l = addSaved(l, 'n' + i, mine, 'x' + i);
  assert.equal(l.length, MAX_SAVED);
  assert.equal(removeSaved(l, 'x14').length, MAX_SAVED - 1);
  const cur = { ...DEFAULT_MIX, targetSec: 30, beatSec: 0.5 };
  const applied = applySaved(cur, addSaved([], 'k', mine, 'k1')[0]);
  assert.deepEqual([applied.perClip, applied.pieces, applied.transition, applied.targetSec, applied.beatSec, applied.seed], [4, 2, 'zoom', 30, 0.5, 0]);
});

test('讀回來的設定：壞值換成預設、數字夾在範圍內、不認得的欄位丟掉', () => {
  const c = cleanSettings({ perClip: 999, pieces: 7, order: 'hack', opening: 'yes', transition: '<x>', photoSec: -3, evil: 1 }, DEFAULT_MIX);
  assert.deepEqual([c.perClip, c.pieces, c.order, c.opening, c.transition, c.photoSec], [15, DEFAULT_MIX.pieces, DEFAULT_MIX.order, DEFAULT_MIX.opening, DEFAULT_MIX.transition, 0.5]);
  assert.equal('evil' in c, false);
  assert.deepEqual(cleanSaved('壞', DEFAULT_MIX), []);
  const s = cleanSaved([{ id: 'a', name: '好', s: { perClip: 5 } }, { id: 3, name: 'x' }, { id: 'b', name: '  ' }, null], DEFAULT_MIX);
  assert.equal(s.length, 1);
  assert.equal(s[0].s.perClip, 5);
});
