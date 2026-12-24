import { useMemo, useRef, useState } from 'react';
import { ClipboardPaste, ImageIcon, ImagePlus, Layers, Search, Star } from 'lucide-react';
import { Button, Modal, useToast } from '../../components/ui';
import { ContextMenu, type MenuItem } from '../ContextMenu';
import { useEditor } from '../store';
import { addToOverlay, addToTimeline, importMediaFile, MEDIA_DRAG_TYPE } from './MediaPanel';
import { importBatch } from '../mediaImport';
import { referencedIds, removeMedia, renamed, sizeText, useCounts } from '../../lib/mediaOrganize';
import { defaultCover } from '../../lib/cover';
import {
  PIC_GROUPS,
  PIC_POSITIONS,
  PIC_SORTS,
  clampPreset,
  effectivePreset,
  filterPics,
  imageFootprint,
  isPanelImage,
  placeImage,
  sortPics,
  validGroup,
  withPreset,
  type PicGroup,
  type PicPreset,
  type PicSort,
  type PicUse,
} from '../../lib/picPresets';
import type { MediaItem } from '../../lib/types';

/** 常用疊加圖片：搜尋、分組、收藏、拖到時間軸、每張圖自己的疊加預設 */
export function PicturesPanel() {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<PicGroup | 'all' | 'none'>('all');
  const [sort, setSort] = useState<PicSort>('fav');
  const [use, setUse] = useState<PicUse>('all');
  const [hover, setHover] = useState<MediaItem | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; m: MediaItem } | null>(null);
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [renaming, setRenaming] = useState<MediaItem | null>(null);
  const [removing, setRemoving] = useState<MediaItem | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => useCounts(data), [data]);
  const all = useMemo(() => data.media.filter(isPanelImage), [data.media]);
  const shown = useMemo(() => sortPics(filterPics(all, { query, group, use }, counts), sort, counts), [all, query, group, use, sort, counts]);
  const patch = (id: string, fn: (m: MediaItem) => MediaItem) => useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === id ? fn(x) : x)) }));

  const addImages = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return toast('這裡只能加入圖片', 'info');
    void importBatch(imgs.map((file) => ({ file })), (f) => importMediaFile(f));
  };
  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await it.getType(type)], `貼上的圖片.${type.split('/')[1] || 'png'}`, { type }));
      }
      if (!files.length) return toast('剪貼簿裡沒有圖片', 'info');
      addImages(files);
    } catch {
      toast('讀不到剪貼簿，請在瀏覽器跳出的視窗按「允許」，或改用「加入圖片」', 'error');
    }
  };

  const menuItems = (m: MediaItem): MenuItem[] => [
    { label: '疊加到播放頭', run: () => addToOverlay(m) },
    { label: '疊加（整支影片）', run: () => addToOverlay(m, undefined, undefined, { span: 'whole' }) },
    { label: '加到主軌最後', run: () => addToTimeline(m) },
    {
      label: '當作畫面背景',
      run: () => {
        useEditor.getState().commit((d) => ({ ...d, backdrop: { style: 'image', color: '#000000', mediaId: m.id, dim: 0.3 } }));
        toast('已設成畫面背景（可在「素材」分頁的背景區調整壓暗）', 'success');
      },
    },
    {
      label: '設為封面',
      run: () => {
        useEditor.getState().commit((d) => ({ ...d, cover: { ...(d.cover ?? defaultCover()), source: 'image', mediaId: m.id } }));
        toast('已設成封面，可以到上方「封面」微調標題', 'success');
      },
    },
    { label: '設定疊加預設與分組…', run: () => setEditing(m) },
    { label: m.fav ? '取消收藏' : '收藏', run: () => patch(m.id, (x) => (x.fav ? (({ fav: _f, ...r }) => r)(x) : { ...x, fav: true })) },
    { label: '重新命名…', run: () => setRenaming(m) },
    { label: '從素材庫移除…', run: () => setRemoving(m) },
  ];

  const groupChip = (id: PicGroup | 'all' | 'none', label: string) => (
    <button key={id} type="button" onClick={() => setGroup(id)} aria-pressed={group === id} data-testid={`pic-group-${id}`} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${group === id ? 'bg-ink text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
      {label}
    </button>
  );

  return (
    <div data-testid="pictures-panel">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold">常用疊加圖片</h2>
        <div className="flex gap-1">
          <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()} data-testid="pic-add"><ImagePlus className="size-3.5" /> 加入</Button>
          <Button variant="secondary" size="sm" onClick={() => void pasteFromClipboard()} data-testid="pic-paste"><ClipboardPaste className="size-3.5" /> 貼上</Button>
        </div>
      </div>
      <input ref={fileInput} type="file" multiple accept="image/*" className="hidden" data-testid="pic-file" onChange={(e) => (addImages(Array.from(e.target.files ?? [])), (e.target.value = ''))} />

      <div className="relative mt-2">
        <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-ink-mute" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋圖片名稱或標籤" aria-label="搜尋圖片" data-testid="pic-search" className="h-9 w-full rounded-lg border border-line bg-surface pr-3 pl-8 text-xs outline-none focus:border-brand" />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {groupChip('all', '全部')}
        {PIC_GROUPS.map((g) => groupChip(g.id, g.label))}
        {groupChip('none', '未分組')}
      </div>
      <div className="mt-2 flex gap-2 text-[11px]">
        <select value={sort} onChange={(e) => setSort(e.target.value as PicSort)} aria-label="排序" data-testid="pic-sort" className="h-7 flex-1 rounded-lg border border-line bg-surface px-1.5">
          {PIC_SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select value={use} onChange={(e) => setUse(e.target.value as PicUse)} aria-label="用過與否" data-testid="pic-use" className="h-7 flex-1 rounded-lg border border-line bg-surface px-1.5">
          <option value="all">全部</option>
          <option value="used">時間軸用過的</option>
          <option value="unused">還沒用過的</option>
        </select>
      </div>

      {/* 滑過圖片時顯示大圖與資訊（固定高度，不會讓下面的格子跳動） */}
      <div className="mt-2 flex h-24 items-center gap-3 rounded-xl border border-line bg-sunken/50 p-2" data-testid="pic-preview">
        {hover ? (
          <>
            <img src={hover.url || hover.thumb} alt="" className="h-full max-w-[40%] rounded-lg bg-[conic-gradient(#ddd_25%,#fff_0_50%,#ddd_0_75%,#fff_0)] bg-[length:12px_12px] object-contain" />
            <div className="min-w-0 text-[11px] leading-relaxed text-ink-soft">
              <div className="truncate text-xs font-bold text-ink">{hover.name}</div>
              <div>{hover.width && hover.height ? `${hover.width}×${hover.height}` : '尺寸不明'}{hover.local ? `・${sizeText(hover.local.size)}` : ''}</div>
              <div>{validGroup(hover.picGroup) ? PIC_GROUPS.find((g) => g.id === hover.picGroup)!.label : '未分組'}・{counts.get(hover.id) ? `時間軸用了 ${counts.get(hover.id)} 處` : '還沒用過'}</div>
            </div>
          </>
        ) : (
          <p className="w-full text-center text-[11px] text-ink-mute">滑過圖片可以看大圖和資訊</p>
        )}
      </div>

      {all.length === 0 ? (
        <p className="mt-3 py-6 text-center text-xs text-ink-mute">素材庫裡還沒有圖片。按上面的「加入」或「貼上」，或在「上傳」分頁加入</p>
      ) : shown.length === 0 ? (
        <p className="mt-3 py-6 text-center text-xs text-ink-mute" data-testid="pic-empty">沒有符合的圖片</p>
      ) : (
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {shown.map((m) => {
            const n = counts.get(m.id) ?? 0;
            const g = validGroup(m.picGroup);
            return (
              <div key={m.id} className="group relative">
                <button
                  onClick={() => addToOverlay(m)}
                  onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, m }); }}
                  onMouseEnter={() => setHover(m)}
                  onFocus={() => setHover(m)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  data-testid={`pic-${m.id}`}
                  className="relative aspect-square w-full overflow-hidden rounded-lg border border-line bg-sunken hover:border-brand/50"
                  aria-label={`疊加「${m.name}」到播放頭位置`}
                  title={`疊加「${m.name}」（可拖到時間軸、右鍵更多）`}
                >
                  {m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="m-auto size-5 text-ink-mute" />}
                  <span className="absolute inset-0 hidden items-center justify-center bg-ink/55 group-hover:flex"><Layers className="size-4 text-white" /></span>
                  {n > 0 && <span className="absolute right-0.5 bottom-0.5 rounded bg-mint px-1 text-[9px] font-bold text-white" data-testid="pic-uses">×{n}</span>}
                  {g && <span className="absolute bottom-0.5 left-0.5 rounded bg-ink/70 px-1 text-[9px] font-bold text-white">{PIC_GROUPS.find((x) => x.id === g)!.label}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => patch(m.id, (x) => (x.fav ? (({ fav: _f, ...r }) => r)(x) : { ...x, fav: true }))}
                  aria-label={m.fav ? `取消收藏「${m.name}」` : `收藏「${m.name}」`}
                  aria-pressed={!!m.fav}
                  data-testid={`pic-fav-${m.id}`}
                  className={`absolute top-0.5 left-0.5 grid size-5 place-items-center rounded-full bg-surface/80 ${m.fav ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
                >
                  <Star className={`size-3 ${m.fav ? 'fill-amber-400 text-amber-400' : 'text-ink-mute'}`} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">點一下疊加到播放頭，也可以拖到時間軸；右鍵能設定這張圖的預設位置、大小、長度（例如 Logo 固定右上角、整支影片）。</p>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.m)} onClose={() => setMenu(null)} />}
      {editing && <PresetDialog m={editing} aspect={data.aspect} onClose={() => setEditing(null)} onSave={(preset, g) => { patch(editing.id, (x) => withPreset(x, preset, g)); setEditing(null); }} />}
      {renaming && <RenameDialog m={renaming} onClose={() => setRenaming(null)} onSave={(name) => { patch(renaming.id, (x) => renamed(x, name)); setRenaming(null); }} />}
      {removing && (
        <Modal open onClose={() => setRemoving(null)}>
          <h2 className="text-lg font-bold">移除「{removing.name}」？</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            {referencedIds(data).has(removing.id) ? `這張圖在專案裡有用到（${counts.get(removing.id) ?? 0} 處疊加或背景、封面），移除會連那些一起拿掉。` : '這張圖沒有被用到。'}可以用復原找回。
          </p>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setRemoving(null)}>取消</Button>
            <Button onClick={() => { useEditor.getState().commit((d) => removeMedia(d, new Set([removing.id]))); setRemoving(null); }} data-testid="pic-remove-go">移除</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function RenameDialog({ m, onClose, onSave }: { m: MediaItem; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(m.name);
  return (
    <Modal open onClose={onClose}>
      <h2 className="text-lg font-bold">重新命名</h2>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(name)} maxLength={80} aria-label="圖片名稱" data-testid="pic-rename-input" className="mt-3 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-brand" />
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={() => onSave(name)} data-testid="pic-rename-go">儲存</Button>
      </div>
    </Modal>
  );
}

/** 設定這張圖的疊加預設：位置、大小、透明度、長度，和分組；預覽框直接看到放哪裡 */
function PresetDialog({ m, aspect, onClose, onSave }: { m: MediaItem; aspect: string; onClose: () => void; onSave: (preset: PicPreset | null, group: PicGroup | undefined) => void }) {
  const initial = effectivePreset(m) ?? clampPreset({ pos: 'tr', scale: 0.3, opacity: 1, span: 'secs', secs: 3 });
  const [p, setP] = useState<PicPreset>(initial);
  const [g, setG] = useState<PicGroup | undefined>(validGroup(m.picGroup));
  const w = m.width ?? 1;
  const h = m.height ?? 1;
  const { x, y } = placeImage(p.pos, p.scale, w, h, aspect);
  const { fw, fh } = imageFootprint(p.scale, w, h, aspect);
  const ratio = aspect === '16:9' ? '16 / 9' : aspect === '1:1' ? '1 / 1' : '9 / 16';
  return (
    <Modal open onClose={onClose} width="max-w-lg">
      <h2 className="text-lg font-bold">「{m.name}」的疊加預設</h2>
      <div className="mt-3 flex gap-4">
        <div className="relative w-28 shrink-0 overflow-hidden rounded-lg border border-line bg-ink/80" style={{ aspectRatio: ratio }} data-testid="preset-stage" aria-hidden>
          <img src={m.url || m.thumb} alt="" className="absolute object-contain" style={{ left: `${(0.5 + x - fw / 2) * 100}%`, top: `${(0.5 + y - fh / 2) * 100}%`, width: `${fw * 100}%`, height: `${fh * 100}%`, opacity: p.opacity }} />
        </div>
        <div className="min-w-0 flex-1 space-y-3 text-xs">
          <div>
            <div className="mb-1 font-bold text-ink-mute">位置</div>
            <div className="flex flex-wrap gap-1">
              {PIC_POSITIONS.map((o) => (
                <button key={o.id} type="button" onClick={() => setP({ ...p, pos: o.id })} aria-pressed={p.pos === o.id} data-testid={`pos-${o.id}`} className={`rounded-md px-2 py-1 font-bold ${p.pos === o.id ? 'bg-ink text-white' : 'bg-sunken text-ink-soft'}`}>{o.label}</button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="font-bold text-ink-mute">大小 {Math.round(p.scale * 100)}%</span>
            <input type="range" min={5} max={100} value={Math.round(p.scale * 100)} onChange={(e) => setP({ ...p, scale: Number(e.target.value) / 100 })} aria-label="大小" data-testid="preset-scale" className="block w-full" />
          </label>
          <label className="block">
            <span className="font-bold text-ink-mute">透明度 {Math.round(p.opacity * 100)}%</span>
            <input type="range" min={10} max={100} value={Math.round(p.opacity * 100)} onChange={(e) => setP({ ...p, opacity: Number(e.target.value) / 100 })} aria-label="透明度" className="block w-full" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink-mute">長度</span>
            <button type="button" onClick={() => setP({ ...p, span: 'secs' })} aria-pressed={p.span === 'secs'} className={`rounded-md px-2 py-1 font-bold ${p.span === 'secs' ? 'bg-ink text-white' : 'bg-sunken text-ink-soft'}`}>固定秒數</button>
            <button type="button" onClick={() => setP({ ...p, span: 'whole' })} aria-pressed={p.span === 'whole'} data-testid="span-whole" className={`rounded-md px-2 py-1 font-bold ${p.span === 'whole' ? 'bg-ink text-white' : 'bg-sunken text-ink-soft'}`}>整支影片</button>
            {p.span === 'secs' && <input type="number" min={0.5} max={600} step={0.5} value={p.secs} onChange={(e) => setP({ ...p, secs: Number(e.target.value) })} aria-label="秒數" className="h-7 w-16 rounded-md border border-line bg-surface px-1.5" />}
          </div>
          <label className="flex items-center gap-2">
            <span className="font-bold text-ink-mute">分組</span>
            <select value={g ?? ''} onChange={(e) => setG(validGroup(e.target.value))} aria-label="分組" data-testid="preset-group" className="h-7 rounded-md border border-line bg-surface px-1.5">
              <option value="">未分組</option>
              {PIC_GROUPS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-ink-mute">儲存後，點這張圖就會照這個設定疊加；沒有自己設定的圖，依分組的慣例（例如 Logo 右上角、整支影片）。</p>
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={() => onSave(null, g)} data-testid="preset-clear">清除預設</Button>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={() => onSave(clampPreset(p), g)} data-testid="preset-save">儲存</Button>
      </div>
    </Modal>
  );
}
