import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, Pencil, Trash2, Upload } from 'lucide-react';
import { cleanFolder, cleanName, cleanProcess, comboLayout, DEFAULT_OWN_OPTS, DEFAULT_PROCESS, duplicateCombo, filterOwn, folderList, formatBytes, isGif, MAX_OWN_STICKERS, moveCombo, ownItemOver, ownUsage, OWN_POS, OWN_SIZES, packBundle, remapCombos, renameCombo, sortOwn, swapOwn, totalBytes, unpackBundle, type OwnOpts, type OwnPos, type OwnSort, type ProcessOpts } from '../../lib/ownKit';
import { FACE_ANIMS } from '../../lib/stickerFace';
import { drawShape } from '../../lib/shapes';
import { stickerImage } from '../../lib/stickers';
import { makeCombo, parseCombos, type Combo } from '../../lib/stickerTools';
import { aspectSize } from '../../lib/timeline';
import { uid } from '../../lib/format';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';
import { addSounds, BUILTIN_COMBOS, putCombo, stickerAt, type StickerSound } from './stickerActions';
import { addOwn, exportOwnStickers, importOwnStickers, listOwn, ownMedia, previewOwn, removeOwn, updateOwn, type OwnSticker } from './stickerLibrary';
import { withMedia } from './transcriptActions';

const COMBO_KEY = 'silhouette.stickerCombos';
const OPTS_KEY = 'silhouette.ownOpts';
const PROC_KEY = 'silhouette.ownProcess';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存不了就只在這次有效 */ } };
const sel = 'h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]';
const chip = (on: boolean) => `rounded-lg px-2 py-1 text-[11px] font-bold ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const loadJson = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(read(k) ?? '{}') }; } catch { return d; } };
type Own = OwnSticker & { url: string; bytes: number };

/** 組合縮圖：照原本的位置與大小把裡面的貼紙、圖形畫小小一張 */
function ComboThumb({ combo }: { combo: Combo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const aspect = useEditor((s) => s.data.aspect);
  const [tick, setTick] = useState(0);
  const { width, height } = aspectSize(aspect, 1080);
  const w = 72, h = Math.round((72 * height) / width);
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    const dpr = 2;
    c.width = w * dpr; c.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#2b2d33'; g.fillRect(0, 0, w, h);
    const base = Math.min(w, h);
    comboLayout(combo).forEach((l, i) => {
      const it = combo.items[i];
      g.save();
      g.translate(it.x * w, it.y * h);
      g.rotate((l.rotation * Math.PI) / 180);
      g.globalAlpha = it.opacity ?? 1;
      const size = l.size * base;
      if (l.kind === 'shape' && it.shape) drawShape(g, it.shape, size);
      else if (l.kind === 'sticker') { const img = stickerImage(l.stickerId, () => setTick((n) => n + 1)); if (img) g.drawImage(img, -size / 2, -size / 2, size, size); }
      else { g.strokeStyle = l.kind === 'mine' ? '#ffcc00' : '#ffffff88'; g.setLineDash([3, 2]); g.strokeRect(-size / 2, -size / 2, size, size); }
      g.restore();
    });
  }, [combo, w, h, tick]);
  return <canvas ref={ref} data-testid="combo-thumb" className="shrink-0 rounded" style={{ width: w, height: h }} />;
}

/** 我的：貼紙庫（分類、搜尋、排序、改名、批次）、上傳處理、加入前設定、組合管理、備份、專案用量 */
export function MineStudio({ sound, soundPicker }: { sound: StickerSound; soundPicker: React.ReactNode }) {
  const toast = useToast();
  const stickers = useEditor((s) => s.data.stickers);
  const fileInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [own, setOwn] = useState<Own[]>([]);
  const [combos, setCombos] = useState<Combo[]>(() => parseCombos(read(COMBO_KEY)));
  const [opts, setOpts] = useState<OwnOpts>(() => loadJson(OPTS_KEY, DEFAULT_OWN_OPTS));
  const [proc, setProc] = useState<ProcessOpts>(() => cleanProcess(loadJson(PROC_KEY, DEFAULT_PROCESS)));
  const [staged, setStaged] = useState<File[]>([]);
  const [stagedUrl, setStagedUrl] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('all');
  const [sort, setSort] = useState<OwnSort>('new');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [moveTo, setMoveTo] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [name, setName] = useState('');
  const [swapFrom, setSwapFrom] = useState('');
  const [swapTo, setSwapTo] = useState('');
  const setO = (p: Partial<OwnOpts>) => { const n = { ...opts, ...p }; setOpts(n); write(OPTS_KEY, n); };
  const setP = (p: Partial<ProcessOpts>) => { const n = cleanProcess({ ...proc, ...p }); setProc(n); write(PROC_KEY, n); };

  const refresh = useCallback(() => listOwn().then((list) => setOwn((old) => { old.forEach((o) => URL.revokeObjectURL(o.url)); return list.map((o) => ({ ...o, bytes: o.blob.size, url: URL.createObjectURL(o.blob) })); }), () => setOwn([])), []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { let dead = false; if (!staged.length) { setStagedUrl(null); return; } void previewOwn(staged[0], proc).then((u) => { if (dead) URL.revokeObjectURL(u); else setStagedUrl((old) => { if (old) URL.revokeObjectURL(old); return u; }); }, () => setStagedUrl(null)); return () => { dead = true; }; }, [staged, proc]);

  const shown = useMemo(() => sortOwn(filterOwn(own, query, folder), sort), [own, query, folder, sort]);
  const folders = useMemo(() => folderList(own), [own]);
  const usage = useMemo(() => ownUsage(stickers, own.map((o) => o.id)), [stickers, own]);
  const ids = new Set([...picked].filter((id) => own.some((o) => o.id === id)));
  const used = Object.keys(usage.counts);

  const upload = async () => {
    const room = MAX_OWN_STICKERS - own.length;
    let ok = 0;
    for (const f of staged.slice(0, Math.max(0, room))) { try { await addOwn(f, proc); ok++; } catch { toast(`讀不了「${f.name}」`, 'error'); } }
    if (ok) toast(`已加入 ${ok} 張到我的貼紙${staged.some(isGif) ? '（GIF 只存第一格）' : ''}`, 'success');
    else if (room <= 0) toast(`最多 ${MAX_OWN_STICKERS} 張，先刪掉不用的`, 'info');
    setStaged([]);
    void refresh();
  };
  const add = async (o: Own) => {
    if (!ensureUnlocked('sticker')) return;
    const media = await ownMedia(o);
    const { time, data, commit, select } = useEditor.getState();
    const n = data.stickers.filter((s) => !s.effect && time >= s.start && time < s.end).length;
    const base = ownItemOver(opts, time);
    const item = stickerAt(`my:${o.id}`, time, { ...base, x: base.x + ((n % 3) - 1) * 0.18 * Math.min(1, n), mediaId: media.id });
    commit((d) => withMedia({ ...d, stickers: [...d.stickers, item] }, media));
    select({ type: 'sticker', id: item.id });
    void addSounds([item.start], sound);
    void updateOwn(o.id, { used: (o.used ?? 0) + 1, usedAt: Date.now() }).then(refresh);
  };
  const doRename = async (o: Own) => { await updateOwn(o.id, { name: cleanName(renameText) }); setRenaming(null); void refresh(); };
  const move = async () => {
    const f = cleanFolder(moveTo);
    for (const id of ids) await updateOwn(id, { folder: f });
    toast(f ? `已把 ${ids.size} 張移到「${f}」` : `已把 ${ids.size} 張移出資料夾`, 'success');
    setMoveTo(''); setPicked(new Set()); void refresh();
  };
  const removeMany = async () => {
    for (const id of ids) await removeOwn(id);
    toast(`已刪除 ${ids.size} 張`, 'success');
    setPicked(new Set()); void refresh();
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const saveCombos = (next: Combo[]) => { setCombos(next); write(COMBO_KEY, next); };
  const pickedItems = () => {
    const { data, time, selected } = useEditor.getState();
    const sel2 = new Set(selected.filter((x) => x.type === 'sticker').map((x) => x.id));
    return data.stickers.filter((s) => !s.effect && (sel2.size > 0 ? sel2.has(s.id) : time >= s.start && time < s.end));
  };
  const saveCombo = () => {
    const items = pickedItems();
    if (!items.length) return toast('先選取貼紙或圖形，或把播放頭移到有貼紙的地方', 'info');
    saveCombos([makeCombo(uid(), name || `組合 ${combos.length + 1}`, items), ...combos].slice(0, 30));
    setName('');
    toast(`已存成組合（${items.length} 個）`, 'success');
  };
  const overwriteCombo = (c: Combo) => {
    const items = pickedItems();
    if (!items.length) return toast('先選取要放進組合的貼紙，或把播放頭移到有貼紙的地方', 'info');
    saveCombos(combos.map((x) => (x.id === c.id ? makeCombo(c.id, c.name, items) : x)));
    toast(`「${c.name}」已更新成目前的 ${items.length} 個`, 'success');
  };
  const applyCombo = async (c: Combo) => {
    const at = useEditor.getState().time;
    if (!(await putCombo(c, at))) return toast('這個組合的圖片已經刪除', 'error');
    void addSounds([at], sound);
    toast(`已套用「${c.name}」`, 'success');
  };

  const exportAll = async () => {
    const stickersB64 = await exportOwnStickers();
    const text = packBundle(stickersB64, combos.map((c) => ({ id: c.id, name: c.name, items: c.items })));
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `我的貼紙備份-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已匯出 ${stickersB64.length} 張貼紙與 ${combos.length} 組組合到下載資料夾`, 'success');
  };
  const importFile = async (file: File) => {
    const u = unpackBundle(await file.text(), MAX_OWN_STICKERS - own.length);
    if (!u) return toast('這不是「我的貼紙備份」檔案', 'error');
    const map = await importOwnStickers(u.stickers);
    const fresh = remapCombos(u.combos, map, uid);
    saveCombos([...fresh, ...combos].slice(0, 30));
    toast(`已匯入 ${u.stickers.length} 張貼紙、${fresh.length} 組組合${u.skipped ? `；${u.skipped} 張因格式或上限被略過` : ''}`, u.skipped ? 'info' : 'success');
    void refresh();
  };

  const doSwap = async () => {
    const to = own.find((o) => o.id === swapTo);
    if (!to || !swapFrom) return;
    if (!ensureUnlocked('sticker')) return;
    const media = await ownMedia(to);
    const r = swapOwn(stickers, swapFrom, to.id, media.id);
    if (!r.changed) return toast('沒有東西需要換', 'info');
    useEditor.getState().commit((d) => withMedia({ ...d, stickers: swapOwn(d.stickers, swapFrom, to.id, media.id).stickers }, media));
    toast(`已把 ${r.changed} 處換成「${to.name}」`, 'success');
    setSwapFrom('');
  };
  const nameOf = (id: string) => own.find((o) => o.id === id)?.name ?? '（已刪除的貼紙）';
  const allCombos = [...combos, ...BUILTIN_COMBOS];

  return (
    <div data-testid="mine-studio">
      <h2 className="text-sm font-extrabold">我的貼紙</h2>
      <p className="mt-1 text-xs text-ink-mute">上傳 logo 或去背 PNG，只存在這台裝置，之後每個專案都能用。</p>
      {soundPicker}
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-testid="own-file" onChange={(e) => { setStaged([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => fileInput.current?.click()}><Upload className="size-3.5" /> 上傳圖片</Button>

      {staged.length > 0 && (
        <div className="mt-2 space-y-2 rounded-xl border border-line p-2.5 text-[11px]" data-testid="own-stage">
          <p className="font-extrabold text-ink-soft">準備加入 {staged.length} 張（預覽是第一張處理後的樣子）</p>
          <div className="flex gap-2">
            <div className="grid size-20 shrink-0 place-items-center rounded-lg bg-[#2b2d33]">{stagedUrl && <img src={stagedUrl} alt="處理後預覽" data-testid="own-stage-preview" className="max-h-full max-w-full object-contain" />}</div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-brand" data-testid="proc-trim" checked={proc.trim} onChange={(e) => setP({ trim: e.target.checked })} />自動裁掉透明邊</label>
              <label className="flex items-center gap-1.5">白邊<input type="range" aria-label="白邊粗細" data-testid="proc-border" min={0} max={24} value={proc.border} onChange={(e) => setP({ border: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-5 tabular-nums">{proc.border}</span></label>
              <label className="flex items-center gap-1.5">圓角<input type="range" aria-label="圓角" data-testid="proc-round" min={0} max={50} value={proc.round} onChange={(e) => setP({ round: Number(e.target.value) })} className="flex-1 accent-brand" /><span className="w-6 tabular-nums">{proc.round}%</span></label>
              <label className="flex items-center gap-1.5">最大邊<select aria-label="最大邊長" data-testid="proc-max" className={sel} value={proc.maxSide} onChange={(e) => setP({ maxSide: Number(e.target.value) })}>{[320, 480, 640].map((n) => <option key={n} value={n}>{n} px</option>)}</select></label>
            </div>
          </div>
          {staged.some(isGif) && <p className="rounded-lg bg-amber-50 p-1.5 text-amber-800">⚠ GIF 動圖只會存第一格成靜態圖。</p>}
          <div className="flex gap-2"><Button size="sm" className="flex-1" data-testid="own-stage-add" onClick={() => void upload()}>加入 {staged.length} 張</Button><Button size="sm" variant="secondary" onClick={() => setStaged([])}>取消</Button></div>
        </div>
      )}

      <div className="mt-3 space-y-1.5 rounded-xl border border-line p-2.5 text-[11px]" data-testid="own-opts">
        <p className="font-extrabold text-ink-soft">點貼紙加入時的設定</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1"><span className="font-bold text-ink-soft">大小</span>{(Object.keys(OWN_SIZES) as (keyof typeof OWN_SIZES)[]).map((k) => <button key={k} type="button" className={chip(opts.size === k)} data-testid={`own-size-${k}`} onClick={() => setO({ size: k })}>{k === 'S' ? '小' : k === 'M' ? '中' : '大'}</button>)}</span>
          <label className="flex items-center gap-1">位置<select aria-label="貼紙位置" data-testid="own-pos" className={sel} value={opts.pos} onChange={(e) => setO({ pos: e.target.value as OwnPos })}>{(Object.keys(OWN_POS) as OwnPos[]).map((k) => <option key={k} value={k}>{{ middle: '中', top: '上', bottom: '下', left: '左', right: '右' }[k]}</option>)}</select></label>
          <label className="flex items-center gap-1">時長<select aria-label="貼紙時長" data-testid="own-length" className={sel} value={opts.length} onChange={(e) => setO({ length: Number(e.target.value) })}>{[1.5, 3, 5, 8].map((n) => <option key={n} value={n}>{n} 秒</option>)}</select></label>
          <label className="flex items-center gap-1">動畫<select aria-label="貼紙動畫" data-testid="own-anim" className={sel} value={opts.anim} onChange={(e) => setO({ anim: e.target.value as OwnOpts['anim'] })}>{FACE_ANIMS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="own-filters">
        <input aria-label="搜尋我的貼紙" data-testid="own-search" placeholder="搜尋名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <select aria-label="資料夾" data-testid="own-folder" className={sel} value={folder} onChange={(e) => setFolder(e.target.value)}><option value="all">全部</option><option value="none">未分類</option>{folders.map((f) => <option key={f.name} value={f.name}>{f.name}（{f.count}）</option>)}</select>
        <select aria-label="排序" data-testid="own-sort" className={sel} value={sort} onChange={(e) => setSort(e.target.value as OwnSort)}><option value="new">最新加入</option><option value="recent">最近使用</option><option value="used">最常用</option><option value="name">名稱</option></select>
      </div>
      <p className="mt-1 text-[11px] text-ink-mute" data-testid="own-summary">{own.length} / {MAX_OWN_STICKERS} 張・約 {formatBytes(totalBytes(own))}{shown.length !== own.length ? `・目前顯示 ${shown.length} 張` : ''}</p>
      {ids.size > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg bg-sunken p-1.5 text-[11px]" data-testid="own-batch">
          <span className="font-bold">已選 {ids.size} 張</span>
          <input aria-label="資料夾名稱" data-testid="own-move-name" placeholder="資料夾名稱（留空＝移出）" list="own-folders" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <datalist id="own-folders">{folders.map((f) => <option key={f.name} value={f.name} />)}</datalist>
          <Button size="sm" variant="secondary" data-testid="own-move" onClick={() => void move()}>移動</Button>
          <button type="button" className="flex items-center gap-1 font-bold text-coral" data-testid="own-batch-delete" onClick={() => void removeMany()}><Trash2 className="size-3" />刪除</button>
        </div>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2">
        {shown.map((o, i) => (
          <div key={o.id} className="group relative" data-testid={`own-tile-${i}`}>
            <input type="checkbox" aria-label={`勾選 ${o.name}`} data-testid={`own-check-${i}`} className="absolute left-1.5 top-1.5 z-10 accent-brand" checked={ids.has(o.id)} onChange={() => toggle(o.id)} />
            <button onClick={() => void add(o)} data-testid={`own-${i}`} className="flex w-full flex-col items-center rounded-2xl border border-line bg-surface p-2 hover:border-brand/40" title={`${o.name}${o.folder ? `・${o.folder}` : ''}`}>
              <img src={o.url} alt={o.name} className="size-14 object-contain" draggable={false} />
              {renaming === o.id ? null : <span className="mt-1 w-full truncate text-center text-[11px] font-semibold text-ink-soft">{o.name}</span>}
              {(o.used ?? 0) > 0 && renaming !== o.id && <span className="text-[10px] text-ink-mute">用過 {o.used} 次</span>}
            </button>
            {renaming === o.id && <input autoFocus aria-label="新名稱" data-testid="own-rename-input" className="absolute inset-x-1 bottom-1 rounded border border-brand bg-surface px-1 py-0.5 text-[11px]" value={renameText} onChange={(e) => setRenameText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void doRename(o); if (e.key === 'Escape') setRenaming(null); }} onBlur={() => void doRename(o)} />}
            <span className="absolute right-1 top-1 flex gap-0.5 opacity-0 focus-within:opacity-100 group-hover:opacity-100">
              <button aria-label={`改名 ${o.name}`} data-testid={`own-rename-${i}`} className="rounded p-0.5 text-ink-mute hover:text-brand" onClick={() => { setRenaming(o.id); setRenameText(o.name); }}><Pencil className="size-3" /></button>
              <button aria-label={`刪除 ${o.name}`} className="rounded p-0.5 text-ink-mute hover:text-red-600" onClick={() => void removeOwn(o.id).then(refresh)}><Trash2 className="size-3" /></button>
            </span>
          </div>
        ))}
      </div>
      {own.length > 0 && shown.length === 0 && <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-[11px] text-ink-mute">沒有符合的貼紙。</p>}

      <h2 className="mt-6 text-sm font-extrabold">我的組合</h2>
      <p className="mt-1 text-xs text-ink-mute">把播放頭上（或框選的）貼紙和圖形存成一組，之後一鍵放回。</p>
      <div className="mt-2 flex gap-1.5">
        <input aria-label="組合名稱" data-testid="combo-name" placeholder="組合名稱" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <Button variant="secondary" size="sm" data-testid="combo-save" onClick={saveCombo}>存成組合</Button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {allCombos.map((c, i) => {
          const builtin = c.id.startsWith('builtin');
          return (
            <li key={c.id} className="flex items-center gap-2 rounded-xl border border-line px-2.5 py-1.5 text-xs" data-testid={`combo-row-${i}`}>
              <ComboThumb combo={c} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold" data-testid={`combo-title-${i}`}>{c.name}<span className="ml-1 font-normal text-ink-mute">{c.items.length} 個{builtin ? '・內建' : ''}</span></span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  <button className="font-bold text-brand" data-testid={`combo-apply-${i}`} onClick={() => void applyCombo(c)}>套用</button>
                  {!builtin && <>
                    <button className="font-bold text-ink-soft hover:text-brand" data-testid={`combo-rename-${i}`} onClick={() => { const n = window.prompt('組合新名稱', c.name); if (n !== null) saveCombos(renameCombo(combos, c.id, n)); }}>改名</button>
                    <button className="font-bold text-ink-soft hover:text-brand" data-testid={`combo-update-${i}`} onClick={() => overwriteCombo(c)}>用目前選取更新</button>
                    <button aria-label={`複製 ${c.name}`} data-testid={`combo-dup-${i}`} className="text-ink-mute hover:text-brand" onClick={() => saveCombos(duplicateCombo(combos, c.id, uid()))}><Copy className="size-3" /></button>
                    <button aria-label={`上移 ${c.name}`} data-testid={`combo-up-${i}`} className="text-ink-mute hover:text-brand" onClick={() => saveCombos(moveCombo(combos, c.id, -1))}><ArrowUp className="size-3" /></button>
                    <button aria-label={`下移 ${c.name}`} data-testid={`combo-down-${i}`} className="text-ink-mute hover:text-brand" onClick={() => saveCombos(moveCombo(combos, c.id, 1))}><ArrowDown className="size-3" /></button>
                    <button aria-label={`刪除 ${c.name}`} className="text-ink-mute hover:text-red-600" onClick={() => saveCombos(combos.filter((x) => x.id !== c.id))}><Trash2 className="size-3" /></button>
                  </>}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

      <h2 className="mt-6 text-sm font-extrabold">備份與換電腦</h2>
      <p className="mt-1 text-xs text-ink-mute">把我的貼紙和組合存成一個檔案，到另一台電腦匯入；全程在這台電腦上處理，不會上傳。</p>
      <input ref={importInput} type="file" accept="application/json,.json" hidden data-testid="own-import-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
      <div className="mt-2 flex gap-2">
        <Button variant="secondary" size="sm" className="flex-1" data-testid="own-export" disabled={!own.length && !combos.length} onClick={() => void exportAll()}><Download className="size-3.5" /> 匯出備份</Button>
        <Button variant="secondary" size="sm" className="flex-1" data-testid="own-import" onClick={() => importInput.current?.click()}><Upload className="size-3.5" /> 匯入備份</Button>
      </div>

      <div className="mt-6 rounded-xl border border-line p-2.5 text-[11px]" data-testid="own-usage">
        <p className="font-extrabold text-ink-soft">專案裡用了哪些我的貼紙（共 {usage.total} 處）</p>
        {usage.total === 0 ? <p className="mt-1 text-ink-mute">這個專案還沒用到。</p> : (
          <>
            <ul className="mt-1.5 space-y-0.5">
              {used.map((id) => <li key={id} className="flex justify-between"><span className="truncate">{nameOf(id)}</span><span className="tabular-nums text-ink-mute">×{usage.counts[id]}</span></li>)}
              {Object.keys(usage.missing).map((id) => <li key={id} className="flex justify-between text-amber-800" data-testid="own-missing"><span>⚠ {nameOf(id)}（貼紙庫已刪除）</span><span className="tabular-nums">×{usage.missing[id]}</span></li>)}
            </ul>
            <p className="mt-1.5 text-ink-mute">這些圖片只存在這台電腦；換裝置或清除瀏覽器資料後，要重新提供原圖片（或先匯出備份）。已刪除的貼紙在這個專案裡仍會顯示。</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span>把</span>
              <select aria-label="要換掉的貼紙" data-testid="swap-from" className={sel} value={swapFrom} onChange={(e) => setSwapFrom(e.target.value)}><option value="">選一張</option>{[...used, ...Object.keys(usage.missing)].map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</select>
              <span>換成</span>
              <select aria-label="換成哪張" data-testid="swap-to" className={sel} value={swapTo} onChange={(e) => setSwapTo(e.target.value)}><option value="">選一張</option>{own.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
              <Button size="sm" variant="secondary" data-testid="swap-apply" disabled={!swapFrom || !swapTo} onClick={() => void doSwap()}>全部換掉</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
