import test from 'node:test';
import assert from 'node:assert/strict';
import { activeErase, checkErase, detectParams, detectWindow, detectedDefaults, eraseAlpha, nudgeRegion, placeOnly, regionName, relayTrack } from '../src/lib/eraseTools.ts';

const R = (o = {}) => ({ id: 'r', x: 0.1, y: 0.1, w: 0.2, h: 0.2, mode: 'blur', ...o });

test('偵測預設：字幕帶用黑色色塊，Logo 用模糊', () => {
  assert.deepEqual(detectedDefaults('subtitle'), { mode: 'color', color: '#000000' });
  assert.deepEqual(detectedDefaults('logo'), { mode: 'blur' });
  assert.deepEqual(detectedDefaults(undefined), { mode: 'blur' });
});

test('方向鍵微調：移動、縮放、不超出畫面、追蹤路徑一起移', () => {
  const r = nudgeRegion(R(), 1, 0, 0.01);
  assert.ok(Math.abs(r.x - 0.11) < 1e-9 && r.y === 0.1);
  assert.equal(nudgeRegion(R({ x: 0.8 }), 1, 0, 0.5).x, 0.8);
  assert.equal(nudgeRegion(R({ x: 0 }), -1, 0, 0.5).x, 0);
  const z = nudgeRegion(R(), 1, -1, 0.05, true);
  assert.ok(Math.abs(z.w - 0.25) < 1e-9 && Math.abs(z.h - 0.15) < 1e-9 && z.x === 0.1);
  assert.equal(nudgeRegion(R({ w: 0.02 }), -1, 0, 0.5, true).w, 0.01);
  const t = nudgeRegion(R({ track: [{ t: 0, x: 0.1, y: 0.1 }, { t: 1, x: 0.3, y: 0.1 }] }), 0, 1, 0.01);
  assert.ok(Math.abs(t.track[1].y - 0.11) < 1e-9);
});

test('漸變：離邊界越近越淡', () => {
  const r = { from: 2, to: 6, fade: 1 };
  assert.equal(eraseAlpha(r, 2), 0);
  assert.equal(eraseAlpha(r, 2.5), 0.5);
  assert.equal(eraseAlpha(r, 4), 1);
  assert.equal(eraseAlpha(r, 5.75), 0.25);
  assert.equal(eraseAlpha({ fade: 1 }, 3), 1);
  assert.equal(eraseAlpha({ from: 2, to: 6 }, 2.1), 1);
  const a = activeErase([R({ from: 2, to: 6, fade: 1 })], 2.5);
  assert.equal(a[0].alpha, 0.5);
  assert.equal(activeErase([R({ from: 2, to: 6, fade: 1 })], 4)[0].alpha, undefined);
});

test('暫時關閉的框不蓋，但留著', () => {
  assert.equal(activeErase([R({ off: true }), R({ id: 's' })], 0).length, 1);
  assert.equal(placeOnly(R({ fade: 1, lost: [3], alpha: 0.5, label: 'a', shape: 'ellipse' })).shape, 'ellipse');
  assert.equal(placeOnly(R({ fade: 1, lost: [3] })).fade, undefined);
  assert.equal(regionName(R({ label: ' 左上 ' })), '左上');
  assert.equal(regionName(R({ kind: 'subtitle' })), '字幕帶');
});

test('偵測靈敏度與範圍', () => {
  assert.ok(detectParams('loose').minEdge < detectParams('normal').minEdge && detectParams('strict').minEdge > detectParams('normal').minEdge);
  assert.ok(detectParams('loose').hits < detectParams('strict').hits);
  assert.deepEqual(detectWindow(0, 100, 50, 'all'), [0, 100]);
  assert.deepEqual(detectWindow(0, 100, 50, 'near'), [40, 60]);
  assert.deepEqual(detectWindow(0, 100, 3, 'near'), [0, 13]);
  assert.deepEqual(detectWindow(10, 10.5, 10.2, 'near'), [10, 10.5]);
});

// 假的追蹤：物體每秒往右 0.01；sec 之後跟丟
function fakeLeg({ lostAfter = Infinity, lostBefore = -Infinity, calls = [], end = 100 } = {}) {
  return async (pos, at, dir) => {
    calls.push([dir, at]);
    const lo = dir === 'forward' ? at : Math.max(0, at - 15), hi = dir === 'backward' ? at : Math.min(end, at + 15);
    const track = [];
    const lost = [];
    for (let t = Math.ceil(lo * 2) / 2; t <= hi + 1e-9; t += 0.5) {
      if (t > lostAfter) { lost.push(t); break; }
      if (t < lostBefore) continue;
      track.push({ t, x: pos.x + (t - at) * 0.01, y: pos.y });
    }
    if (dir !== 'forward' && lostBefore > -Infinity && lo < lostBefore) lost.push(lostBefore);
    return { track, lost, from: dir === 'forward' ? at : lo, to: dir === 'backward' ? at : track.length ? Math.min(hi, track[track.length - 1].t) : at };
  };
}

test('接力追蹤：每 15 秒接一段直到片段結束', async () => {
  const calls = [];
  const r = await relayTrack(fakeLeg({ calls }), { x: 0.2, y: 0.3 }, 40, 0, 100);
  assert.equal(r.from, 25 - 15 + 0 > 0 ? r.from : 0);
  assert.ok(r.from <= 0.5 && r.to >= 99.5, `${r.from} ${r.to}`);
  assert.ok(calls.length > 3);
  const ts = r.track.map((p) => p.t);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
  assert.equal(new Set(ts).size, ts.length);
  const p = r.track.find((q) => q.t === 90);
  assert.ok(Math.abs(p.x - (0.2 + 50 * 0.01)) < 1e-6);
  assert.deepEqual(r.lost, []);
});

test('接力追蹤：跟丟就停並記下時間', async () => {
  const r = await relayTrack(fakeLeg({ lostAfter: 57 }), { x: 0.2, y: 0.3 }, 40, 0, 100);
  assert.ok(r.lost.length >= 1 && r.lost[0] > 57);
  assert.ok(r.to <= 57.5 + 1e-6, String(r.to));
  const short = await relayTrack(fakeLeg({ end: 12 }), { x: 0.2, y: 0.3 }, 5, 0, 12);
  assert.ok(short.to <= 12 && short.from <= 0.5);
});

test('匯出前檢查', () => {
  const media = [{ id: 'a', name: '影片A', erase: [
    R({ id: '1', off: true }),
    R({ id: '2', track: [{ t: 0, x: 0, y: 0 }], lost: [4] }),
    R({ id: '3', x: 0.95, w: 0.2 }),
    R({ id: '4', from: 50, label: '遲到' }),
    R({ id: '5' }),
  ] }, { id: 'b', name: '沒用到', erase: [R({ off: true })] }];
  const issues = checkErase(media, [{ mediaId: 'a', in: 0, out: 20 }]);
  const by = (id) => issues.filter((i) => i.regionId === id).map((i) => i.reason).join('|');
  assert.match(by('1'), /關閉/); assert.match(by('2'), /跟丟/); assert.match(by('3'), /超出/); assert.match(by('4'), /不會蓋到/);
  assert.equal(by('5'), '');
  assert.ok(issues.every((i) => i.mediaId === 'a'));
  assert.match(issues.find((i) => i.regionId === '4').name, /遲到/);
});
