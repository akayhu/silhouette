import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { ADJUST_DEFS, ADJUST_KEYS, ADJUST_PRESETS, adjustValue, applyAdjustPreset, applySuggestion, autoAdjust, clampAdjust, GROUPS, makeMyAdjust, modifiedKeys, parseMyAdjusts, pushHistory, resetKeys, setAdjust, dropHistory, type AdjustDef, type AdjustKey, type HistEntry, type MyAdjust } from '../../lib/adjustKit';
import { sampleHistogram } from '../../lib/colorSample';
import { type ClipFilter } from '../../lib/filters';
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

/** 預覽畫面的即時直方圖（亮度與紅綠藍），看拖滑桿時有沒有爆掉或死黑 */
function LiveHistogram() {
  const ref = useRef<HTMLCanvasElement>(null);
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
          for (let i = 0; i < 256; i++) { const x = (i / 255) * W, y = H - Math.min(1, a[i] / peak) * (H - 2); i ? g.lineTo(x, y) : g.moveTo(x, y); }
          if (fill) { g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fillStyle = color; g.fill(); } else { g.strokeStyle = color; g.lineWidth = 1; g.stroke(); }
        };
        line(h.l, 'rgba(120,120,130,0.35)', true);
        line(h.r, 'rgba(230,70,70,0.8)'); line(h.g, 'rgba(60,170,90,0.8)'); line(h.b, 'rgba(70,110,230,0.8)');
        const n = Math.max(1, h.count);
        const sum = (a: Uint32Array, f: number, t: number) => { let s = 0; for (let i = f; i <= t; i++) s += a[i]; return (s / n) * 100; };
        setClip((p) => { const hi = Math.round(sum(h.l, 245, 255) * 10) / 10, lo = Math.round(sum(h.l, 0, 10) * 10) / 10; return p.hi === hi && p.lo === lo ? p : { hi, lo }; });
      } catch { /* 預覽還沒畫好就下一輪再看 */ }
    };
    const id = setInterval(tick, 500);
    tick();
    return () => clearInterval(id);
  }, []);
  return (
    <div data-testid="live-hist">
      <canvas ref={ref} width={240} height={56} className="h-14 w-full rounded-lg bg-sunken" aria-label="預覽畫面的直方圖" />
      <div className="mt-1 flex justify-between text-[11px]">
        <span className={clip.lo > 15 ? 'font-bold text-amber-700' : 'text-ink-mute'}>死黑 {clip.lo}%</span>
        <span className="text-ink-mute">灰＝亮度　紅綠藍＝各色</span>
        <span className={clip.hi > 5 ? 'font-bold text-amber-700' : 'text-ink-mute'}>爆掉 {clip.hi}%</span>
      </div>
    </div>
  );
}

function AdjustRow({ def, filter, onStart, onChange, onReset }: { def: AdjustDef; filter: ClipFilter; onStart: (k: AdjustKey) => void; onChange: (k: AdjustKey, v: number, live: boolean) => void; onReset: (k: AdjustKey) => void }) {
  const v = adjustValue(filter, def.key);
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null && text.trim() !== '' && Number.isFinite(Number(text))) onChange(def.key, clampAdjust(def.key, Number(text)), false); setText(null); };
  return (
    <div data-testid={`adj-${def.key}`} className={v !== 0 ? 'rounded-lg bg-brand-soft/30 px-1.5 py-1' : 'px-1.5 py-1'}>
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1" onDoubleClick={() => onReset(def.key)} title="雙擊重設">
          <Slider label={def.label} value={v} min={def.min} max={def.max} format={def.format} onStart={() => onStart(def.key)} onChange={(n) => onChange(def.key, n, true)} />
        </div>
        <input aria-label={`${def.label}的數值`} data-testid={`adj-num-${def.key}`} className="h-6 w-12 shrink-0 rounded-md border border-line bg-surface px-1 text-center text-[11px] tabular-nums" inputMode="numeric" value={text ?? String(v)} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(null); (e.target as HTMLInputElement).blur(); } }} />
        <button type="button" aria-label={`重設${def.label}`} data-testid={`adj-reset-${def.key}`} disabled={v === 0} className="shrink-0 rounded-md p-1 text-ink-mute hover:bg-sunken disabled:opacity-20" onClick={() => onReset(def.key)}><RotateCcw className="size-3" /></button>
      </div>
    </div>
  );
}

/** 調整分頁：分組滑桿（重設、數字框）、整體縮放、自動調整、預設組合、我的預設、直方圖、歷程 */
export function AdjustStudio({ clipId, media, clip, filter, set, checkpoint }: { clipId: string; media: MediaItem; clip: { in: number; out: number }; filter: ClipFilter; set: (patch: Partial<ClipFilter>, record?: boolean) => void; checkpoint: () => void }) {
  const toast = useToast();
  const setLook = useEditor.getState().setLook;
  const [hist, setHist] = useState<HistEntry[]>([]);
  const [mine, setMine] = useState<MyAdjust[]>(() => parseMyAdjusts(read(MINE_KEY)));
  const [name, setName] = useState('');
  const [strength, setStrength] = useState(100);
  const [open, setOpen] = useState<Record<string, boolean>>({ light: true, color: true, effect: true });
  const [auto, setAuto] = useState<{ values: Partial<Record<AdjustKey, number>>; reasons: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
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

  const runAuto = async () => {
    setBusy(true);
    try { const h = await sampleHistogram(media, clip.in + (clip.out - clip.in) / 2); setAuto(autoAdjust({ l: h.l, r: h.r, b: h.b })); }
    catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  const tryFilter = (next: ClipFilter) => ({
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setLook({ tryLook: { id: clipId, filter: next } }); },
    onPointerLeave: () => setLook({ tryLook: null }),
  });
  const done = (msg: string) => { setLook({ tryLook: null }); toast(msg, 'success'); };

  const saveMine = () => {
    const m = makeMyAdjust(uid(), name || `我的調整 ${mine.length + 1}`, filter);
    if (!m) return toast('目前沒有調整過任何滑桿，沒有東西可以存', 'info');
    const next = [m, ...mine].slice(0, 30); setMine(next); write(MINE_KEY, next); setName(''); toast(`已存成「${m.name}」`, 'success');
  };

  return (
    <div className="mt-4 space-y-4" data-testid="adjust-studio">
      <LiveHistogram />
      <div className="rounded-xl border border-line p-2.5">
        <Slider label="整體強度（所有調整一起縮放）" value={scale} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ adjustScale: v === 100 ? undefined : v }, false)} />
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">不改各條滑桿的值，只是整體按比例收回或加強；100% 是原樣。</p>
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
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">看原始畫面的亮度與紅藍分布，只給建議，加在你現有的調整上。刻意拍成的暗調或偏色請不要套。</p>
      </div>

      <div data-testid="adjust-presets">
        <div className="mb-1.5 text-xs font-extrabold text-ink-soft">預設組合</div>
        <div className="flex flex-wrap gap-1.5">
          {ADJUST_PRESETS.map((p) => (
            <button key={p.id} type="button" title={p.hint} data-testid={`adj-preset-${p.id}`} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/50" {...tryFilter(applyAdjustPreset(filter, p.values, strength / 100))} onClick={() => { applyNext(applyAdjustPreset(filter, p.values, strength / 100)); done(`已套用「${p.name}」（會取代目前所有調整，濾鏡、曲線、色輪不變）`); }}>{p.name}</button>
          ))}
        </div>
        <div className="mt-2"><Slider label="組合強度" value={strength} min={10} max={100} format={(v) => `${v}%`} onChange={setStrength} /></div>
        <div className="mt-3 text-xs font-extrabold text-ink-soft">我的調整預設</div>
        <div className="mt-1.5 flex gap-2">
          <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的調整預設名稱" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" data-testid="adj-mine-save" onClick={saveMine}>存目前的調整</Button>
        </div>
        <div className="mt-1.5 space-y-1">{mine.map((m) => (
          <div key={m.id} className="flex items-center gap-2 rounded-xl border border-line p-1.5 pl-3" data-testid={`adj-mine-${m.id}`}>
            <button type="button" className="min-w-0 flex-1 truncate text-left text-xs font-bold" {...tryFilter(applyAdjustPreset(filter, m.values, strength / 100))} onClick={() => { applyNext(applyAdjustPreset(filter, m.values, strength / 100)); done(`已套用「${m.name}」`); }}>{m.name}<span className="ml-1 font-normal text-ink-mute">{Object.keys(m.values).length} 項</span></button>
            <button type="button" aria-label={`刪除 ${m.name}`} className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" onClick={() => { const n = mine.filter((x) => x.id !== m.id); setMine(n); write(MINE_KEY, n); }}><Trash2 className="size-3.5" /></button>
          </div>))}</div>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">只存滑桿的值，不含濾鏡、曲線、色輪；存在這台裝置。</p>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="font-extrabold text-ink-soft" data-testid="adj-count">已調整 {mods.length} 條</span>
        <button type="button" className="font-bold text-brand disabled:opacity-30" disabled={!mods.length} data-testid="adj-clear" onClick={clearAll}>全部歸零</button>
      </div>
      {GROUPS.map((g) => (
        <details key={g.id} open={open[g.id]} onToggle={(e) => { const isOpen = (e.currentTarget as HTMLDetailsElement).open; setOpen((o) => ({ ...o, [g.id]: isOpen })); }} data-testid={`adj-group-${g.id}`}>
          <summary className="cursor-pointer text-xs font-extrabold text-ink-soft">{g.label}<span className="ml-1 font-normal text-ink-mute">{(() => { const n = ADJUST_DEFS.filter((d) => d.group === g.id && adjustValue(filter, d.key) !== 0).length; return n ? `（動過 ${n} 條）` : ''; })()}</span></summary>
          <div className="mt-2 space-y-1.5">{ADJUST_DEFS.filter((d) => d.group === g.id).map((d) => <AdjustRow key={d.key} def={d} filter={filter} onStart={onStart} onChange={onChange} onReset={onReset} />)}</div>
        </details>
      ))}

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
