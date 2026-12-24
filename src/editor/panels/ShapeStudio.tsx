import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { applyShapeOpts, DEFAULT_SHAPE_OPTS, layoutPoints, makeMyShape, MY_SHAPES_KEY, parseMyShapes, recolorShapes, removeShapes, reshape, SHAPE_PALETTES, SHAPE_POS, SHAPE_SIZES, shapeItemOver, shapeList, shapeWarnings, type MyShape, type PaletteId, type ShapeLayout, type ShapeOpts, type ShapePos } from '../../lib/shapeKit';
import { FACE_ANIMS } from '../../lib/stickerFace';
import { drawShape, newShape, shapeName, SHAPES } from '../../lib/shapes';
import { aspectSize } from '../../lib/timeline';
import { formatTime, uid } from '../../lib/format';
import type { ShapeKind, StickerItem, StickerShape } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

const OPTS_KEY = 'silhouette.shapeOpts';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const readOpts = (): ShapeOpts => { try { return { ...DEFAULT_SHAPE_OPTS, ...JSON.parse(read(OPTS_KEY) ?? '{}') }; } catch { return DEFAULT_SHAPE_OPTS; } };

/** 把圖形真的畫出來（跟影片裡用同一個畫法） */
function ShapeCanvas({ shape, width, height, at, scale = 1, className, testid }: { shape: StickerShape; width: number; height: number; at?: { x: number; y: number }; scale?: number; className?: string; testid?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = 2;
    c.width = width * dpr; c.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width * (at?.x ?? 0.5), height * (at?.y ?? 0.5));
    const w = at ? Math.min(width, height) * 0.3 * scale : Math.min(width * 0.8, (height * 0.8) / Math.max(0.3, shape.ratio));
    drawShape(ctx, shape, w);
  }, [shape, width, height, at, scale]);
  return <canvas ref={ref} data-testid={testid} className={className} style={{ width, height }} />;
}

/** 圖形：真實預覽的按鈕、加入前設定、一次放多個、我的圖形樣式、專案圖形清單 */
export function ShapeStudio() {
  const toast = useToast();
  const aspect = useEditor((s) => s.data.aspect);
  const stickers = useEditor((s) => s.data.stickers);
  const { width, height } = aspectSize(aspect, 1080);
  const [opts, setOpts] = useState<ShapeOpts>(readOpts);
  const [hover, setHover] = useState<ShapeKind>('arrow');
  const [count, setCount] = useState(3);
  const [layout, setLayout] = useState<ShapeLayout>('row');
  const [mine, setMine] = useState<MyShape[]>(() => parseMyShapes(read(MY_SHAPES_KEY)));
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState<ShapeKind>('circle');
  const set = (p: Partial<ShapeOpts>) => { const n = { ...opts, ...p }; setOpts(n); write(OPTS_KEY, n); };
  const shapeOf = (k: ShapeKind) => applyShapeOpts(newShape(k), opts);
  const scale = SHAPE_SIZES.find((s) => s.id === opts.size)?.scale ?? 1.4;
  const pos = SHAPE_POS[opts.pos];
  const previewShape = useMemo(() => applyShapeOpts(newShape(hover), opts), [hover, opts]);
  const list = useMemo(() => shapeList(stickers), [stickers]);
  const warnings = useMemo(() => shapeWarnings(stickers, shapeName), [stickers]);
  const ids = new Set([...picked].filter((id) => list.some((s) => s.id === id)));

  const put = (items: StickerItem[]) => {
    if (!items.length || !ensureUnlocked('sticker')) return false;
    const { commit, select } = useEditor.getState();
    commit((d) => ({ ...d, stickers: [...d.stickers, ...items] }));
    select({ type: 'sticker', id: items[items.length - 1].id });
    return true;
  };
  const make = (shape: StickerShape, at: { x: number; y: number }, over = {}): StickerItem => {
    const t = useEditor.getState().time;
    return { id: uid(), stickerId: `shape:${shape.kind}`, shape, rotation: 0, ...shapeItemOver(shape.kind, opts, t), ...at, ...over };
  };
  const add = (kind: ShapeKind) => { if (put([make(shapeOf(kind), { x: pos.x, y: pos.y })])) toast(`已加入「${shapeName(kind)}」`, 'success'); };
  const addMany = () => {
    const pts = layoutPoints(count, layout, pos.x, pos.y, width / height);
    if (put(pts.map((p) => make(shapeOf(hover), p)))) toast(`已排上 ${pts.length} 個「${shapeName(hover)}」`, 'success');
  };
  const saveMine = (next: MyShape[]) => { setMine(next); write(MY_SHAPES_KEY, next); };
  const saveCurrent = () => {
    const st = useEditor.getState();
    const s = st.selected.filter((x) => x.type === 'sticker').map((x) => st.data.stickers.find((y) => y.id === x.id)).find((y) => y?.shape);
    const m = s && makeMyShape(s, name, uid());
    if (!m) return toast('先在時間軸或預覽選一個圖形', 'info');
    saveMine([m, ...mine].slice(0, 30)); setName('');
    toast(`已存成「${m.name}」（只存在這台電腦）`, 'success');
  };
  const addMine = (m: MyShape) => { if (put([make({ ...m.shape }, { x: pos.x, y: pos.y }, { scale: m.scale, end: useEditor.getState().time + m.length })])) toast(`已加入「${m.name}」`, 'success'); };
  const apply = (fn: (d: StickerItem[]) => StickerItem[], msg: string) => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: fn(d.stickers) }));
    toast(msg, 'success');
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="mt-3 space-y-3" data-testid="shape-studio">
      <div className="grid grid-cols-4 gap-1.5" data-testid="shape-grid">
        {SHAPES.map((s) => (
          <button key={s.kind} type="button" data-testid={`shape-${s.kind}`} className="flex flex-col items-center gap-0.5 rounded-xl border border-line bg-[#2b2d33] pb-1 text-[10px] font-bold text-white/80 hover:border-brand" onMouseEnter={() => setHover(s.kind)} onFocus={() => setHover(s.kind)} onClick={() => { setHover(s.kind); add(s.kind); }}>
            <ShapeCanvas shape={shapeOf(s.kind)} width={64} height={44} />
            {s.name}
          </button>
        ))}
      </div>

      <div className="space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid="shape-settings">
        <p className="font-extrabold text-ink-soft">加入前的設定（之後點圖形都用這組）</p>
        <div className="flex gap-2">
          <div className="relative w-28 shrink-0 overflow-hidden rounded-lg bg-[#2b2d33]" style={{ aspectRatio: `${width} / ${height}` }} data-testid="shape-preview">
            <ShapeCanvas shape={previewShape} width={112} height={Math.round((112 * height) / width)} at={{ x: pos.x, y: pos.y }} scale={scale} className="absolute inset-0" testid="shape-preview-canvas" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1"><span className="font-bold text-ink-soft">大小</span>{SHAPE_SIZES.map((s) => <button key={s.id} type="button" className={chip(opts.size === s.id)} data-testid={`shape-size-${s.id}`} onClick={() => set({ size: s.id })}>{s.label}</button>)}</div>
            <div className="flex flex-wrap items-center gap-1"><span className="font-bold text-ink-soft">時長</span>{[1.5, 3, 5].map((l) => <button key={l} type="button" className={chip(opts.length === l)} data-testid={`shape-len-${l}`} onClick={() => set({ length: l })}>{l} 秒</button>)}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">位置<select aria-label="圖形位置" data-testid="shape-pos" className={sel} value={opts.pos} onChange={(e) => set({ pos: e.target.value as ShapePos })}>{Object.entries(SHAPE_POS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select></label>
          <label className="flex items-center gap-1">動畫<select aria-label="圖形動畫" data-testid="shape-anim" className={sel} value={opts.anim} onChange={(e) => set({ anim: e.target.value as ShapeOpts['anim'] })}>{FACE_ANIMS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
          <label className="flex items-center gap-1">樣式<select aria-label="外框或填滿" data-testid="shape-fill" className={sel} value={opts.fill} onChange={(e) => set({ fill: e.target.value as ShapeOpts['fill'] })}><option value="auto">依形狀</option><option value="outline">外框</option><option value="filled">填滿</option></select></label>
        </div>
        <label className="flex items-center gap-2">粗細<input type="range" aria-label="線條粗細" data-testid="shape-thick" min={2} max={20} value={opts.thickness} onChange={(e) => set({ thickness: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-5 tabular-nums">{opts.thickness}</span></label>
        <div className="flex flex-wrap items-center gap-1" data-testid="shape-palettes">
          <span className="font-bold text-ink-soft">配色</span>
          <button type="button" className={chip(opts.palette === null)} data-testid="shape-pal-default" onClick={() => set({ palette: null })}>各自預設</button>
          {SHAPE_PALETTES.map((p) => <button key={p.id} type="button" className={chip(opts.palette === p.id)} data-testid={`shape-pal-${p.id}`} onClick={() => set({ palette: p.id as PaletteId })}>{p.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2" data-testid="shape-multi">
          <label className="flex items-center gap-1">一次放<input type="number" min={2} max={10} aria-label="圖形個數" data-testid="shape-count" className="h-7 w-12 rounded-lg border border-line bg-surface px-1" value={count} onChange={(e) => setCount(Math.min(10, Math.max(2, Number(e.target.value) || 2)))} />個</label>
          <select aria-label="排法" data-testid="shape-layout" className={sel} value={layout} onChange={(e) => setLayout(e.target.value as ShapeLayout)}><option value="row">橫排</option><option value="col">直排</option><option value="ring">環狀</option></select>
          <Button size="sm" variant="secondary" data-testid="shape-add-many" onClick={addMany}>放「{shapeName(hover)}」</Button>
        </div>
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="shape-mine">
        <p className="font-extrabold text-ink-soft">我的圖形樣式（{mine.length}）</p>
        <div className="mt-1.5 flex gap-2">
          <input aria-label="樣式名稱" data-testid="shape-mine-name" maxLength={12} placeholder="名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <Button size="sm" variant="secondary" data-testid="shape-mine-save" onClick={saveCurrent}>存選取的圖形</Button>
        </div>
        <p className="mt-1 text-ink-mute">連形狀、顏色、粗細、漸層、大小、時長一起存，存在這台電腦。</p>
        {mine.length > 0 && <ul className="mt-1.5 space-y-1">{mine.map((m, i) => (
          <li key={m.id} className="flex items-center gap-2 rounded-lg bg-sunken px-2 py-1" data-testid={`shape-mine-${i}`}>
            <ShapeCanvas shape={m.shape} width={36} height={26} />
            <span className="min-w-0 flex-1 truncate"><b>{m.name}</b><span className="text-ink-mute">　{shapeName(m.shape.kind)}</span></span>
            <button type="button" className="font-bold text-brand" data-testid={`shape-mine-add-${i}`} onClick={() => addMine(m)}>加到影片</button>
            <button type="button" aria-label={`刪除${m.name}`} className="text-ink-mute hover:text-coral" onClick={() => saveMine(mine.filter((x) => x.id !== m.id))}><Trash2 className="size-3" /></button>
          </li>))}</ul>}
      </div>

      <div className="rounded-xl border border-line p-2.5 text-[11px]" data-testid="shape-list">
        <div className="flex items-center justify-between"><p className="font-extrabold text-ink-soft">專案裡的圖形（{list.length}）</p>{list.length > 0 && <button type="button" className="font-bold text-brand" data-testid="shape-select-all" onClick={() => setPicked(new Set(list.map((s) => s.id)))}>全選</button>}</div>
        {warnings.length > 0 && <ul className="mt-1.5 space-y-0.5 rounded-lg bg-amber-50 p-2 text-amber-800" data-testid="shape-warnings">{warnings.map((w) => <li key={w}>⚠ {w}</li>)}</ul>}
        {list.length === 0 ? <p className="mt-1 text-ink-mute" data-testid="shape-none">還沒有圖形。</p> : (
          <>
            <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto">{list.map((s, i) => (
              <li key={s.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1" data-testid={`shape-row-${i}`}>
                <input type="checkbox" aria-label="勾選這個圖形" className="accent-brand" data-testid={`shape-check-${i}`} checked={ids.has(s.id)} onChange={() => toggle(s.id)} />
                <ShapeCanvas shape={s.shape!} width={32} height={22} />
                <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`shape-go-${i}`} onClick={() => { useEditor.getState().setTime(s.start); useEditor.getState().select({ type: 'sticker', id: s.id }); }}>{shapeName(s.shape!.kind)}</button>
                <span className="shrink-0 tabular-nums text-ink-mute">{formatTime(s.start)}</span>
              </li>))}</ul>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink-mute">勾選的換成</span>
              <select aria-label="換成哪種圖形" data-testid="shape-target" className={sel} value={target} onChange={(e) => setTarget(e.target.value as ShapeKind)}>{SHAPES.map((s) => <option key={s.kind} value={s.kind}>{s.name}</option>)}</select>
              <Button size="sm" variant="secondary" disabled={!ids.size} data-testid="shape-replace" onClick={() => { const r = reshape(stickers, ids, target, (k) => newShape(k).ratio); r.changed ? apply((d) => reshape(d, ids, target, (k) => newShape(k).ratio).stickers, `已換成「${shapeName(target)}」，共 ${r.changed} 個`) : toast('勾選的已經是這種', 'info'); }}>換形狀</Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-ink-mute">換色：</span>
              {SHAPE_PALETTES.map((p) => <button key={p.id} type="button" className="rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft hover:text-brand disabled:opacity-40" disabled={!ids.size} data-testid={`shape-recolor-${p.id}`} onClick={() => { const r = recolorShapes(stickers, ids, p.id); r.changed ? apply((d) => recolorShapes(d, ids, p.id).stickers, `已替 ${r.changed} 個圖形換色`) : toast('它們本來就是這個配色', 'info'); }}>{p.label}</button>)}
              <button type="button" className="ml-auto flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={!ids.size} data-testid="shape-delete" onClick={() => { const r = removeShapes(stickers, ids); apply((d) => removeShapes(d, ids).stickers, `已刪除 ${r.removed} 個圖形`); setPicked(new Set()); }}><Trash2 className="size-3" />刪除（{ids.size}）</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
