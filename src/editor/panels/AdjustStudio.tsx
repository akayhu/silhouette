import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { addAdjustPreset, addKf, ADJUST_DEFS, ADJUST_KEYS, ADJUST_PRESETS, adjustValue, applyAdjustPreset, applySuggestion, autoAdjust, blackFromX, clampAdjust, DEFAULT_LOCAL, exportMy, GROUPS, importMy, makeMyAdjust, mergeHists, meanLuma, modifiedKeys, normalizeKf, normalizeLocal, overwriteMy, parseMyAdjusts, pushHistory, removeKf, renameMy, resetKeys, setAdjust, dropHistory, whiteFromX, xFromBlack, xFromWhite, type AdjustDef, type AdjustKey, type HistEntry, type LocalAdjust, type MyAdjust } from '../../lib/adjustKit';
import { sampleHistogram } from '../../lib/colorSample';
import { layoutMain } from '../../lib/timeline';
import { formatTime } from '../../lib/format';
import { DEFAULT_CLIP_FILTER, type ClipFilter } from '../../lib/filters';
import { uid } from '../../lib/format';
import { histogram } from '../../lib/scopes';
import type { MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { useEditor } from '../store';

const MINE_KEY = 'silhouette.myAdjusts';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const labelOf = (k: AdjustKey) => ADJUST_DEFS.find((d) => d.key === k)!.label;

/** 預覽畫面的即時直方圖（亮度與紅綠藍）；兩端的小三角可以直接拖，等於拉黑點與白點 */
function LiveHistogram({ black, white, onStart, onDrag }: { black: number; white: number; onStart: () => void; onDrag: (k: 'blackPoint' | 'whitePoint', v: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<'blackPoint' | 'whitePoint' | null>(null);
  const [clip, setClip] = useState({ hi: 0, lo: 0 });
  useEffect(() => {
    const work = document.createElement('canvas');
    work.width = 128; work.height = 72;
    const wg = work.getContext('2d', { willReadFrequently: true })!;
    const tick = () => {
      const src = document.querySelector<HTMLCanvasElement>('canvas[data-main-preview]');
      const out = ref.current;
      if (!src || !out || !src.width) return;
      try {
        wg.drawImage(src, 0, 0, 128, 72);
        const h = histogram(wg.getImageData(0, 0, 128, 72).data);
        const g = out.getContext('2d')!;
        const W = out.width, H = out.height;
        g.clearRect(0, 0, W, H);
        const peak = Math.max(1, ...Array.from(h.l).slice(4, 252), ...Array.from(h.r).slice(4, 252), ...Array.from(h.g).slice(4, 252), ...Array.from(h.b).slice(4, 252));
        const line = (a: Uint32Array, color: string, fill = false) => {
          g.beginPath();
          for (let i = 0; i < 256; i++) { const x = (i / 255) * W, y = H - 8 - Math.min(1, a[i] / peak) * (H - 10); i ? g.lineTo(x, y) : g.moveTo(x, y); }
          if (fill) { g.lineTo(W, H - 8); g.lineTo(0, H - 8); g.closePath(); g.fillStyle = color; g.fill(); } else { g.strokeStyle = color; g.lineWidth = 1; g.stroke(); }
        };
        line(h.l, 'rgba(120,120,130,0.35)', true);
        line(h.r, 'rgba(230,70,70,0.8)'); line(h.g, 'rgba(60,170,90,0.8)'); line(h.b, 'rgba(70,110,230,0.8)');
        const tri = (x: number, color: string) => { g.fillStyle = color; g.beginPath(); g.moveTo(x, H - 8); g.lineTo(x - 6, H); g.lineTo(x + 6, H); g.closePath(); g.fill(); };
        tri(Math.max(6, xFromBlack(black) * W), '#222'); tri(Math.min(W - 6, xFromWhite(white) * W), '#bbb');
        const n = Math.max(1, h.count);
        const sum = (a: Uint32Array, f: number, t: number) => { let s = 0; for (let i = f; i <= t; i++) s += a[i]; return (s / n) * 100; };
        setClip((p) => { const hi = Math.round(sum(h.l, 245, 255) * 10) / 10, lo = Math.round(sum(h.l, 0, 10) * 10) / 10; return p.hi === hi && p.lo === lo ? p : { hi, lo }; });
      } catch { /* 預覽還沒畫好就下一輪再看 */ }
    };
    const id = setInterval(tick, 500);
    tick();
    return () => clearInterval(id);
  }, [black, white]);
  const xOf = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return (e.clientX - r.left) / Math.max(1, r.width); };
  return (
    <div data-testid="live-hist">
      <canvas ref={ref} width={240} height={64} className="h-16 w-full touch-none rounded-lg bg-sunken" aria-label="預覽畫面的直方圖，左右兩端的三角可以拖曳調黑點與白點" data-testid="hist-canvas"
        onPointerDown={(e) => { const x = xOf(e); const bx = xFromBlack(black), wx = xFromWhite(white); const which = Math.abs(x - bx) <= Math.abs(x - wx) ? 'blackPoint' : 'whitePoint'; const near = which === 'blackPoint' ? Math.abs(x - bx) : Math.abs(x - wx); if (near > 0.12) return; drag.current = which; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 沒有實際指標時略過 */ } onStart(); onDrag(which, which === 'blackPoint' ? blackFromX(x) : whiteFromX(x)); }}
        onPointerMove={(e) => { if (drag.current) onDrag(drag.current, drag.current === 'blackPoint' ? blackFromX(xOf(e)) : whiteFromX(xOf(e))); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      <div className="mt-1 flex justify-between text-[11px]">
        <span className={clip.lo > 15 ? 'font-bold text-amber-700' : 'text-ink-mute'}>死黑 {clip.lo}%</span>
        <span className="text-ink-mute">灰＝亮度　紅綠藍＝各色　拖兩端三角＝黑白點</span>
        <span className={clip.hi > 5 ? 'font-bold text-amber-700' : 'text-ink-mute'}>爆掉 {clip.hi}%</span>
      </div>
    </div>
  );
}

function AdjustRow({ def, filter, dynamic, onStart, onChange, onReset, hold }: { def: AdjustDef; filter: ClipFilter; dynamic: boolean; onStart: (k: AdjustKey) => void; onChange: (k: AdjustKey, v: number, live: boolean) => void; onReset: (k: AdjustKey) => void; hold: (k: AdjustKey | null) => void }) {
  const v = adjustValue(filter, def.key);
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null && text.trim() !== '' && Number.isFinite(Number(text))) onChange(def.key, clampAdjust(def.key, Number(text)), false); setText(null); };
  // 鍵盤：上下切換滑桿、0 重設、Shift＋左右一次 ±5（單獨按左右是 ±1）
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).tagName !== 'INPUT' || (e.target as HTMLInputElement).type !== 'range') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); e.stopPropagation();
      const all = [...document.querySelectorAll<HTMLInputElement>('[data-testid="adjust-studio"] [data-testid^="adj-"] input[type="range"]')];
      const i = all.indexOf(e.target as HTMLInputElement);
      all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    } else if (e.key === '0') { e.preventDefault(); onReset(def.key); }
    else if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); onStart(def.key); onChange(def.key, clampAdjust(def.key, v + (e.key === 'ArrowRight' ? 5 : -5)), true); }
  };
  return (
    <div data-testid={`adj-${def.key}`} onKeyDown={onKey} className={v !== 0 || dynamic ? 'rounded-lg bg-brand-soft/30 px-1.5 py-1' : 'px-1.5 py-1'}>
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1" onDoubleClick={() => onReset(def.key)} title="雙擊重設；上下鍵切換、0 重設、Shift＋左右＝±5">
          <Slider label={dynamic ? `${def.label}（隨時間變化）` : def.label} value={v} min={def.min} max={def.max} format={def.format} onStart={() => onStart(def.key)} onChange={(n) => onChange(def.key, n, true)} />
        </div>
        <input aria-label={`${def.label}的數值`} data-testid={`adj-num-${def.key}`} className="h-6 w-12 shrink-0 rounded-md border border-line bg-surface px-1 text-center text-[11px] tabular-nums" inputMode="numeric" value={text ?? String(v)} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(null); (e.target as HTMLInputElement).blur(); } }} />
        <button type="button" aria-label={`按住看沒有${def.label}的樣子`} title="按住：暫時關掉這一條" data-testid={`adj-hold-${def.key}`} disabled={v === 0} className="shrink-0 select-none rounded-md px-1 py-0.5 text-[10px] font-bold text-ink-mute hover:bg-sunken disabled:opacity-20" onPointerDown={() => hold(def.key)} onPointerUp={() => hold(null)} onPointerLeave={() => hold(null)} onPointerCancel={() => hold(null)}>比較</button>
        <button type="button" aria-label={`重設${def.label}`} data-testid={`adj-reset-${def.key}`} disabled={v === 0} className="shrink-0 rounded-md p-1 text-ink-mute hover:bg-sunken disabled:opacity-20" onClick={() => onReset(def.key)}><RotateCcw className="size-3" /></button>
      </div>
    </div>
  );
}

/** 調整分頁：分組滑桿（重設、數字框）、整體縮放、自動調整、預設組合、我的預設、直方圖、歷程 */
export function AdjustStudio({ clipId, media, clip, filter, set, checkpoint }: { clipId: string; media: MediaItem; clip: { in: number; out: number; start?: number; speed?: number }; filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const toast = useToast();
  const setLook = useEditor.getState().setLook;
  const [hist, setHist] = useState<HistEntry[]>([]);
  const [mine, setMine] = useState<MyAdjust[]>(() => parseMyAdjusts(read(MINE_KEY)));
  const [name, setName] = useState('');
  const [strength, setStrength] = useState(100);
  const [open, setOpen] = useState<Record<string, boolean>>({ light: true, color: true, effect: true });
  const [auto, setAuto] = useState<{ values: Partial<Record<AdjustKey, number>>; reasons: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [layer, setLayer] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [kfKey, setKfKey] = useState<AdjustKey>('exposure');
  const [kfVal, setKfVal] = useState('0');
  const [all, setAll] = useState<{ id: string; label: string; values: Partial<Record<AdjustKey, number>>; reasons: string[] }[] | null>(null);
  const [allSkip, setAllSkip] = useState<Set<string>>(() => new Set());
  const [unify, setUnify] = useState(false);
  const time = useEditor((st) => st.time);
  const start = useRef<Partial<Record<AdjustKey, number>>>({});
  const mods = modifiedKeys(filter);
  useEffect(() => { setHist([]); setAuto(null); }, [clipId]);

  const patchFrom = (next: ClipFilter) => {
    const patch: Record<string, unknown> = {};
    for (const k of ADJUST_KEYS) if (adjustValue(next, k) !== adjustValue(filter, k)) patch[k] = (next as unknown as Record<string, unknown>)[k];
    return patch as Partial<ClipFilter>;
  };
  const record = (next: ClipFilter) => {
    let h = hist;
    for (const k of ADJUST_KEYS) { const a = adjustValue(filter, k), b = adjustValue(next, k); if (a !== b) h = pushHistory(h, k, a, b); }
    setHist(h);
  };
  const applyNext = (next: ClipFilter) => { const p = patchFrom(next); if (!Object.keys(p).length) return false; record(next); set(p); return true; };
  const onStart = (k: AdjustKey) => { start.current[k] = adjustValue(filter, k); checkpoint(); };
  const onChange = (k: AdjustKey, v: number, live: boolean) => {
    const from = live ? (start.current[k] ?? adjustValue(filter, k)) : adjustValue(filter, k);
    setHist((h) => pushHistory(h, k, from, v));
    set({ [k]: v === 0 && !['brightness', 'contrast', 'saturation', 'temperature', 'vignette', 'grain'].includes(k) ? undefined : v } as Partial<ClipFilter>, !live);
  };
  const onReset = (k: AdjustKey) => { applyNext(setAdjust(filter, k, 0)); };
  const clearAll = () => { if (applyNext(resetKeys(filter, ADJUST_KEYS))) toast('已把所有調整歸零（濾鏡、曲線、色輪不變），可按復原取消', 'success'); };
  const scale = filter.adjustScale ?? 100;
  const kf = normalizeKf(filter.adjustKf);
  const local = normalizeLocal(filter.local);
  const sourceT = Math.min(clip.out, Math.max(clip.in, clip.in + (time - (clip.start ?? 0)) * (clip.speed ?? 1)));
  const setLocal = (patch: Partial<LocalAdjust> | null, live = false) => { if (patch === null) return set({ local: undefined }); const base = { ...DEFAULT_LOCAL, ...(filter.local as Partial<LocalAdjust> | undefined) }; set({ local: { ...base, ...patch } }, !live); };

  const runAuto = async () => {
    setBusy(true);
    try {
      const hs = [];
      for (let i = 0; i < 5; i++) { const h = await sampleHistogram(media, clip.in + ((i + 0.5) / 5) * (clip.out - clip.in)); hs.push({ l: h.l, r: h.r, b: h.b }); }
      setAuto(autoAdjust(mergeHists(hs)));
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  const runAll = async () => {
    setBusy(true);
    try {
      const { data } = useEditor.getState();
      const rows: { id: string; label: string; hist: { l: ArrayLike<number>; r: ArrayLike<number>; b: ArrayLike<number> } }[] = [];
      for (const [i, c] of layoutMain(data.clips).entries()) {
        const m = data.media.find((x) => x.id === c.mediaId);
        if (!m || m.kind === 'audio') continue;
        const hs = [];
        for (let j = 0; j < 3; j++) { const h = await sampleHistogram(m, c.in + ((j + 0.5) / 3) * (c.out - c.in)); hs.push({ l: h.l, r: h.r, b: h.b }); }
        rows.push({ id: c.id, label: `片段 ${i + 1}：${m.name}`, hist: mergeHists(hs) });
      }
      const target = unify && rows.length ? [...rows.map((r) => meanLuma(r.hist))].sort((a, b) => a - b)[rows.length >> 1] : undefined;
      setAll(rows.map((r) => ({ id: r.id, label: r.label, ...autoAdjust(r.hist, { targetLuma: target }) })));
      setAllSkip(new Set());
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  const applyAll = () => {
    if (!all) return;
    const by = new Map(all.filter((r) => !allSkip.has(r.id) && Object.keys(r.values).length).map((r) => [r.id, r.values]));
    useEditor.getState().commit((d) => ({ ...d, clips: d.clips.map((c) => { const v = by.get(c.id); return v ? { ...c, filter: applySuggestion({ ...DEFAULT_CLIP_FILTER, ...c.filter }, v) } : c; }) }));
    toast(`已套用到 ${by.size} 個片段，可按復原取消`, 'success');
    setAll(null);
  };
  const tryFilter = (next: ClipFilter) => ({
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setLook({ tryLook: { id: clipId, filter: next } }); },
    onPointerLeave: () => setLook({ tryLook: null }),
  });
  const usePreset = (values: Partial<Record<AdjustKey, number>>) => (layer ? addAdjustPreset(filter, values, strength / 100) : applyAdjustPreset(filter, values, strength / 100));
  const hold = (k: AdjustKey | null) => setLook({ tryLook: k ? { id: clipId, filter: setAdjust(filter, k, 0) } : null });
  const done = (msg: string) => { setLook({ tryLook: null }); toast(msg, 'success'); };

  const saveMineList = (n: MyAdjust[]) => { setMine(n); write(MINE_KEY, n); };
  const saveMine = () => {
    const m = makeMyAdjust(uid(), name || `我的調整 ${mine.length + 1}`, filter);
    if (!m) return toast('目前沒有調整過任何滑桿，沒有東西可以存', 'info');
    const next = [m, ...mine].slice(0, 30); setMine(next); write(MINE_KEY, next); setName(''); toast(`已存成「${m.name}」`, 'success');
  };

  return (
    <div className="mt-4 space-y-4" data-testid="adjust-studio">
      <LiveHistogram black={adjustValue(filter, 'blackPoint')} white={adjustValue(filter, 'whitePoint')} onStart={() => { start.current.blackPoint = adjustValue(filter, 'blackPoint'); start.current.whitePoint = adjustValue(filter, 'whitePoint'); checkpoint(); }} onDrag={(k, v) => onChange(k, v, true)} />
      <div className="rounded-xl border border-line p-2.5">
        <Slider label="整體強度（所有調整一起縮放）" value={scale} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ adjustScale: v === 100 ? undefined : v }, false)} />
        <label className="mt-1.5 flex items-center gap-1.5 text-[11px]"><input type="checkbox" className="accent-brand" data-testid="scale-look" checked={!!filter.scaleLook} onChange={(e) => set({ scaleLook: e.target.checked || undefined })} />連曲線、選色、色輪也一起縮放</label>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">不改各條的值，只是整體按比例收回或加強；100% 是原樣。沒勾的話只縮放下面這些滑桿，濾鏡本身與調色檔不受影響。</p>
      </div>

      <div className="rounded-xl border border-line p-2.5" data-testid="auto-adjust">
        <div className="text-xs font-extrabold text-ink-soft">自動調整建議</div>
        <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={busy} data-testid="auto-run" onClick={() => void runAuto()}>{busy ? '分析中…' : '分析這個片段中間那一格'}</Button>
        {auto && (Object.keys(auto.values).length === 0
          ? <p className="mt-2 text-xs text-ink-mute" data-testid="auto-none">這一格看起來不需要大調整。</p>
          : <div className="mt-2" data-testid="auto-result">
            <ul className="space-y-0.5 text-[11px]">{auto.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
            <div className="mt-1 text-[11px] text-ink-mute">{(Object.keys(auto.values) as AdjustKey[]).map((k) => `${labelOf(k)} ${auto.values[k]! > 0 ? '+' : ''}${auto.values[k]}`).join('　')}</div>
            <Button size="sm" className="mt-2 w-full" data-testid="auto-apply" {...tryFilter(applySuggestion(filter, auto.values))} onClick={() => { applyNext(applySuggestion(filter, auto.values)); setAuto(null); done('已套用建議，可以再微調或按復原'); }}>套用建議（滑過可預覽）</Button>
          </div>)}
        <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={busy} data-testid="auto-all-run" onClick={() => void runAll()}>分析主軌全部片段</Button>
        <label className="mt-1.5 flex items-center gap-1.5 text-[11px]"><input type="checkbox" className="accent-brand" data-testid="auto-unify" checked={unify} onChange={(e) => setUnify(e.target.checked)} />統一明暗（以全部片段的中位數為目標，不是固定亮度）</label>
        {all && (all.every((r) => !Object.keys(r.values).length)
          ? <p className="mt-2 text-xs text-ink-mute" data-testid="auto-all-none">每個片段都不需要大調整。</p>
          : <div className="mt-2" data-testid="auto-all-result">
            <ul className="space-y-1">{all.map((r) => (
              <li key={r.id}><label className="flex items-center gap-2 text-[11px]"><input type="checkbox" disabled={!Object.keys(r.values).length} checked={!allSkip.has(r.id) && !!Object.keys(r.values).length} onChange={(e) => setAllSkip((x) => { const n = new Set(x); e.target.checked ? n.delete(r.id) : n.add(r.id); return n; })} /><span className="min-w-0 flex-1 truncate">{r.label}</span><span className="shrink-0 text-ink-mute">{Object.keys(r.values).length ? (Object.keys(r.values) as AdjustKey[]).map((k) => `${labelOf(k)}${r.values[k]! > 0 ? '+' : ''}${r.values[k]}`).join(' ') : '不用調'}</span></label></li>))}</ul>
            <Button size="sm" className="mt-2 w-full" data-testid="auto-all-apply" onClick={applyAll}>套用勾選的建議</Button>
          </div>)}
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">看原始畫面（單一片段取 5 個時間點、全部片段各取 3 個）的亮度與紅藍分布，只給建議，加在你現有的調整上。刻意拍成的暗調或偏色請不要套。</p>
      </div>

      <div data-testid="adjust-presets">
        <div className="mb-1.5 text-xs font-extrabold text-ink-soft">預設組合</div>
        <div className="flex flex-wrap gap-1.5">
          {ADJUST_PRESETS.map((p) => (
            <button key={p.id} type="button" title={p.hint} data-testid={`adj-preset-${p.id}`} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/50" {...tryFilter(usePreset(p.values))} onClick={() => { applyNext(usePreset(p.values)); done(layer ? `已疊加「${p.name}」` : `已套用「${p.name}」（取代目前所有調整，濾鏡、曲線、色輪不變）`); }}>{p.name}</button>
          ))}
        </div>
        <div className="mt-2"><Slider label="組合強度" value={strength} min={10} max={100} format={(v) => `${v}%`} onChange={setStrength} /></div>
        <label className="mt-1.5 flex items-center gap-1.5 text-[11px]"><input type="checkbox" className="accent-brand" data-testid="adj-layer" checked={layer} onChange={(e) => setLayer(e.target.checked)} />疊加在目前的調整上（不清掉原本的）</label>
        <div className="mt-3 text-xs font-extrabold text-ink-soft">我的調整預設</div>
        <div className="mt-1.5 flex gap-2">
          <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的調整預設名稱" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" data-testid="adj-mine-save" onClick={saveMine}>存目前的調整</Button>
        </div>
        <div className="mt-1.5 space-y-1">{mine.map((m) => (
          <div key={m.id} className="flex items-center gap-1.5 rounded-xl border border-line p-1.5 pl-3" data-testid={`adj-mine-${m.id}`}>
            {editing === m.id
              ? <input autoFocus className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1 text-xs" aria-label="新名稱" maxLength={16} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { saveMineList(renameMy(mine, m.id, draft)); setEditing(null); } if (e.key === 'Escape') setEditing(null); }} onBlur={() => { if (draft.trim()) saveMineList(renameMy(mine, m.id, draft)); setEditing(null); }} />
              : <button type="button" className="min-w-0 flex-1 truncate text-left text-xs font-bold" {...tryFilter(usePreset(m.values))} onClick={() => { applyNext(usePreset(m.values)); done(`已套用「${m.name}」`); }}>{m.name}<span className="ml-1 font-normal text-ink-mute">{Object.keys(m.values).length} 項</span></button>}
            <button type="button" className="rounded-lg p-1 text-[11px] font-bold text-ink-mute hover:bg-sunken" data-testid={`adj-mine-rename-${m.id}`} onClick={() => { setEditing(m.id); setDraft(m.name); }}>改名</button>
            <button type="button" className="rounded-lg p-1 text-[11px] font-bold text-ink-mute hover:bg-sunken" data-testid={`adj-mine-overwrite-${m.id}`} onClick={() => { const n = overwriteMy(mine, m.id, filter); if (n === mine) return toast('目前沒有調整過任何滑桿', 'info'); if (window.confirm(`用目前的調整取代「${m.name}」？`)) { saveMineList(n); toast(`已更新「${m.name}」`, 'success'); } }}>覆蓋</button>
            <button type="button" aria-label={`刪除 ${m.name}`} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" onClick={() => saveMineList(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3.5" /></button>
          </div>))}</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" disabled={!mine.length} data-testid="adj-mine-export" onClick={() => { const url = URL.createObjectURL(new Blob([exportMy(mine)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = '我的調整預設.silhouette-adjusts.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast(`已匯出 ${mine.length} 組`, 'success'); }}>匯出檔案</Button>
          <label className="flex cursor-pointer items-center justify-center rounded-xl border border-line px-2 py-1.5 text-xs font-bold hover:border-brand/50">匯入檔案<input type="file" accept=".json,application/json" className="sr-only" data-testid="adj-mine-import" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; const r = importMy(await file.text(), mine, uid); if (r.added) { saveMineList(r.list); toast(`已匯入 ${r.added} 組`, 'success'); } else toast('檔案裡沒有可用的預設，或已經放滿 30 組', 'info'); }} /></label>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">只存滑桿的值，不含濾鏡、曲線、色輪；存在這台裝置。</p>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="font-extrabold text-ink-soft" data-testid="adj-count">已調整 {mods.length} 條</span>
        <button type="button" className="font-bold text-brand disabled:opacity-30" disabled={!mods.length} data-testid="adj-clear" onClick={clearAll}>全部歸零</button>
      </div>
      {GROUPS.map((g) => (
        <details key={g.id} open={open[g.id]} onToggle={(e) => { const isOpen = (e.currentTarget as HTMLDetailsElement).open; setOpen((o) => ({ ...o, [g.id]: isOpen })); }} data-testid={`adj-group-${g.id}`}>
          <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">{g.label}<span className="ml-1 font-normal text-ink-mute">{(() => { const n = ADJUST_DEFS.filter((d) => d.group === g.id && adjustValue(filter, d.key) !== 0).length; return n ? `（動過 ${n} 條）` : ''; })()}</span></summary>
          <div className="mt-2 space-y-1.5">{ADJUST_DEFS.filter((d) => d.group === g.id).map((d) => <AdjustRow key={d.key} def={d} filter={filter} dynamic={!!kf?.[d.key]} onStart={onStart} onChange={onChange} onReset={onReset} hold={hold} />)}</div>
        </details>
      ))}

      <details data-testid="adj-kf" className="rounded-xl border border-line p-2.5">
        <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">隨時間變化（關鍵影格）{kf ? <span className="ml-1 font-normal text-ink-mute">（{Object.keys(kf).length} 條有關鍵影格）</span> : null}</summary>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">選一條滑桿，把播放頭移到想要的時間，輸入那一刻的值再按加入；兩點之間會慢慢變化。有關鍵影格的滑桿，上面那條滑桿的值不再生效，改依關鍵影格。</p>
        <div className="mt-2 flex gap-2">
          <select aria-label="要加關鍵影格的滑桿" data-testid="kf-key" className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-xs" value={kfKey} onChange={(e) => { setKfKey(e.target.value as AdjustKey); setKfVal(String(adjustValue(filter, e.target.value as AdjustKey))); }}>{ADJUST_DEFS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>
          <input aria-label="這一刻的值" data-testid="kf-val" className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-center text-xs" inputMode="numeric" value={kfVal} onChange={(e) => setKfVal(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" data-testid="kf-add" onClick={() => { const v = Number(kfVal); if (!Number.isFinite(v)) return toast('先輸入數字', 'info'); checkpoint(); set({ adjustKf: addKf(filter.adjustKf, kfKey, sourceT, clampAdjust(kfKey, v)) }); }}>在播放頭加入</Button>
        </div>
        {kf && <ul className="mt-2 space-y-1" data-testid="kf-list">{(Object.keys(kf) as AdjustKey[]).flatMap((k) => kf[k]!.map((p, i) => (
          <li key={`${k}${i}`} className="flex items-center gap-2 text-[11px]"><span className="min-w-0 flex-1 truncate">{labelOf(k)}　<span className="tabular-nums text-ink-mute">{formatTime(Math.max(0, (p.t - clip.in) / (clip.speed ?? 1)))} → {p.v}</span></span><button type="button" className="font-bold text-brand" aria-label={`刪除${labelOf(k)}的第 ${i + 1} 個關鍵影格`} data-testid={`kf-del-${k}-${i}`} onClick={() => { checkpoint(); set({ adjustKf: removeKf(filter.adjustKf, k, i) }); }}>刪除</button></li>)))}</ul>}
      </details>

      <details data-testid="adj-local" className="rounded-xl border border-line p-2.5" open={!!local}>
        <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">局部調整（漸層範圍）{local ? <span className="ml-1 font-normal text-ink-mute">（使用中）</span> : null}</summary>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">只在一塊漸層範圍裡多調曝光、對比、飽和度，例如壓暗天空、提亮臉部。範圍用下面的滑桿設定；只有主軌片段會顯示，疊加片段和有遮罩的片段不套用。</p>
        <div className="mt-2 flex gap-2">
          <select aria-label="範圍形狀" data-testid="local-shape" className="h-8 flex-1 rounded-lg border border-line bg-surface px-2 text-xs" value={(filter.local as LocalAdjust | undefined)?.shape ?? 'linear'} onChange={(e) => setLocal({ shape: e.target.value as 'linear' | 'radial' })}><option value="linear">線性（一條線以上或以下）</option><option value="radial">放射（圓形範圍）</option></select>
          <Button variant="secondary" size="sm" data-testid="local-off" disabled={!filter.local} onClick={() => setLocal(null)}>關閉</Button>
        </div>
        {(() => { const l = { ...DEFAULT_LOCAL, ...(filter.local as Partial<LocalAdjust> | undefined) }; const row = (key: keyof LocalAdjust, label: string, min: number, max: number, step: number, fmt?: (v: number) => string) => <Slider label={label} value={l[key] as number} min={min} max={max} step={step} format={fmt} onStart={checkpoint} onChange={(v) => setLocal({ [key]: v } as Partial<LocalAdjust>, true)} />; return (
          <div className="mt-2 space-y-2" data-testid="local-sliders">
            {row('exposure', '範圍內曝光', -100, 100, 1, (v) => `${v > 0 ? '+' : ''}${(v / 50).toFixed(1)} 級`)}
            {row('contrast', '範圍內對比', -50, 50, 1)}
            {row('saturation', '範圍內飽和度', -50, 50, 1)}
            {row('x', '位置（左右）', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
            {row('y', '位置（上下）', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
            {l.shape === 'linear' ? row('angle', '角度（0＝線以上是範圍）', -180, 180, 1, (v) => `${v}°`) : row('size', '範圍大小', 0.05, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
            {row('feather', '邊緣柔化', 0.02, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
            <label className="flex items-center gap-1.5 text-[11px]"><input type="checkbox" className="accent-brand" data-testid="local-invert" checked={!!l.invert} onChange={(e) => setLocal({ invert: e.target.checked || undefined })} />反轉範圍（調範圍以外的部分）</label>
            <button type="button" data-testid="local-show" className="w-full select-none rounded-lg border-2 border-line py-1.5 text-xs font-bold text-ink-soft hover:border-brand/50" onPointerDown={() => setLook({ tryLook: { id: clipId, filter: { ...filter, local: { ...l, exposure: -100, contrast: 0, saturation: -50 } } } })} onPointerUp={() => setLook({ tryLook: null })} onPointerLeave={() => setLook({ tryLook: null })} onPointerCancel={() => setLook({ tryLook: null })}>按住看範圍（範圍內變暗變灰）</button>
          </div>); })()}
      </details>

      {hist.length > 0 && (
        <div data-testid="adj-history">
          <div className="mb-1 text-xs font-extrabold text-ink-soft">最近調過的</div>
          <ul className="space-y-1">{hist.map((e) => (
            <li key={e.key} className="flex items-center gap-2 text-[11px]">
              <span className="min-w-0 flex-1 truncate">{labelOf(e.key)}　<span className="tabular-nums text-ink-mute">{e.from} → {e.to}</span></span>
              <button type="button" className="font-bold text-brand" data-testid={`adj-undo-${e.key}`} onClick={() => { applyNext(setAdjust(filter, e.key, e.from)); setHist((h) => dropHistory(h, e.key)); }}>退回</button>
            </li>))}</ul>
          <p className="mt-1 text-[11px] text-ink-mute">逐條退回到動之前的值；只記這次開著這個片段時的調整。</p>
        </div>
      )}
    </div>
  );
}
