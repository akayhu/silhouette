import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTINS, builtinOf, rng } from '../src/lib/builtinMedia.ts';
import { frameDiff, pickCuts, segmentsFrom } from '../src/lib/sceneDetect.ts';

test('內建素材：編號不重複、疊加類有建議混合模式、亂數固定', () => {
  assert.equal(new Set(BUILTINS.map((b) => b.id)).size, BUILTINS.length);
  assert.equal(builtinOf('grain').blend, 'overlay');
  assert.equal(builtinOf('leak').blend, 'screen');
  assert.equal(builtinOf('paper').blend, undefined);
  assert.equal(builtinOf('nope'), undefined);
  const a = rng(5);
  const b = rng(5);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.ok(BUILTINS.filter((x) => x.group === '倒數').length === 3);
});

test('場景偵測：只抓明顯的畫面變化，間隔太近的併成一個', () => {
  const times = Array.from({ length: 40 }, (_, i) => i * 0.5);
  const diffs = times.map(() => 0.01);
  diffs[10] = 0.5; // 5 秒
  diffs[11] = 0.4; // 5.5 秒（太近，應併掉）
  diffs[25] = 0.6; // 12.5 秒
  const cuts = pickCuts(diffs, times, { sensitivity: 0.5, minGap: 1.5 });
  assert.deepEqual(cuts, [5, 12.5]);
  // 整支都很平靜：不會硬找切點
  assert.deepEqual(pickCuts(times.map(() => 0.01), times), []);
  assert.deepEqual(pickCuts([0.1], [0]), []);
});

test('場景偵測：靈敏度越高，抓到的越多', () => {
  const times = Array.from({ length: 30 }, (_, i) => i);
  const diffs = times.map(() => 0.02);
  diffs[8] = 0.5;
  diffs[18] = 0.09;
  assert.equal(pickCuts(diffs, times, { sensitivity: 0.1, minGap: 1 }).length, 1);
  assert.equal(pickCuts(diffs, times, { sensitivity: 0.95, minGap: 1 }).length, 2);
});

test('分段：切點變成片段，太靠近頭尾的切點略過', () => {
  assert.deepEqual(segmentsFrom([5, 12.5], 20), [{ in: 0, out: 5 }, { in: 5, out: 12.5 }, { in: 12.5, out: 20 }]);
  assert.deepEqual(segmentsFrom([0.2, 19.8], 20), [{ in: 0, out: 20 }]);
  assert.deepEqual(segmentsFrom([], 8), [{ in: 0, out: 8 }]);
});

test('畫面差異：一樣是 0，全黑對全白是 1', () => {
  assert.equal(frameDiff([5, 5], [5, 5]), 0);
  assert.equal(frameDiff([0, 0], [255, 255]), 1);
  assert.equal(frameDiff([], []), 0);
});

test('專案檔的分段片段：來源要存在、時間要合理、縮圖只收圖片資料', async () => {
  const { cleanScenes } = await import('../src/lib/sceneDetect.ts');
  const ids = new Set(['m1']);
  const out = cleanScenes([
    { id: 's1', of: 'm1', in: 0, out: 5, thumb: 'data:image/jpeg;base64,xx' },
    { id: 's2', of: 'zz', in: 0, out: 5 },
    { id: 's3', of: 'm1', in: 5, out: 5.05 },
    { id: 's4', of: 'm1', in: 5, out: 9, thumb: 'http://evil/x.png' },
    null,
    { id: '../x', of: 'm1', in: 0, out: 3 },
  ], ids);
  assert.deepEqual(out.map((s) => s.id), ['s1', 's4']);
  assert.equal(out[1].thumb, undefined);
  assert.deepEqual(cleanScenes('x', ids), []);
});
