import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { DEFAULT_FACE_OPTS, type KindMatch, FACE_ANIMS, FACE_LENGTHS, FACE_POS, FACE_SIZES, FACE_TONES, faceList, faceOver, faceSeries, faceWarnings, faceWidthRatio, removeFaces, replaceFaces, type FaceOpts, type FacePos, type ToneId } from '../../lib/stickerFace';
import { stickerDef, stickerUrl, STICKERS } from '../../lib/stickers';
import { aspectSize, totalDuration } from '../../lib/timeline';
import { formatTime } from '../../lib/format';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, putStickers, stickerAt, type StickerSound } from './stickerActions';

const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
export const FACE_OPTS_KEY = 'silhouette.faceOpts';
export const BADGE_OPTS_KEY = 'silhouette.badgeOpts';
export const POINTER_OPTS_KEY = 'silhouette.pointerOpts';
export const DECO_OPTS_KEY = 'silhouette.decoOpts';
export const readFaceOpts = (key = FACE_OPTS_KEY): FaceOpts => { try { return { ...DEFAULT_FACE_OPTS, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return DEFAULT_FACE_OPTS; } };

/** 表情設定：大小、時長、位置、動畫、臉色，真實比例預覽，一次加一排 */
export function FaceSettings({ opts, setOpts, previewId, sound, noun = '表情', toneLabel = '臉色', toneNote = '整張色相轉換，嘴巴與腮紅也會跟著變色', tid = 'face' }: { opts: FaceOpts; setOpts: (o: FaceOpts) => void; previewId: string | null; sound: StickerSound; noun?: string; toneLabel?: string; toneNote?: string; tid?: string }) {
  const toast = useToast();
  const aspect = useEditor((s) => s.data.aspect);
  const { width, height } = aspectSize(aspect, 1080);
  const [count, setCount] = useState(3);
  const [gap, setGap] = useState(1);
  const set = (p: Partial<FaceOpts>) => setOpts({ ...opts, ...p });
  const def = previewId ? stickerDef(previewId) : undefined;
  const over = faceOver(opts, 0);
  const pos = FACE_POS[opts.pos];
  const w = faceWidthRatio(over.scale ?? 1, width, height);
  const x = pos.x ?? 0.5, y = pos.y ?? 0.38;

  const addSeries = () => {
    if (!def) return toast(`先把滑鼠移到（或點一下）要用的${noun}`, 'info');
    if (!ensureUnlocked('sticker')) return;
    const st = useEditor.getState();
    const total = totalDuration(st.data);
    const rows = faceSeries(count, { at: st.time, gap, total });
    if (!rows.length) return toast('播放頭後面已經沒有位置了', 'info');
    const items = rows.map((r) => {
      const o = faceOver(opts, r.start);
      return stickerAt(def.id, r.start, { ...o, x: Math.min(0.92, Math.max(0.08, (o.x ?? 0.5) + r.dx)), y: o.y ?? 0.38 });
    });
    if (!putStickers(items)) return;
    void addSounds(items.map((s) => s.start), sound);
    toast(`已加上 ${items.length} 個「${def.name}」，每隔 ${gap} 秒一個`, 'success');
  };

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid={`${tid}-settings`}>
      <p className="font-extrabold text-ink-soft">加入前的設定（之後點表情都用這組）</p>
      <div className="flex gap-2">
        <div className="relative w-28 shrink-0 overflow-hidden rounded-lg bg-[#2b2d33]" style={{ aspectRatio: `${width} / ${height}` }} data-testid={`${tid}-preview`}>
          {def ? <img data-testid={`${tid}-preview-img`} src={stickerUrl(def)} alt={def.name} draggable={false} className="absolute" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, transform: 'translate(-50%,-50%)', filter: `hue-rotate(${over.hue ?? 0}deg)` }} /> : <span className="absolute inset-0 grid place-items-center px-1 text-center text-[10px] text-white/60">移到{noun}上預覽</span>}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-bold text-ink-soft">大小</span>
            {FACE_SIZES.map((s) => <button key={s.id} type="button" className={chip(opts.size === s.id)} data-testid={`${tid}-size-${s.id}`} onClick={() => set({ size: s.id })}>{s.label}</button>)}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-bold text-ink-soft">時長</span>
            {FACE_LENGTHS.map((l) => <button key={l} type="button" className={chip(opts.length === l)} data-testid={`${tid}-len-${l}`} onClick={() => set({ length: l })}>{l} 秒</button>)}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">位置<select aria-label={`${noun}位置`} data-testid={`${tid}-pos`} className={sel} value={opts.pos} onChange={(e) => set({ pos: e.target.value as FacePos })}>{Object.entries(FACE_POS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select></label>
        <label className="flex items-center gap-1">動畫<select aria-label={`${noun}動畫`} data-testid={`${tid}-anim`} className={sel} value={opts.anim} onChange={(e) => set({ anim: e.target.value as FaceOpts['anim'] })}>{FACE_ANIMS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center gap-1" data-testid={`${tid}-tones`}>
        <span className="font-bold text-ink-soft">{toneLabel}</span>
        {FACE_TONES.map((t) => <button key={t.id} type="button" className={chip(opts.tone === t.id)} data-testid={`${tid}-tone-${t.id}`} onClick={() => set({ tone: t.id as ToneId })}>{t.label}</button>)}
        <span className="text-ink-mute">{toneNote}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2" data-testid={`${tid}-series`}>
        <label className="flex items-center gap-1">一次加<input type="number" min={1} max={10} aria-label={`${noun}張數`} data-testid={`${tid}-count`} className="h-7 w-12 rounded-lg border border-line bg-surface px-1 text-[11px]" value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />個</label>
        <label className="flex items-center gap-1">每隔<input type="number" min={0.3} max={5} step={0.1} aria-label="間隔秒數" data-testid={`${tid}-gap`} className="h-7 w-14 rounded-lg border border-line bg-surface px-1 text-[11px]" value={gap} onChange={(e) => setGap(Math.min(5, Math.max(0.3, Number(e.target.value) || 1)))} />秒</label>
        <Button size="sm" variant="secondary" data-testid={`${tid}-add-series`} onClick={addSeries}>{def ? `加一排「${def.name}」` : '加一排'}</Button>
      </div>
    </div>
  );
}

/** 專案裡的表情清單：用量提醒、跳過去、批次換款、刪除 */
export function FaceList({ prefix = 'face-', noun = '表情', tid = 'face', category = 'face' }: { prefix?: KindMatch; noun?: string; tid?: string; category?: string }) {
  const toast = useToast();
  const stickers = useEditor((s) => s.data.stickers);
  const list = useMemo(() => faceList(stickers, prefix), [stickers, prefix]);
  const warnings = useMemo(() => faceWarnings(stickers, (id) => stickerDef(id)?.name ?? id, prefix, noun), [stickers, prefix, noun]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState(category === 'face' ? 'face-smile' : category === 'badge' ? 'badge-new' : category === 'deco' ? 'heart' : 'arrow-right');
  const ids = new Set([...picked].filter((id) => list.some((s) => s.id === id)));
  const faces = STICKERS.filter((s) => s.category === category);
  const counts = list.reduce<Record<string, number>>((m, s) => ({ ...m, [s.stickerId]: (m[s.stickerId] ?? 0) + 1 }), {});
  const apply = (label: string, fn: (d: typeof stickers) => typeof stickers, msg: string) => {
    if (!ensureUnlocked('sticker')) return;
    useEditor.getState().commit((d) => ({ ...d, stickers: fn(d.stickers) }));
    toast(msg, 'success');
    void label;
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <div className="mt-4 rounded-xl border border-line p-2.5 text-[11px]" data-testid={`${tid}-list`}>
      <div className="flex items-center justify-between">
        <p className="font-extrabold text-ink-soft">專案裡的{noun}（{list.length}）</p>
        {list.length > 0 && <button type="button" className="font-bold text-brand" data-testid={`${tid}-select-all`} onClick={() => setPicked(new Set(list.map((s) => s.id)))}>全選</button>}
      </div>
      {warnings.length > 0 && <ul className="mt-1.5 space-y-0.5 rounded-lg bg-amber-50 p-2 text-amber-800" data-testid={`${tid}-warnings`}>{warnings.map((w) => <li key={w}>⚠ {w}</li>)}</ul>}
      {list.length === 0 ? <p className="mt-1 text-ink-mute" data-testid={`${tid}-none`}>還沒有{noun}。</p> : (
        <>
          <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto">
            {list.map((s, i) => {
              const d = stickerDef(s.stickerId);
              return (
                <li key={s.id} className="flex items-center gap-1.5 rounded-lg bg-sunken px-2 py-1" data-testid={`${tid}-row-${i}`}>
                  <input type="checkbox" aria-label={`勾選這個${noun}`} className="accent-brand" data-testid={`${tid}-check-${i}`} checked={ids.has(s.id)} onChange={() => toggle(s.id)} />
                  {d && <img src={stickerUrl(d)} alt="" className="size-6" style={{ filter: s.hue ? `hue-rotate(${s.hue}deg)` : undefined }} />}
                  <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold" data-testid={`${tid}-go-${i}`} onClick={() => { useEditor.getState().setTime(s.start); useEditor.getState().select({ type: 'sticker', id: s.id }); }}>{d?.name ?? s.stickerId}{counts[s.stickerId] > 1 ? `（共 ${counts[s.stickerId]} 次）` : ''}</button>
                  <span className="shrink-0 tabular-nums text-ink-mute">{formatTime(s.start)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-ink-mute">勾選的換成</span>
            <select aria-label="換成哪一款" data-testid={`${tid}-target`} className={sel} value={target} onChange={(e) => setTarget(e.target.value)}>{faces.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
            <Button size="sm" variant="secondary" disabled={!ids.size} data-testid={`${tid}-replace`} onClick={() => { const r = replaceFaces(stickers, ids, target, prefix); r.changed ? apply('換款', () => replaceFaces(useEditor.getState().data.stickers, ids, target, prefix).stickers, `已換成「${stickerDef(target)?.name}」，共 ${r.changed} 個`) : toast('勾選的已經是這一款', 'info'); }}>換款</Button>
            <button type="button" className="ml-auto flex items-center gap-1 font-bold text-coral disabled:opacity-40" disabled={!ids.size} data-testid={`${tid}-delete`} onClick={() => { const r = removeFaces(stickers, ids, prefix); apply('刪除', () => removeFaces(useEditor.getState().data.stickers, ids, prefix).stickers, `已刪除 ${r.removed} 個${noun}`); setPicked(new Set()); }}><Trash2 className="size-3" />刪除（{ids.size}）</button>
          </div>
        </>
      )}
    </div>
  );
}
