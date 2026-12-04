import test from 'node:test';
import assert from 'node:assert/strict';
import { energyEnvelope, findSections, snapToBar, shortenPlan, splitByRanges, removeSection, chorusPlacement } from '../src/lib/musicStructure.ts';
import { beatFromTaps, halve, double, nudge, snapJunctions } from '../src/lib/beatTune.ts';
import { ambience, noiseFloor, noiseAt, rmsOf, declip, windCut, envelopeOf, findOffset, swellEnvelope, orderBySpeed, joinTracks, makeLoopable } from '../src/lib/audioPro.ts';
import { profileOf, targetFor, rankByVisual } from '../src/lib/visualRecommend.ts';

test('結構：前奏低、副歌高、尾奏低，邊界落在小節線', () => {
  const beat = { bpm: 120, offset: 0 };
  // 0.5 秒一格：0-16s 小聲、16-40s 中、40-64s 大、64-80s 中、80-96s 小
  const lv = (t) => (t < 16 ? 0.2 : t < 40 ? 0.5 : t < 64 ? 1 : t < 80 ? 0.5 : 0.2);
  const env = Array.from({ length: 192 }, (_, i) => lv(i * 0.5));
  const s = findSections(env, 0.5, beat);
  assert.ok(s.length >= 4, JSON.stringify(s));
  assert.equal(s[0].label, '前奏');
  assert.equal(s[s.length - 1].label, '尾奏');
  assert.ok(s.some((x) => x.label === '副歌' && x.start >= 36 && x.end <= 68));
  assert.ok(s.slice(1).every((x) => Math.abs(x.start / 2 - Math.round(x.start / 2)) < 1e-6), '小節（2 秒）');
  assert.deepEqual(findSections([1, 1, 1], 0.5), []);
  assert.equal(snapToBar(5.1, beat), 6);
  assert.equal(energyEnvelope(new Float32Array(44100).fill(0.5), 44100, 0.5).length, 2);
});

test('縮短：兩端落在小節線、保留結尾、總長接近目標', () => {
  const beat = { bpm: 120, offset: 0.3 };
  const p = shortenPlan(120, 60, beat);
  assert.equal(p.ranges.length, 2);
  assert.equal(p.ranges[1][1], 120);
  assert.ok(p.total <= 62 && p.total >= 54, String(p.total));
  const bar = 2;
  assert.ok(Math.abs((p.ranges[0][1] - 0.3) / bar - Math.round((p.ranges[0][1] - 0.3) / bar)) < 1e-6);
  assert.ok(Math.abs((p.ranges[1][0] - 0.3) / bar - Math.round((p.ranges[1][0] - 0.3) / bar)) < 1e-6);
  assert.deepEqual(shortenPlan(30, 60).ranges, [[0, 30]]);
  assert.equal(shortenPlan(120, 60).snapped, false);
});

test('切片段、移除段落、副歌對位', () => {
  let n = 0;
  const parts = splitByRanges({ id: 'a', start: 5, in: 0, out: 100, speed: 1, fadeIn: 1, fadeOut: 2 }, [[0, 30], [50, 100]], () => 'n' + ++n);
  assert.deepEqual(parts.map((p) => [p.id, p.start, p.in, p.out]), [['a', 5, 0, 30], ['n1', 35, 50, 100]]);
  assert.equal(parts[0].fadeIn, 1);
  assert.equal(parts[0].fadeOut, 0.08);
  assert.equal(parts[1].fadeIn, 0.08);
  assert.equal(parts[1].fadeOut, 2);
  assert.deepEqual(removeSection([0, 100], { start: 30, end: 50 }), [[0, 30], [50, 100]]);
  assert.deepEqual(removeSection([0, 100], { start: 0, end: 20 }), [[20, 100]]);
  assert.deepEqual(chorusPlacement(40, 50), { start: 10, in: 0 });
  assert.deepEqual(chorusPlacement(40, 20), { start: 0, in: 20 });
});

test('節拍校正：敲節拍、半速倍速、微調、吸附剪接點', () => {
  const taps = Array.from({ length: 8 }, (_, i) => 1.1 + i * 0.5 + (i % 2 ? 0.01 : -0.01));
  const b = beatFromTaps(taps);
  assert.ok(Math.abs(b.bpm - 120) < 1, String(b.bpm));
  assert.ok(Math.abs(b.offset - 0.1) < 0.03, String(b.offset));
  assert.equal(beatFromTaps([1, 2, 3]), null);
  assert.equal(halve({ bpm: 120, offset: 0 }).bpm, 60);
  assert.equal(double({ bpm: 80, offset: 0 }).bpm, 160);
  assert.equal(nudge({ bpm: 120, offset: 0.1 }, -0.2).offset, 0.4);
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
  const moves = snapJunctions([{ clipId: 'a', time: 1.1, room: 1, shrink: 1 }, { clipId: 'b', time: 2.35, room: 0, shrink: 1 }, { clipId: 'c', time: 3.2, room: 1, shrink: 1 }], beats, 0.2);
  assert.equal(moves.length, 2);
  assert.ok(Math.abs(moves[0].to - 1) < 1e-9 && Math.abs(moves[0].delta + 0.1) < 1e-9);
  // 前面往前移 0.1，後面的接點也提早 0.1：2.25 → 2.5 需要延伸 0.25 超過上限，不動
  assert.equal(moves.some((m) => m.clipId === 'b'), false);
  assert.equal(moves[1].clipId, 'c');
});

test('環境音：長度、可循環、音量；底噪與雜訊', () => {
  for (const k of ['rain', 'wind', 'cafe', 'room']) {
    const a = ambience(k, 4, 8000);
    assert.equal(a.length, 4 * 8000 + 8000 - 8000);
    assert.ok(a.every((v) => Math.abs(v) <= 0.55), k);
    assert.ok(rmsOf(a) > 0.001, k);
    assert.ok(Math.abs(a[0] - a[a.length - 1]) < 0.2, k);
  }
  assert.deepEqual(ambience('rain', 2, 8000, 5), ambience('rain', 2, 8000, 5));
  const quiet = noiseAt(2, 8000, 0.01);
  assert.ok(Math.abs(rmsOf(quiet) - 0.01) < 0.0005);
  const mixed = new Float32Array(16000).map((_, i) => (i < 8000 ? (i % 2 ? 0.5 : -0.5) : quiet[i - 8000]));
  assert.ok(Math.abs(noiseFloor(mixed, 8000) - 0.01) < 0.004);
  assert.equal(makeLoopable(new Float32Array(1000), 100, 1).length, 900);
});

test('修爆音與風聲', () => {
  const sr = 8000;
  const x = Float32Array.from({ length: sr }, (_, i) => Math.max(-1, Math.min(1, Math.sin((2 * Math.PI * 200 * i) / sr) * 1.6)));
  const r = declip(x);
  assert.ok(r.runs >= 100, String(r.runs));
  const flat = (a) => { let n = 0; for (let i = 1; i < a.length - 1; i++) if (Math.abs(a[i]) > 0.98 && Math.abs(a[i + 1]) > 0.98 && Math.abs(a[i - 1]) > 0.98) n++; return n; };
  assert.ok(flat(r.samples) < flat(x) / 4);
  assert.deepEqual(declip(new Float32Array(100).fill(0.1)).runs, 0);
  // 風：前 2 秒 60Hz 大聲低頻，後 2 秒 800Hz 說話
  const w = Float32Array.from({ length: sr * 4 }, (_, i) => (i < sr * 2 ? Math.sin((2 * Math.PI * 60 * i) / sr) * 0.5 : Math.sin((2 * Math.PI * 800 * i) / sr) * 0.3));
  const c = windCut(w, sr);
  assert.ok(c.windSec >= 1.5 && c.windSec <= 2.5, String(c.windSec));
  assert.ok(rmsOf(c.samples.slice(sr / 2, sr * 1.5)) < rmsOf(w.slice(sr / 2, sr * 1.5)) * 0.35);
  assert.ok(rmsOf(c.samples.slice(sr * 3, sr * 3.5)) > rmsOf(w.slice(sr * 3, sr * 3.5)) * 0.9);
  assert.equal(windCut(Float32Array.from({ length: sr * 2 }, (_, i) => Math.sin((2 * Math.PI * 800 * i) / sr) * 0.3), sr).windSec, 0);
});

test('錄音對時：找出延遲', () => {
  const sr = 1000;
  const rnd = (() => { let a = 1; return () => ((a = (a * 16807) % 2147483647) / 2147483647) * 2 - 1; })();
  const burst = new Float32Array(sr * 40);
  for (let k = 0; k < 40; k++) { const at = Math.floor(rnd() * 0.5 * sr * 40 + sr * 20 * 0.5); for (let i = 0; i < 150; i++) burst[(at + i) % burst.length] = rnd() * (0.3 + (k % 5) * 0.2); }
  const ref = burst;
  const other = burst.slice(sr * 7, sr * 7 + sr * 20);
  const r = findOffset(envelopeOf(ref, sr), envelopeOf(other, sr));
  assert.ok(Math.abs(r.delay - 7) < 0.03, JSON.stringify(r));
  assert.ok(r.score > 0.5);
  const early = findOffset(envelopeOf(other, sr), envelopeOf(ref.slice(0, sr * 15), sr));
  assert.ok(Math.abs(early.delay + 7) < 0.03, JSON.stringify(early));
  assert.equal(findOffset(new Float32Array(10), new Float32Array(10)), null);
});

test('前奏尾奏起伏', () => {
  const env = swellEnvelope(60, [[8, 20], [22, 30], [45, 50]]);
  assert.equal(env[0].v, 1.5);
  assert.equal(env[env.length - 1].v, 1.5);
  assert.ok(env.length <= 24);
  const at = (t) => { for (let i = 1; i < env.length; i++) if (t <= env[i].t) { const a = env[i - 1], b = env[i]; return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1); } return env[env.length - 1].v; };
  assert.ok(at(10) < 1.05, '講話時回到 1');
  assert.ok(at(2) > 1.4, '前奏大聲');
  assert.ok(at(38) > 1.3, '長停頓拉大');
  assert.equal(swellEnvelope(5, []), undefined);
  const many = Array.from({ length: 30 }, (_, i) => [i * 4 + 5, i * 4 + 6]);
  assert.ok(swellEnvelope(140, many).length <= 24);
});

test('多首串接：依速度排、對拍接、超過上限裁掉', () => {
  const tr = [{ id: 'c', duration: 60, bpm: 140, offset: 0.2 }, { id: 'a', duration: 60, bpm: 90, offset: 0.1 }, { id: 'b', duration: 60, bpm: 100, offset: 0 }, { id: 'n', duration: 30, bpm: null }];
  const o = orderBySpeed(tr);
  assert.deepEqual(o.map((t) => t.id), ['a', 'b', 'c', 'n']);
  const j = joinTracks(o.slice(0, 3), { crossfade: 3 });
  assert.equal(j.items.length, 3);
  assert.ok(j.items[1].start < 60 && j.items[1].start > 55);
  const period = 60 / 90;
  const beatPos = (j.items[1].start + 0 - 0.1) / period;
  assert.ok(Math.abs(beatPos - Math.round(beatPos)) < 1e-6, '第一拍落在上一首拍點');
  assert.equal(j.warnings.length, 1);
  const lim = joinTracks(o.slice(0, 3), { limit: 90 });
  assert.ok(lim.items.length <= 3);
  const last = lim.items[lim.items.length - 1];
  assert.ok(last.start + (last.out - last.in) <= 90.01);
});

test('依畫面推薦：快剪接配快歌', () => {
  const calm = targetFor(profileOf(60, 3, 100, 0.1));
  const fast = targetFor(profileOf(60, 30, 400, 0.8));
  assert.ok(calm.bpmMax <= 95 && fast.bpmMin >= 110);
  const tracks = [{ id: 'slow', bpm: 70, peaks: [0.2, 0.3] }, { id: 'mid', bpm: 118, peaks: [0.5, 0.6] }, { id: 'fastt', bpm: 150, peaks: [0.9, 0.8] }, { id: 'nobpm', bpm: null }];
  assert.equal(rankByVisual(tracks, fast)[0].track.id, 'fastt');
  assert.equal(rankByVisual(tracks, calm)[0].track.id, 'slow');
  assert.equal(rankByVisual(tracks, fast).length, 3);
});
