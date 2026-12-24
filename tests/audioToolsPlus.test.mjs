import test from 'node:test';
import assert from 'node:assert/strict';
import { audioStats, clampCrossfade, healthIssues, joinPreview, keepRanges, lengthChange, loopPlan, mergeSections, moveBoundary, moveItem, scanTargets, setSectionLabel, withSectionMarkers } from '../src/lib/audioToolsPlus.ts';

const secs = () => [
  { start: 0, end: 10, label: '前奏', energy: 0.3 },
  { start: 10, end: 30, label: '主歌', energy: 0.5 },
  { start: 30, end: 50, label: '副歌', energy: 0.9 },
  { start: 50, end: 60, label: '尾奏', energy: 0.2 },
];

test('結構編輯：合併取能量高的標籤、改名只收四種、邊界兩邊至少 2 秒', () => {
  const m = mergeSections(secs(), 1);
  assert.equal(m.length, 3);
  assert.deepEqual([m[1].start, m[1].end, m[1].label], [10, 50, '副歌']);
  assert.equal(m[1].energy, 0.7);
  assert.equal(mergeSections(secs(), 3).length, 4);
  assert.equal(setSectionLabel(secs(), 1, '副歌')[1].label, '副歌');
  assert.equal(setSectionLabel(secs(), 1, '亂寫')[1].label, '主歌');
  const mv = moveBoundary(secs(), 1, 35);
  assert.deepEqual([mv[1].end, mv[2].start], [35, 35]);
  const tight = moveBoundary(secs(), 1, 99);
  assert.equal(tight[1].end, 48); // 下一段（副歌 30–50）至少留 2 秒
  assert.equal(moveBoundary(secs(), 1, 0)[1].end, 12);
  assert.equal(moveBoundary(secs(), 1, NaN)[1].end, 30);
});

test('只保留勾選的段落：相連的合併、夾在片段範圍內', () => {
  assert.deepEqual(keepRanges([0, 60], secs(), [0, 2, 3]), [[0, 10], [30, 60]]);
  assert.deepEqual(keepRanges([0, 60], secs(), [1, 2]), [[10, 50]]);
  assert.deepEqual(keepRanges([20, 40], secs(), [1, 2]), [[20, 40]]);
  assert.deepEqual(keepRanges([0, 60], secs(), []), []);
  assert.deepEqual(keepRanges([0, 60], secs(), [9]), []);
});

test('標在時間軸：換掉舊的、不動別的標記、依速度和起點換算', () => {
  let n = 0;
  const d = { markers: [{ id: 'x', time: 5, label: '我的標記' }, { id: 'old', time: 1, label: '配樂：主歌' }] };
  const r = withSectionMarkers(d, { start: 100, in: 10, out: 60, speed: 2 }, secs(), () => 'm' + n++);
  assert.deepEqual(r.markers.map((m) => [m.label, m.time]), [['我的標記', 5], ['配樂：主歌', 100], ['配樂：副歌', 110], ['配樂：尾奏', 120]]);
});

test('多首串接：依勾選順序或依速度；交疊秒數影響總長；放不下就少接', () => {
  const t = [{ id: 'a', duration: 100, bpm: 140 }, { id: 'b', duration: 100, bpm: 80 }, { id: 'c', duration: 100, bpm: 110 }];
  assert.deepEqual(joinPreview(t, 'picked', 3).ordered.map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(joinPreview(t, 'speed', 3).ordered.map((x) => x.id), ['b', 'c', 'a']);
  const p2 = joinPreview(t.map((x) => ({ ...x, bpm: null })), 'picked', 2);
  const p8 = joinPreview(t.map((x) => ({ ...x, bpm: null })), 'picked', 8);
  assert.equal(p2.total, 296);
  assert.equal(p8.total, 284);
  assert.equal(joinPreview(t.map((x) => ({ ...x, bpm: null })), 'picked', 3, 150).items.length, 2);
  assert.equal(clampCrossfade(99), 8);
  assert.equal(clampCrossfade(0), 1);
  assert.equal(clampCrossfade('x'), 3);
  assert.deepEqual(moveItem([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
});

test('環境音鋪一段範圍：不夠長重複、頭淡入尾淡出、太短不鋪', () => {
  const p = loopPlan(10, 20, 45, 0.4, 1);
  assert.deepEqual(p.map((c) => [c.start, c.out]), [[20, 10], [30, 10], [40, 5]]);
  assert.equal(p[0].fadeIn, 1);
  assert.equal(p[1].fadeIn, 0);
  assert.equal(p[2].fadeOut, 1);
  assert.equal(loopPlan(10, 5, 5.2, 0.4, 1).length, 0);
  assert.equal(loopPlan(10, 0, 4, 9, 9)[0].volume, 2);
  assert.equal(loopPlan(10, 0, 4, 0.4, 9)[0].fadeIn, 2);
});

const sine = (sec, sr, amp) => Float32Array.from({ length: sec * sr }, (_, i) => amp * Math.sin((i / sr) * 2 * Math.PI * 220));

test('量測音訊：正常、爆音、太小聲、長時間無聲', () => {
  const sr = 8000;
  const ok = audioStats([sine(6, sr, 0.5)], sr);
  assert.equal(ok.clipRuns, 0);
  assert.equal(ok.silences.length, 0);
  assert.ok(ok.rmsDb > -12 && ok.rmsDb < -8);
  const hot = sine(6, sr, 0.5);
  for (let i = 1000; i < 1010; i++) hot[i] = 1;
  assert.ok(audioStats([hot], sr).clipRuns >= 1);
  const quiet = audioStats([sine(6, sr, 0.004)], sr);
  assert.ok(quiet.rmsDb < -40 && quiet.peak < 0.1);
  const gap = new Float32Array(12 * sr);
  gap.set(sine(3, sr, 0.5), 0);
  gap.set(sine(3, sr, 0.5), 9 * sr);
  const s = audioStats([gap], sr);
  assert.deepEqual(s.silences, [[3, 9]]);
  assert.equal(audioStats([], sr).clipRuns, 0);
  assert.equal(audioStats([new Float32Array(sr)], sr).silences.length, 0); // 太短的無聲不算
});

test('健康檢查：位置換算、只對音訊軌報無聲、同一個素材不重複報、單雙聲道混用', () => {
  const d = {
    media: [{ id: 'm1', name: '配樂', kind: 'audio', duration: 100 }, { id: 'm2', name: '口白', kind: 'audio', duration: 20 }, { id: 'v1', name: '影片', kind: 'video', duration: 30 }],
    audio: [{ id: 'a1', mediaId: 'm1', start: 10, in: 20, out: 80, volume: 0.5, speed: 2 }, { id: 'a2', mediaId: 'm1', start: 50, in: 0, out: 5, volume: 0.5 }, { id: 'a3', mediaId: 'm2', start: 0, in: 0, out: 20, volume: 0 }],
    clips: [{ id: 'c1', mediaId: 'v1', in: 0, out: 30, volume: 1 }],
  };
  assert.deepEqual(scanTargets(d), ['m1', 'v1']);
  const st = {
    m1: { channels: 2, peak: 1, rmsDb: -10, clipRuns: 3, silences: [[30, 40], [90, 99]] },
    m2: { channels: 1, peak: 0.5, rmsDb: -12, clipRuns: 0, silences: [] },
    v1: { channels: 1, peak: 0.02, rmsDb: -50, clipRuns: 0, silences: [[5, 20]] },
  };
  const issues = healthIssues(d, st, (id) => (id === 'c1' ? 0 : null));
  const by = (k) => issues.filter((i) => i.kind === k);
  assert.equal(by('clip').length, 1); // m1 用了兩次也只報一次
  assert.equal(by('clip')[0].tool, 'repair');
  assert.equal(by('clip')[0].time, 10 + (20 - 20) / 2);
  assert.equal(by('silence').length, 1); // 影片（主軌）的無聲不報；a1 只有 30–40 落在 20–80 內
  assert.equal(by('silence')[0].time, 10 + (30 - 20) / 2);
  assert.equal(by('quiet').length, 1);
  assert.equal(by('quiet')[0].clipId, 'c1');
  assert.equal(by('mixed').length, 1); // m1 立體聲、m2 單聲道都在音訊軌上
  assert.equal(healthIssues({ ...d, audio: d.audio.filter((a) => a.id !== 'a3') }, st, () => null).filter((i) => i.kind === 'mixed').length, 0);
  assert.deepEqual(issues.map((i) => i.time), [...issues.map((i) => i.time)].sort((a, b) => (a ?? 1e9) - (b ?? 1e9)));
});

test('前後長度說明', () => {
  assert.equal(lengthChange(200, 65), '3:20 → 1:05');
});
