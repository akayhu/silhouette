import test from 'node:test';
import assert from 'node:assert/strict';
import { groupClips, groupRuns, moveGroup, regroupCopies, renameGroup, runOf, scaleSpeed, ungroup, wholeRun } from '../src/lib/clipGroup.ts';

const clip = (id, extra = {}) => ({ id, mediaId: 'm', in: 0, out: 4, speed: 1, volume: 1, ...extra });
const data = (clips) => ({ aspect: '9:16', media: [], clips, audio: [], captions: [], stickers: [], overlays: [], markers: [], duration: 0 });

test('組成複合片段：只能相鄰、至少兩段，名稱自動編號', () => {
  const d = data(['a', 'b', 'c', 'd'].map((i) => clip(i)));
  assert.match(groupClips(d, ['a']).error, /至少/);
  assert.match(groupClips(d, ['a', 'c']).error, /相鄰/);
  const r = groupClips(d, ['b', 'c']);
  assert.ok(!r.error && r.id);
  assert.deepEqual(r.data.clips.map((c) => c.group === r.id), [false, true, true, false]);
  assert.equal(r.data.groupNames[r.id], '複合片段 1');
  // 再組第二組，名稱往下編
  const r2 = groupClips(r.data, ['c', 'd']);
  assert.ok(r2.id);
  assert.equal(r2.data.groupNames[r2.id], '複合片段 2');
});

test('一組＝連續且 group 相同；單獨一段或被隔開都不算', () => {
  const clips = [clip('a', { group: 'g' }), clip('b', { group: 'g' }), clip('c'), clip('d', { group: 'g' }), clip('e', { group: 'h' })];
  const runs = groupRuns(clips);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].ids, ['a', 'b']);
  assert.equal(runOf(clips, 'b').id, 'g');
  assert.equal(runOf(clips, 'd'), null);
  assert.ok(wholeRun(clips, ['b', 'a']));
  assert.equal(wholeRun(clips, ['a']), null);
});

test('整組移動：成員保持相對順序，to 是排在它前面的其他片段數', () => {
  const d = data([clip('a'), clip('b', { group: 'g' }), clip('c', { group: 'g' }), clip('d'), clip('e')]);
  assert.deepEqual(moveGroup(d, ['b', 'c'], 0).clips.map((c) => c.id), ['b', 'c', 'a', 'd', 'e']);
  assert.deepEqual(moveGroup(d, ['b', 'c'], 3).clips.map((c) => c.id), ['a', 'd', 'e', 'b', 'c']);
  assert.deepEqual(moveGroup(d, ['b', 'c'], 99).clips.map((c) => c.id), ['a', 'd', 'e', 'b', 'c']);
  assert.equal(moveGroup(d, ['b', 'c'], 1), d);
});

test('整組變速：乘上倍率並限制範圍，曲線變速的片段不動', () => {
  const d = data([clip('a', { speed: 1 }), clip('b', { speed: 2 }), clip('c', { speed: 1, curve: { id: 'x', speed: 1, preset: 'p' } }), clip('d', { speed: 12 })]);
  const out = scaleSpeed(d, ['a', 'b', 'c', 'd'], 2).clips.map((c) => c.speed);
  assert.deepEqual(out, [2, 4, 1, 16]);
  assert.equal(scaleSpeed(data([clip('a', { speed: 0.3 })]), ['a'], 0.5).clips[0].speed, 0.25);
});

test('解散、改名；沒人用的名稱會清掉', () => {
  const g = groupClips(data([clip('a'), clip('b')]), ['a', 'b']);
  const renamed = renameGroup(g.data, g.id, '  開場  ');
  assert.equal(renamed.groupNames[g.id], '開場');
  assert.equal(renameGroup(g.data, g.id, '   ').groupNames[g.id], '複合片段');
  const gone = ungroup(renamed, g.id);
  assert.ok(gone.clips.every((c) => c.group === undefined));
  assert.equal(gone.groupNames, undefined);
});

test('複製出來的組換新 id，不會和原本那組併在一起', () => {
  const copies = [clip('a2', { group: 'g' }), clip('b2', { group: 'g' }), clip('c2')];
  const { clips, names } = regroupCopies(copies, { g: '開場' });
  assert.notEqual(clips[0].group, 'g');
  assert.equal(clips[0].group, clips[1].group);
  assert.equal(clips[2].group, undefined);
  assert.equal(names[clips[0].group], '開場');
});
