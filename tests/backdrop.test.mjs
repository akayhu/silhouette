import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
const code = stripTypeScriptTypes(await readFile(new URL('../src/lib/backdrop.ts', import.meta.url), 'utf8'));
const { BACKDROP_PRESETS, backdropId, drawBackdrop } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const fakeCtx = () => {
  const calls = [];
  const rec = (name) => (...args) => calls.push([name, ...args]);
  return { calls, fillStyle: null, fillRect: rec('fillRect'), beginPath: rec('beginPath'), moveTo: rec('moveTo'), arc: rec('arc'), fill: rec('fill'), createLinearGradient: (...a) => ({ stops: [], addColorStop(o, c) { this.stops.push([o, c]); }, a }) };
};

test('沒有設定背景就是模糊放大；每個預設都能認回自己', () => {
  assert.equal(backdropId(undefined), 'blur');
  for (const p of BACKDROP_PRESETS) assert.equal(backdropId(p.value ?? undefined), p.id);
  assert.equal(backdropId({ style: 'solid', color: '#123456' }), 'custom');
});

test('純色只鋪滿一次；漸層用兩個顏色', () => {
  const solid = fakeCtx();
  drawBackdrop(solid, { style: 'solid', color: '#000' }, 540, 960);
  assert.deepEqual(solid.calls, [['fillRect', 0, 0, 540, 960]]);
  const grad = fakeCtx();
  drawBackdrop(grad, { style: 'gradient', color: '#f00', color2: '#00f' }, 540, 960);
  assert.deepEqual(grad.fillStyle.stops, [[0, '#f00'], [1, '#00f']]);
});

test('圓點鋪滿整個畫面，大小跟著畫面寬度（預覽和匯出看起來一樣）', () => {
  const count = (w, h) => {
    const c = fakeCtx();
    drawBackdrop(c, { style: 'dots', color: '#111', color2: '#333' }, w, h);
    return c.calls.filter((x) => x[0] === 'arc');
  };
  const small = count(540, 960);
  const big = count(1080, 1920);
  assert.equal(small.length, big.length);
  assert.ok(small.some(([, x, y]) => x > 500 && y > 900));
  assert.ok(Math.abs(big[0][3] - small[0][3] * 2) < 1e-9);
});

const loose = () => {
  const calls = [];
  const ctx = new Proxy({ calls }, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : (...a) => calls.push([k, ...a])), set: (t, k, v) => ((t[k] = v), true) });
  return { ctx, calls };
};

test('新背景：條紋、方格、星空、流動漸層都能畫，每個預設認得回自己', () => {
  for (const id of ['stripes', 'grid', 'stars', 'flow']) {
    const p = BACKDROP_PRESETS.find((x) => x.id === id);
    assert.ok(p, id);
    assert.equal(backdropId(p.value), id);
    const { ctx, calls } = loose();
    drawBackdrop(ctx, p.value, 540, 960, null, 2);
    assert.ok(calls.length >= 1, id);
  }
});

test('星空：星星位置固定、會隨時間閃爍；流動漸層隨時間轉向', () => {
  const stars = BACKDROP_PRESETS.find((x) => x.id === 'stars').value;
  const alphas = (t) => {
    const log = [];
    const { ctx } = loose();
    const proxy = new Proxy(ctx, { set: (o, k, v) => (k === 'globalAlpha' && log.push(v), (o[k] = v), true), get: (o, k) => o[k] });
    drawBackdrop(proxy, stars, 540, 960, null, t);
    return log;
  };
  assert.notDeepEqual(alphas(0), alphas(1.3));
  assert.deepEqual(alphas(0.7), alphas(0.7));
  const flow = BACKDROP_PRESETS.find((x) => x.id === 'flow').value;
  const dir = (t) => {
    let args;
    const { ctx } = loose();
    const proxy = new Proxy(ctx, { get: (o, k) => (k === 'createLinearGradient' ? (...a) => ((args = a), { addColorStop() {} }) : o[k]), set: (o, k, v) => ((o[k] = v), true) });
    drawBackdrop(proxy, flow, 540, 960, null, t);
    return args;
  };
  assert.notDeepEqual(dir(0), dir(3));
});
