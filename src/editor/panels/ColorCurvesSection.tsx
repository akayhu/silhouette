import { useEffect, useRef, useState } from 'react';
import { Pipette, Trash2 } from 'lucide-react';
import { addCurvePoint, CURVE_CHANNELS, curveAt, hasCurves, identityCurve, MAX_CURVE_POINTS, moveCurvePoint, removeCurvePoint, type ColorCurves, type CurveChannel, type CurvePt } from '../../lib/colorCurves';
import { applyCurvePreset, copyCurve, CURVE_PRESETS, endPulls, exportMyCurves, flipChannel, histBars, importMyCurves, makeMyCurve, MAX_MY_CURVES, nudgePoint, parseMyCurves, pullEnd, sampleX, setPointValues, to255, type MyCurve } from '../../lib/curveKit';
import { sampleHistogram } from '../../lib/colorSample';
import { uid } from '../../lib/format';
import type { ClipFilter } from '../../lib/filters';
import type { MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { useEditor } from '../store';

const SIZE = 240;
const PAD = 12;
const MINE_KEY = 'silhouette.myCurves';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };

/** 色彩曲線：橫軸是原本的明暗，縱軸是調整後的明暗。點空白處加點、拖圓點、連點兩下刪除；背景是這一刻原始畫面的直方圖 */
export function ColorCurvesSection({ clipId, media, at, filter, set, checkpoint }: { clipId: string; media: MediaItem; at: number; filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const toast = useToast();
  const setLook = useEditor((s) => s.setLook);
  const [channel, setChannel] = useState<CurveChannel>('master');
  const [sel, setSel] = useState<number | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [pick, setPick] = useState(false);
  const [mark, setMark] = useState<number | null>(null);
  const [bins, setBins] = useState<Record<CurveChannel, ArrayLike<number>> | null>(null);
  const [mine, setMine] = useState<MyCurve[]>(() => parseMyCurves(read(MINE_KEY)));
  const [name, setName] = useState('');
  const info = CURVE_CHANNELS.find((c) => c.id === channel)!;
  const curves: ColorCurves = filter.curves ?? {};
  const pts = curves[channel] ?? identityCurve();
  const selPt = sel !== null ? pts[sel] : undefined;
  const px = (x: number) => PAD + x * (SIZE - PAD * 2);
  const py = (y: number) => SIZE - PAD - y * (SIZE - PAD * 2);
  const toX = (cx: number, box: DOMRect) => Math.min(1, Math.max(0, ((cx - box.left) / box.width) * SIZE - PAD) / (SIZE - PAD * 2));
  const toY = (cy: number, box: DOMRect) => Math.min(1, Math.max(0, (SIZE - PAD - ((cy - box.top) / box.height) * SIZE) / (SIZE - PAD * 2)));
  const pulls = endPulls(pts);

  // 背景直方圖：原始畫面（沒套濾鏡），播放頭換位置後稍等一下再取，避免和其他取樣搶影片
  const atKey = Math.round(at * 4) / 4;
  useEffect(() => {
    let dead = false;
    const t = window.setTimeout(() => {
      sampleHistogram(media, atKey).then((h) => { if (!dead) setBins({ master: h.l, r: h.r, g: h.g, b: h.b }); }).catch(() => {});
    }, 700);
    return () => { dead = true; window.clearTimeout(t); };
  }, [media, atKey]);

  // 吸色：看原始畫面、點預覽取那一點的明暗，曲線上標出位置
  useEffect(() => {
    if (!pick) return;
    const prev = useEditor.getState().lookView;
    setLook({ lookView: 'before' });
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-main-preview]');
    const onDown = (e: PointerEvent) => {
      if (!canvas) return;
      e.preventDefault(); e.stopPropagation();
      const r = canvas.getBoundingClientRect();
      const cx = Math.floor(((e.clientX - r.left) / r.width) * canvas.width), cy = Math.floor(((e.clientY - r.top) / r.height) * canvas.height);
      const t = document.createElement('canvas'); t.width = 5; t.height = 5;
      const g = t.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(canvas, cx - 2, cy - 2, 5, 5, 0, 0, 5, 5);
      const d = g.getImageData(0, 0, 5, 5).data;
      let rr = 0, gg = 0, bb = 0;
      for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
      const n = d.length / 4;
      setMark(sampleX([rr / n, gg / n, bb / n], channelRef.current));
    };
    canvas?.addEventListener('pointerdown', onDown, true);
    return () => { canvas?.removeEventListener('pointerdown', onDown, true); setLook({ lookView: prev === 'before' ? 'after' : prev }); };
  }, [pick, setLook]);
  const channelRef = useRef(channel);
  channelRef.current = channel;
  useEffect(() => () => setLook({ tryLook: null }), [setLook]);

  const write2 = (next: CurvePt[] | undefined, record: boolean) => {
    const merged: ColorCurves = { ...curves, [channel]: next };
    if (!next) delete merged[channel];
    set({ curves: Object.keys(merged).length ? merged : undefined }, record);
  };
  const setAll = (next: ColorCurves | undefined) => { checkpoint(); set({ curves: next }, false); };

  const add = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).tagName !== 'rect') return;
    if (pts.length >= MAX_CURVE_POINTS) return void toast(`一條曲線最多 ${MAX_CURVE_POINTS} 個點，先連點兩下刪掉不需要的`, 'info');
    const box = e.currentTarget.getBoundingClientRect();
    const next = addCurvePoint(pts, toX(e.clientX, box), toY(e.clientY, box));
    write2(next, true);
    setSel(next.findIndex((p) => Math.abs(p.x - toX(e.clientX, box)) < 1e-9));
  };

  const drag = (i: number) => (e: React.PointerEvent<SVGElement>) => {
    e.preventDefault();
    e.stopPropagation();
    checkpoint();
    setSel(i);
    const box = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
    const last = pts.length - 1;
    const isEnd = i === 0 || i === last;
    const move = (ev: PointerEvent) => {
      const x = toX(ev.clientX, box), y = toY(ev.clientY, box);
      let next = moveCurvePoint(pts, i, x, y);
      if (isEnd) {
        // 頭尾可以橫向拉：等於色階的黑點、白點（旁邊多一個一樣高的點，這一段變平）
        const side = i === 0 ? 'start' : 'end';
        const comp = side === 'start' ? 1 : last - 1;
        if (endPulls(pts)[side] > 0) next = next.map((p, k) => (k === comp ? { ...p, y } : p));
        next = pullEnd(next, side, side === 'start' ? x : 1 - x);
      }
      write2(next, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const remove = (i: number) => { if (i > 0 && i < pts.length - 1) { checkpoint(); write2(removeCurvePoint(pts, i), false); setSel(null); } };
  const onKey = (e: React.KeyboardEvent) => {
    if (sel === null) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (d[e.key]) { e.preventDefault(); e.stopPropagation(); checkpoint(); write2(nudgePoint(pts, sel, ...d[e.key]), false); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); remove(sel); }
  };

  const curvePath = (p: CurvePt[]) => Array.from({ length: 65 }, (_, k) => { const x = k / 64; return `${k ? 'L' : 'M'}${px(x).toFixed(1)},${py(curveAt(p, x)).toFixed(1)}`; }).join(' ');
  const bars = bins ? histBars(bins[channel]) : null;
  const tryCurves = (next: ColorCurves | undefined, extra: Partial<ClipFilter> = {}) => ({
    onPointerEnter: () => setLook({ tryLook: { id: clipId, filter: { ...filter, curves: next, ...extra } } }),
    onPointerLeave: () => setLook({ tryLook: null }),
  });
  const saveMine = (list: MyCurve[]) => { setMine(list); write(MINE_KEY, list); };
  const scale = filter.curveScale ?? 100;

  return (
    <div className="mt-4" data-testid="curves-studio">
      <div className="flex gap-1.5" role="tablist" aria-label="曲線通道">
        {CURVE_CHANNELS.map((c) => {
          const edited = !!curves[c.id];
          return (
            <button key={c.id} role="tab" aria-selected={channel === c.id} onClick={() => { setChannel(c.id); setSel(null); }} className={`flex-1 rounded-xl border-2 py-1.5 text-xs font-bold transition ${channel === c.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}>
              <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: c.color, opacity: edited ? 1 : 0.35 }} />
              {c.label}
            </button>
          );
        })}
      </div>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} tabIndex={0} onKeyDown={onKey} className="mt-3 w-full touch-none select-none rounded-xl bg-sunken outline-none focus-visible:ring-2 focus-visible:ring-brand/50" role="img" aria-label={`${info.label}曲線，選取圓點後可用方向鍵移動，Delete 刪除`} onPointerDown={add} data-testid="color-curve">
        <rect x={0} y={0} width={SIZE} height={SIZE} fill="transparent" />
        {bars && (
          <g pointerEvents="none" fill={info.color} fillOpacity={0.18} data-testid="curve-hist">
            {bars.map((v, i) => <rect key={i} x={px(i / 64)} width={(SIZE - PAD * 2) / 64} y={py(v)} height={Math.max(0, v * (SIZE - PAD * 2))} />)}
          </g>
        )}
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} pointerEvents="none" stroke="currentColor" strokeOpacity={0.1}>
            <line x1={px(g)} x2={px(g)} y1={py(0)} y2={py(1)} />
            <line x1={px(0)} x2={px(1)} y1={py(g)} y2={py(g)} />
          </g>
        ))}
        <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="3 3" pointerEvents="none" />
        {overlay && CURVE_CHANNELS.filter((c) => c.id !== channel && curves[c.id]).map((c) => <path key={c.id} d={curvePath(curves[c.id]!)} fill="none" stroke={c.color} strokeOpacity={0.45} strokeWidth={1.5} pointerEvents="none" data-testid={`curve-overlay-${c.id}`} />)}
        {mark !== null && (
          <g pointerEvents="none" data-testid="curve-mark">
            <line x1={px(mark)} x2={px(mark)} y1={py(0)} y2={py(1)} stroke="#e11d48" strokeWidth={1.5} strokeDasharray="4 3" />
            <circle cx={px(mark)} cy={py(curveAt(pts, mark))} r={4} fill="#e11d48" />
          </g>
        )}
        <path d={curvePath(pts)} fill="none" stroke={info.color} strokeWidth={2.5} strokeLinejoin="round" pointerEvents="none" />
        {pts.map((p, i) => (
          <g key={i}>
            <circle cx={px(p.x)} cy={py(p.y)} r={16} fill="transparent" style={{ touchAction: 'none' }} onPointerDown={drag(i)} onDoubleClick={(e) => { e.stopPropagation(); remove(i); }} data-testid={`curve-hit-${i}`} />
            <circle cx={px(p.x)} cy={py(p.y)} r={sel === i ? 7.5 : 6} fill={sel === i ? info.color : '#fff'} stroke={info.color} strokeWidth={2.5} pointerEvents="none" data-testid={`curve-pt-${i}`} />
          </g>
        ))}
      </svg>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">背景是這一刻原始畫面的明暗分布。點空白處加點、拖圓點、連點兩下刪除。選取圓點後可用方向鍵（Shift 一次大一點）移動、Delete 刪除。往上＝變亮。{pulls.start || pulls.end ? <span data-testid="curve-pulls">　目前{pulls.start ? `黑點拉到 ${Math.round(pulls.start * 100)}%` : ''}{pulls.start && pulls.end ? '、' : ''}{pulls.end ? `白點拉到 ${Math.round((1 - pulls.end) * 100)}%` : ''}。</span> : null}頭尾點也可以左右拉：往內拉＝壓黑、壓白（等於色階）。</p>

      <div className="mt-2 flex items-center gap-1.5 text-[11px]" data-testid="curve-values">
        {selPt ? (
          <>
            <span className="text-ink-mute">圓點 {sel! + 1}　輸入</span>
            <input aria-label="輸入值（0到255）" data-testid="curve-in" type="number" min={0} max={255} className="h-7 w-14 rounded-md border border-line bg-surface px-1 text-center tabular-nums disabled:opacity-40" disabled={sel === 0 || sel === pts.length - 1} value={to255(selPt.x)} onKeyDown={(e) => e.stopPropagation()} onFocus={checkpoint} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) write2(setPointValues(pts, sel!, v, to255(selPt.y)), false); }} />
            <span className="text-ink-mute">輸出</span>
            <input aria-label="輸出值（0到255）" data-testid="curve-out" type="number" min={0} max={255} className="h-7 w-14 rounded-md border border-line bg-surface px-1 text-center tabular-nums" value={to255(selPt.y)} onKeyDown={(e) => e.stopPropagation()} onFocus={checkpoint} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) write2(setPointValues(pts, sel!, to255(selPt.x), v), false); }} />
            <span className="text-ink-mute">（0～255）</span>
          </>
        ) : <span className="text-ink-mute">點一個圓點可以輸入精確的數值。</span>}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
        <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid="curve-overlay" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />疊顯其他通道</label>
        <button type="button" data-testid="curve-pick" aria-pressed={pick} className={`flex items-center gap-1 rounded-lg border-2 px-2 py-1 font-bold ${pick ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft'}`} onClick={() => { setPick((v) => !v); if (pick) setMark(null); }}><Pipette className="size-3.5" />{pick ? '結束吸色' : '吸色'}</button>
        {mark !== null && <button type="button" className="rounded-lg border-2 border-line px-2 py-1 font-bold text-ink-soft hover:border-brand/40" data-testid="curve-pick-add" onClick={() => { if (pts.length >= MAX_CURVE_POINTS) return void toast(`一條曲線最多 ${MAX_CURVE_POINTS} 個點`, 'info'); checkpoint(); const next = addCurvePoint(pts, mark, curveAt(pts, mark)); write2(next, false); setSel(next.findIndex((p) => Math.abs(p.x - mark) < 1e-9)); }}>在 {to255(mark)} 的位置加點</button>}
      </div>
      {pick && <p className="mt-1 text-[11px] leading-relaxed text-ink-mute" data-testid="curve-pick-hint">吸色中：預覽顯示原始畫面，點一下畫面就會在曲線上標出那一點的明暗（亮度通道看亮度，紅綠藍通道看該顏色）。預覽上的文字、貼紙也會被取到，請點在影片畫面上。</p>}

      <div className="mt-3 text-xs font-semibold text-ink-soft">曲線預設（滑過可預覽，點一下套用）</div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        {CURVE_PRESETS.map((q) => (
          <button key={q.id} type="button" title={q.hint} data-testid={`curve-preset-${q.id}`} {...tryCurves(applyCurvePreset(filter.curves, q.curves))} onClick={() => { setLook({ tryLook: null }); setAll(applyCurvePreset(filter.curves, q.curves)); setChannel(q.curves.master ? 'master' : (Object.keys(q.curves)[0] as CurveChannel)); setSel(null); }} className="rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft transition hover:border-brand/40 hover:text-brand">
            {q.label}
          </button>
        ))}
      </div>

      <div className="mt-3 text-xs font-semibold text-ink-soft">目前通道的工具</div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-xs font-bold text-ink-soft">
        <button type="button" disabled={!curves[channel]} data-testid="curve-copy-all" className="rounded-xl border-2 border-line py-1.5 disabled:opacity-40" onClick={() => { setAll(copyCurve(curves, channel, (['master', 'r', 'g', 'b'] as CurveChannel[]).filter((c) => c !== channel))); toast(`已把${info.label}曲線複製到其他三個通道`, 'success'); }}>複製到其他通道</button>
        <button type="button" disabled={!curves[channel]} data-testid="curve-flip-y" className="rounded-xl border-2 border-line py-1.5 disabled:opacity-40" onClick={() => { setAll(flipChannel(curves, channel, 'y')); setSel(null); }}>上下翻轉（反相）</button>
        <button type="button" disabled={!curves[channel]} data-testid="curve-flip-x" className="rounded-xl border-2 border-line py-1.5 disabled:opacity-40" onClick={() => { setAll(flipChannel(curves, channel, 'x')); setSel(null); }}>左右翻轉</button>
        <button type="button" disabled={!curves[channel]} className="rounded-xl border-2 border-line py-1.5 disabled:opacity-40" onClick={() => (checkpoint(), write2(undefined, false), setSel(null))}>重設{info.label}</button>
      </div>
      <button type="button" disabled={!hasCurves(filter.curves)} className="mt-1.5 w-full rounded-xl border-2 border-line py-1.5 text-xs font-bold text-ink-soft disabled:opacity-40" onClick={() => (checkpoint(), set({ curves: undefined, curveScale: undefined }, false), setSel(null))}>全部曲線重設</button>

      <div className="mt-3 text-xs font-semibold text-ink-soft">曲線強度</div>
      <div className="mt-1.5" data-testid="curve-scale">
        <Slider label="只縮放曲線的影響" value={scale} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ curveScale: v === 100 ? undefined : v }, false)} />
        <button type="button" disabled={!hasCurves(filter.curves)} data-testid="curve-hold" className="mt-1.5 w-full select-none rounded-lg border-2 border-line py-1.5 text-xs font-bold text-ink-soft hover:border-brand/50 disabled:opacity-40" onPointerDown={() => setLook({ tryLook: { id: clipId, filter: { ...filter, curves: undefined, curveScale: undefined } } })} onPointerUp={() => setLook({ tryLook: null })} onPointerLeave={() => setLook({ tryLook: null })} onPointerCancel={() => setLook({ tryLook: null })}>按住看沒有曲線的樣子</button>
      </div>

      <div className="mt-3 text-xs font-semibold text-ink-soft">我的曲線</div>
      <div className="mt-1.5 flex gap-1.5">
        <input className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" aria-label="我的曲線名稱" data-testid="curve-mine-name" maxLength={16} placeholder="名稱（例如：我的 S 曲線）" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <Button size="sm" disabled={!hasCurves(filter.curves)} data-testid="curve-mine-save" onClick={() => { const m = makeMyCurve(name || `我的曲線 ${mine.length + 1}`, filter.curves, uid()); if (!m) return; if (mine.length >= MAX_MY_CURVES) return void toast(`最多存 ${MAX_MY_CURVES} 組`, 'info'); saveMine([m, ...mine]); setName(''); toast(`已存成「${m.name}」`, 'success'); }}>存起來</Button>
      </div>
      {mine.length > 0 && (
        <div className="mt-1.5 space-y-1">{mine.map((m) => (
          <div key={m.id} className="flex items-center gap-1.5 rounded-xl border border-line p-1.5 pl-3" data-testid={`curve-mine-${m.id}`}>
            <button type="button" className="min-w-0 flex-1 truncate text-left text-xs font-bold" {...tryCurves(applyCurvePreset(filter.curves, m.curves))} onClick={() => { setLook({ tryLook: null }); setAll(applyCurvePreset(filter.curves, m.curves)); }}>{m.name}</button>
            <button type="button" aria-label={`刪除 ${m.name}`} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" onClick={() => saveMine(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3.5" /></button>
          </div>))}</div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" disabled={!mine.length} data-testid="curve-mine-export" onClick={() => { const url = URL.createObjectURL(new Blob([exportMyCurves(mine)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = '我的曲線.silhouette-curves.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast(`已匯出 ${mine.length} 組`, 'success'); }}>匯出檔案</Button>
        <label className="flex cursor-pointer items-center justify-center rounded-xl border border-line px-2 py-1.5 text-xs font-bold hover:border-brand/50">匯入檔案<input type="file" accept=".json,application/json" className="sr-only" data-testid="curve-mine-import" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; const r = importMyCurves(await file.text(), mine, uid); if (r.added) { saveMine(r.list); toast(`已匯入 ${r.added} 組`, 'success'); } else toast('檔案裡沒有可用的曲線，或已經放滿', 'info'); }} /></label>
      </div>
    </div>
  );
}
