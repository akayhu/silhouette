import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronRight, Eye, Film, FolderInput, ImageIcon, Info, LayoutGrid, Layers, List, Loader2, Music, Pencil, Plus, Scissors, Search, Star, Tag, Trash2, Brush } from 'lucide-react';
import { isMissing } from '../../lib/localMedia';
import { allTags, filterMedia, isFiltering, NO_FILTER, withTag, withoutTag, type KindFilter, type MediaFilter } from '../../lib/mediaFilter';
import { folderNames, groupByFolder, normalizeFolder, referencedIds, renamed, sizeText, SORT_LABELS, sortMedia, unusedMedia, useCounts, usageOf, withFolder, type SortKey } from '../../lib/mediaOrganize';
import { estimateFps, framesAt, sampleDiffs } from '../../lib/mediaProbe';
import { DEFAULT_SCENE, MAX_SCENES, pickCuts, segmentsFrom, type SceneClip } from '../../lib/sceneDetect';
import { formatTime, uid } from '../../lib/format';
import { layoutMain } from '../../lib/timeline';
import type { MediaItem } from '../../lib/types';
import { Button, Modal, useToast } from '../../components/ui';
import { MediaPreview } from '../MediaPreview';
import { useEditor } from '../store';
import { addToOverlay, addToTimeline, MEDIA_DRAG_TYPE, ProxyTag } from './MediaPanel';

const VIEW_KEY = 'silhouette.mediaView';
const SORT_KEY = 'silhouette.mediaSort';
const read = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return ok.includes(v as T) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* 存不了就算了，這次照用 */
  }
};

const iconBtn = 'rounded-lg p-1.5 text-ink-mute transition hover:bg-sunken hover:text-ink';
const SENS: { id: string; label: string; v: number }[] = [
  { id: 'low', label: '只抓明顯的', v: 0.3 },
  { id: 'mid', label: '一般', v: DEFAULT_SCENE.sensitivity },
  { id: 'high', label: '多切一點', v: 0.85 },
];

/** 素材庫：搜尋、排序、資料夾、收藏、改名、素材資訊、清理沒用到的、場景分段、縮圖大小與滑過預覽 */
export function MediaLibrary() {
  const toast = useToast();
  const media = useEditor((s) => s.data.media);
  const data = useEditor((s) => s.data);
  const scenes = useEditor((s) => s.data.scenes);
  const listed = useMemo(() => media.filter((m) => m.origin !== 'stem'), [media]);
  const refs = useMemo(() => referencedIds(data), [data]);
  const uses = useMemo(() => useCounts(data), [data]);
  const [filter, setFilter] = useState<MediaFilter>(NO_FILTER);
  const [sort, setSort] = useState<SortKey>(() => read(SORT_KEY, Object.keys(SORT_LABELS) as SortKey[], 'manual'));
  const [view, setView] = useState<'list' | 'grid'>(() => read(VIEW_KEY, ['list', 'grid'] as const, 'list'));
  const visible = useMemo(() => sortMedia(filterMedia(listed, filter, refs), sort, uses), [listed, filter, refs, sort, uses]);
  const tags = useMemo(() => allTags(listed), [listed]);
  const folders = useMemo(() => folderNames(listed), [listed]);
  const groups = useMemo(() => groupByFolder(visible), [visible]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const lastPicked = useRef<string | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [foldering, setFoldering] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<MediaItem | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const pickedItems = listed.filter((m) => picked.has(m.id));
  const cleanup = useMemo(() => unusedMedia(listed, data), [listed, data]);

  const patchMediaItems = (ids: Set<string>, fn: (m: MediaItem) => MediaItem) =>
    useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (ids.has(x.id) ? fn(x) : x)) }));
  const patchOne = (id: string, fn: (m: MediaItem) => MediaItem) => patchMediaItems(new Set([id]), fn);

  const pick = (m: MediaItem, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    setPicked((prev) => {
      const next = new Set(e.metaKey || e.ctrlKey || e.shiftKey ? prev : []);
      if (e.shiftKey && lastPicked.current) {
        const a = visible.findIndex((x) => x.id === lastPicked.current);
        const b = visible.findIndex((x) => x.id === m.id);
        if (a >= 0 && b >= 0) visible.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => next.add(x.id));
      } else if (prev.has(m.id) && (e.metaKey || e.ctrlKey || prev.size === 1)) next.delete(m.id);
      else next.add(m.id);
      return next;
    });
    if (!e.shiftKey) lastPicked.current = m.id;
  };
  const clearPicked = () => (setPicked(new Set()), (lastPicked.current = null));

  const removeIds = (ids: Set<string>) =>
    useEditor.getState().commit((d) => ({
      ...d,
      media: d.media.filter((x) => !ids.has(x.id)),
      clips: d.clips.filter((c) => !ids.has(c.mediaId)),
      audio: d.audio.filter((a) => !ids.has(a.mediaId)),
      overlays: d.overlays.filter((o) => !ids.has(o.mediaId)),
      scenes: d.scenes?.filter((s) => !ids.has(s.of)),
    }));
  const removePicked = () => {
    removeIds(new Set(pickedItems.map((m) => m.id)));
    toast(`已移除 ${pickedItems.length} 個素材`, 'success');
    clearPicked();
  };
  const addPicked = (overlay: boolean) => {
    const items = pickedItems.filter((m) => (overlay ? m.kind !== 'audio' : true));
    if (!items.length) return toast('選取的素材不能這樣加入', 'info');
    items.forEach((m) => (overlay ? addToOverlay(m) : addToTimeline(m)));
    toast(`已加入 ${items.length} 個素材`, 'success');
    clearPicked();
  };
  const favPicked = () => {
    const on = pickedItems.some((m) => !m.fav);
    patchMediaItems(new Set(pickedItems.map((m) => m.id)), (m) => (on ? { ...m, fav: true } : (({ fav: _f, ...r }) => r)(m)));
    toast(on ? `已收藏 ${pickedItems.length} 個素材` : '已取消收藏', 'success');
  };
  const moveToFolder = (ids: Set<string>, raw: string | null) => {
    patchMediaItems(ids, (m) => withFolder(m, raw));
    setFoldering(null);
    const f = normalizeFolder(raw);
    toast(f ? `已放進「${f}」` : '已移出資料夾', 'success');
  };

  const doCleanup = () => {
    const ids = new Set(cleanup.items.map((m) => m.id));
    removeIds(ids);
    setCleaning(false);
    toast(`已清掉 ${ids.size} 個沒用到的素材（約 ${sizeText(cleanup.bytes)}），按復原可以全部找回`, 'success');
  };

  const card = (m: MediaItem) => (
    <MediaCard
      key={m.id}
      m={m}
      grid={view === 'grid'}
      picked={picked.has(m.id)}
      used={refs.has(m.id)}
      uses={uses.get(m.id) ?? 0}
      tagging={tagging === m.id}
      foldering={foldering === m.id}
      renaming={renaming === m.id}
      info={info === m.id}
      folders={folders}
      scenes={(scenes ?? []).filter((s) => s.of === m.id)}
      onPick={(e) => pick(m, e)}
      onPreview={() => setPreviewing(m)}
      onFav={() => patchOne(m.id, (x) => (x.fav ? (({ fav: _f, ...r }) => r)(x) : { ...x, fav: true }))}
      onTag={() => setTagging(tagging === m.id ? null : m.id)}
      onTagDone={() => setTagging(null)}
      onAddTag={(raw) => patchOne(m.id, (x) => withTag(x, raw))}
      onDropTag={(t) => patchOne(m.id, (x) => withoutTag(x, t))}
      onFolder={() => setFoldering(foldering === m.id ? null : m.id)}
      onMoveFolder={(f) => moveToFolder(new Set([m.id]), f)}
      onRename={() => setRenaming(m.id)}
      onRenameDone={(raw) => {
        if (raw !== null) patchOne(m.id, (x) => renamed(x, raw));
        setRenaming(null);
      }}
      onInfo={() => setInfo(info === m.id ? null : m.id)}
      onRemove={() => removeIds(new Set([m.id]))}
    />
  );

  return (
    <>
      <h2 className="text-sm font-extrabold">素材庫</h2>
      {listed.length > 0 && (
        <div className="mt-3 space-y-2">
          <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
            <Search className="size-3.5 shrink-0 text-ink-mute" />
            <input
              aria-label="搜尋素材"
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              placeholder="搜尋名稱或標籤"
              value={filter.query}
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
            />
            {filter.query && <button type="button" className="text-ink-mute hover:text-ink" aria-label="清除搜尋" onClick={() => setFilter((f) => ({ ...f, query: '' }))}>✕</button>}
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="素材類型">
            {([['all', '全部'], ['video', '影片'], ['image', '圖片'], ['audio', '音訊']] as [KindFilter, string][]).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter.kind === id} onClick={() => setFilter((f) => ({ ...f, kind: id }))} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${filter.kind === id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
                {label}
              </button>
            ))}
            <button type="button" aria-pressed={filter.unusedOnly} onClick={() => setFilter((f) => ({ ...f, unusedOnly: !f.unusedOnly }))} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${filter.unusedOnly ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
              沒用到的
            </button>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-sunken px-2 text-[11px] font-bold text-ink-soft">
              <ArrowUpDown className="size-3.5 shrink-0" />
              <select
                aria-label="排序方式"
                data-testid="media-sort"
                className="min-w-0 flex-1 bg-transparent outline-none"
                value={sort}
                onChange={(e) => {
                  const v = e.target.value as SortKey;
                  setSort(v);
                  write(SORT_KEY, v);
                }}
              >
                {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                  <option key={k} value={k}>{SORT_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <div className="flex overflow-hidden rounded-lg bg-sunken" role="group" aria-label="縮圖大小">
              {([['list', '列表', List], ['grid', '大縮圖', LayoutGrid]] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  aria-label={label}
                  title={label}
                  data-testid={`media-view-${id}`}
                  onClick={() => {
                    setView(id);
                    write(VIEW_KEY, id);
                  }}
                  className={`grid h-8 w-8 place-items-center transition ${view === id ? 'bg-brand text-white' : 'text-ink-soft hover:text-ink'}`}
                >
                  <Icon className="size-3.5" />
                </button>
              ))}
            </div>
            {cleanup.items.length > 0 && (
              <button type="button" data-testid="open-cleanup" onClick={() => setCleaning(true)} className="grid h-8 w-8 place-items-center rounded-lg bg-sunken text-ink-soft transition hover:text-brand" aria-label="清理沒用到的素材" title={`清理沒用到的素材（${cleanup.items.length} 個）`}>
                <Brush className="size-3.5" />
              </button>
            )}
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="標籤">
              {tags.map(({ tag, count }) => (
                <button key={tag} type="button" aria-pressed={filter.tag === tag} onClick={() => setFilter((f) => ({ ...f, tag: f.tag === tag ? null : tag }))} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${filter.tag === tag ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}>
                  #{tag} <span className="text-ink-mute">{count}</span>
                </button>
              ))}
            </div>
          )}
          {isFiltering(filter) && (
            <div className="flex items-center justify-between text-[11px] text-ink-mute">
              <span>顯示 {visible.length} ／ {listed.length} 個</span>
              <button type="button" className="font-bold text-brand hover:underline" onClick={() => setFilter(NO_FILTER)}>清除篩選</button>
            </div>
          )}
        </div>
      )}
      {pickedItems.length > 0 && (
        <div className="sticky top-0 z-10 mt-3 space-y-2 rounded-xl border border-brand/30 bg-surface p-2 shadow-card" role="toolbar" aria-label="選取的素材">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-auto text-xs font-bold">已選 {pickedItems.length} 個</span>
            <Button size="sm" variant="secondary" onClick={() => addPicked(false)}>加入主軌</Button>
            <Button size="sm" variant="secondary" onClick={() => addPicked(true)}>疊加</Button>
            <button type="button" className={iconBtn} aria-label="收藏選取的素材" title="收藏／取消收藏" onClick={favPicked}><Star className="size-3.5" /></button>
            <button type="button" className={iconBtn} aria-label="移到資料夾" title="移到資料夾" data-testid="picked-folder" onClick={() => setFoldering(foldering === '*' ? null : '*')}><FolderInput className="size-3.5" /></button>
            <Button size="sm" variant="danger" onClick={removePicked}>移除</Button>
            <button className="px-1 text-[11px] font-bold text-ink-mute underline" onClick={clearPicked}>取消</button>
          </div>
          {foldering === '*' && <FolderPicker folders={folders} onPick={(f) => moveToFolder(new Set(pickedItems.map((m) => m.id)), f)} />}
        </div>
      )}
      <div
        className="mt-3 space-y-2 outline-none"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest('input,select,textarea')) return;
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            setPicked(new Set(visible.map((x) => x.id)));
          } else if (e.key === 'Escape' && picked.size) clearPicked();
        }}
      >
        {listed.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">還沒有素材</p>}
        {listed.length > 0 && visible.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">沒有符合的素材</p>}
        {groups.map((g) => {
          const key = g.folder ?? '';
          const shut = g.folder !== null && collapsed.has(g.folder);
          return (
            <section key={key || '__none'} aria-label={g.folder ?? '未分類'} className="space-y-2">
              {g.folder !== null && (
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    data-testid={`folder-${g.folder}`}
                    aria-expanded={!shut}
                    onClick={() =>
                      setCollapsed((s) => {
                        const n = new Set(s);
                        if (n.has(g.folder!)) n.delete(g.folder!);
                        else n.add(g.folder!);
                        return n;
                      })
                    }
                    className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-extrabold text-ink-soft hover:text-ink"
                  >
                    {shut ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
                    <span className="truncate">{g.folder}</span>
                    <span className="font-semibold text-ink-mute">{g.items.length}</span>
                  </button>
                  <button type="button" className="text-[11px] font-bold text-ink-mute hover:text-brand" title="素材不會刪除，只是移出這個資料夾" onClick={() => moveToFolder(new Set(g.items.map((x) => x.id)), null)}>
                    解散
                  </button>
                </div>
              )}
              {!shut && (view === 'grid' ? <div className="grid grid-cols-2 gap-2">{g.items.map(card)}</div> : g.items.map(card))}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">可以把素材直接拖到時間軸：影片和圖片丟在主軌會插在丟的位置，丟在疊加軌就疊上去，音訊丟哪裡都會放進音訊軌。點名稱兩下可以改名，星號收藏的會固定排在最前面。</p>
      <Modal open={cleaning} onClose={() => setCleaning(false)}>
        <h2 className="text-lg font-bold">清理沒用到的素材</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          有 <b>{cleanup.items.length}</b> 個素材沒有用在時間軸上，約 <b>{sizeText(cleanup.bytes)}</b>。清掉後專案裡就不再有它們；收藏的、內建音樂不會動。
        </p>
        <ul className="mt-3 max-h-40 space-y-1 overflow-auto rounded-xl bg-sunken p-3 text-xs text-ink-soft">
          {cleanup.items.map((m) => (
            <li key={m.id} className="flex justify-between gap-2">
              <span className="truncate">{m.name}</span>
              <span className="shrink-0 tabular-nums text-ink-mute">{m.local ? sizeText(m.local.size) : ''}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-ink-mute">清完可以按復原（Ctrl／⌘+Z）全部找回。</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setCleaning(false)}>先不要</Button>
          <Button variant="danger" data-testid="confirm-cleanup" onClick={doCleanup}>清掉 {cleanup.items.length} 個</Button>
        </div>
      </Modal>
      {previewing && <MediaPreview media={previewing} onClose={() => setPreviewing(null)} />}
    </>
  );
}

function FolderPicker({ folders, onPick }: { folders: string[]; onPick: (f: string | null) => void }) {
  const [text, setText] = useState('');
  return (
    <div className="space-y-1.5 rounded-xl bg-sunken/70 p-2" data-testid="folder-picker">
      <div className="flex flex-wrap gap-1.5">
        {folders.map((f) => (
          <button key={f} type="button" onClick={() => onPick(f)} className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold hover:border-brand/50">{f}</button>
        ))}
        <button type="button" onClick={() => onPick(null)} className="rounded-full border border-dashed border-line px-2 py-0.5 text-[11px] font-semibold text-ink-mute hover:border-brand/50">移出資料夾</button>
      </div>
      <input
        aria-label="新資料夾名稱"
        className="h-7 w-full rounded-lg border border-line bg-surface px-2 text-[11px] outline-none focus:border-brand"
        placeholder="或輸入新資料夾名稱，按 Enter"
        maxLength={16}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && normalizeFolder(text)) onPick(text);
        }}
      />
    </div>
  );
}

/** 影片縮圖：滑鼠在上面左右移動就快速預覽整支影片 */
function Thumb({ m, big }: { m: MediaItem; big: boolean }) {
  const [frac, setFrac] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const src = m.proxy || m.url;
  const canScrub = m.kind === 'video' && !!src && m.duration > 0.5;
  const seek = (f: number) => {
    const v = video.current;
    if (v && v.readyState >= 1) v.currentTime = f * m.duration;
  };
  useEffect(() => {
    if (frac !== null) seek(frac);
  });
  return (
    <div
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-sunken ${big ? 'aspect-video w-full rounded-lg' : 'h-12 w-16 rounded-lg'}`}
      onMouseMove={(e) => {
        if (!canScrub) return;
        const r = e.currentTarget.getBoundingClientRect();
        setFrac(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
      }}
      onMouseLeave={() => setFrac(null)}
      data-testid={canScrub ? 'scrub-thumb' : undefined}
    >
      {m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" /> : m.kind === 'audio' ? <Music className="size-5 text-mint" /> : m.kind === 'image' ? <ImageIcon className="size-5 text-ink-mute" /> : <Film className="size-5 text-ink-mute" />}
      {frac !== null && canScrub && (
        <>
          <video ref={video} src={src} muted preload="auto" playsInline className="absolute inset-0 h-full w-full object-cover" onLoadedMetadata={() => seek(frac)} />
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white/40">
            <span className="block h-full bg-brand" style={{ width: `${frac * 100}%` }} />
          </span>
        </>
      )}
      <span className="absolute right-0.5 bottom-1 rounded bg-white/90 px-1 text-[9px] font-bold text-[#16171b]">{formatTime(frac !== null && canScrub ? frac * m.duration : m.duration)}</span>
    </div>
  );
}

interface CardProps {
  m: MediaItem;
  grid: boolean;
  picked: boolean;
  used: boolean;
  uses: number;
  tagging: boolean;
  foldering: boolean;
  renaming: boolean;
  info: boolean;
  folders: string[];
  scenes: SceneClip[];
  onPick: (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => void;
  onPreview: () => void;
  onFav: () => void;
  onTag: () => void;
  onTagDone: () => void;
  onAddTag: (raw: string) => void;
  onDropTag: (t: string) => void;
  onFolder: () => void;
  onMoveFolder: (f: string | null) => void;
  onRename: () => void;
  onRenameDone: (raw: string | null) => void;
  onInfo: () => void;
  onRemove: () => void;
}

function MediaCard(p: CardProps) {
  const { m, grid } = p;
  const kindLabel = m.origin === 'tts' ? '朗讀配音' : m.origin === 'library' ? '音樂庫' : m.builtin ? '內建素材' : m.kind === 'video' ? '影片' : m.kind === 'image' ? '圖片' : '音訊';
  const KindIcon = m.kind === 'video' ? Film : m.kind === 'image' ? ImageIcon : Music;
  const [scenesOpen, setScenesOpen] = useState(false);
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      aria-selected={p.picked}
      data-testid={`media-card-${m.id}`}
      onClick={(e) => !(e.target as HTMLElement).closest('button,input,select,a') && p.onPick(e)}
      className={`group rounded-xl border bg-surface p-1.5 transition hover:border-brand/40 hover:shadow-card ${p.picked ? 'border-brand bg-brand-soft/40' : 'border-line'}`}
    >
      <div className={grid ? 'flex flex-col gap-1.5' : 'flex cursor-pointer items-start gap-3'}>
        <div className={grid ? 'relative' : 'relative shrink-0'}>
          <Thumb m={m} big={grid} />
          {m.fav && <Star className="absolute top-1 left-1 size-3.5 fill-amber-400 text-amber-400 drop-shadow" aria-label="已收藏" />}
        </div>
        <div className="min-w-0 flex-1">
          {p.renaming ? (
            <input
              autoFocus
              aria-label="素材名稱"
              data-testid="rename-input"
              defaultValue={m.name}
              maxLength={80}
              className="h-6 w-full rounded border border-brand/40 bg-surface px-1.5 text-xs font-bold outline-none"
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') p.onRenameDone(e.currentTarget.value);
                else if (e.key === 'Escape') p.onRenameDone(null);
              }}
              onBlur={(e) => p.onRenameDone(e.currentTarget.value)}
            />
          ) : (
            <div className="truncate text-xs font-bold" title="點兩下改名" onDoubleClick={p.onRename}>{m.name}</div>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-ink-mute">
            <KindIcon className="size-3" />
            {kindLabel}
            {p.used && <span className="rounded bg-mint-soft px-1 font-bold text-mint">{p.uses > 1 ? `用了 ${p.uses} 處` : '使用中'}</span>}
            {isMissing(m) && <span className="rounded bg-brand-soft px-1 font-bold text-brand">需重新提供</span>}
            <ProxyTag media={m} />
          </div>
          {(m.tags?.length || p.tagging) && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {m.tags?.map((t) => (
                <span key={t} className="inline-flex items-center gap-0.5 rounded-full bg-sunken px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">
                  #{t}
                  <button type="button" aria-label={`移除標籤 ${t}`} className="text-ink-mute hover:text-red-600" onClick={() => p.onDropTag(t)}>✕</button>
                </span>
              ))}
              {p.tagging && (
                <input
                  autoFocus
                  aria-label="新增標籤"
                  className="h-5 w-20 rounded-full border border-brand/40 bg-surface px-2 text-[10px] outline-none"
                  placeholder="輸入後按 Enter"
                  maxLength={14}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      p.onAddTag(e.currentTarget.value);
                      e.currentTarget.value = '';
                    } else if (e.key === 'Escape') p.onTagDone();
                  }}
                  onBlur={p.onTagDone}
                />
              )}
            </div>
          )}
          <div className="mt-1 flex items-center gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
            <button type="button" onClick={p.onFav} data-testid={`media-fav-${m.id}`} className={`${iconBtn} !p-1 ${m.fav ? '!text-amber-500 opacity-100' : ''}`} aria-label={m.fav ? '取消收藏' : '收藏'} aria-pressed={!!m.fav} title={m.fav ? '取消收藏' : '收藏，固定排在最前面'}>
              <Star className={`size-3.5 ${m.fav ? 'fill-amber-400' : ''}`} />
            </button>
            <button type="button" onClick={p.onPreview} className={`${iconBtn} !p-1`} aria-label="預覽素材" title="預覽：先看一遍、選一段再加到時間軸"><Eye className="size-3.5" /></button>
            <button type="button" onClick={p.onRename} className={`${iconBtn} !p-1`} aria-label="改名" title="改名（也可以點名稱兩下）"><Pencil className="size-3.5" /></button>
            <button type="button" onClick={p.onTag} className={`${iconBtn} !p-1`} aria-label="加標籤" title="加標籤，之後可以用標籤篩選"><Tag className="size-3.5" /></button>
            <button type="button" onClick={p.onFolder} className={`${iconBtn} !p-1`} aria-label="放進資料夾" title="放進資料夾"><FolderInput className="size-3.5" /></button>
            <button type="button" onClick={p.onInfo} data-testid={`media-info-${m.id}`} className={`${iconBtn} !p-1 ${p.info ? '!text-brand' : ''}`} aria-label="素材資訊" aria-pressed={p.info} title="解析度、長度、檔案大小，用在時間軸哪裡"><Info className="size-3.5" /></button>
            <button type="button" onClick={p.onRemove} className={`${iconBtn} !p-1 hover:!bg-red-50 hover:!text-red-600`} aria-label="移除素材"><Trash2 className="size-3.5" /></button>
          </div>
        </div>
        <div className={`flex shrink-0 gap-1 ${grid ? 'justify-end' : 'items-center self-center'}`}>
          {m.kind !== 'audio' && (
            <button type="button" onClick={() => addToOverlay(m)} className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-soft hover:border-brand/50 hover:text-brand" aria-label="疊加到主軌上方" title="疊加到主軌上方（畫中畫）">
              <Layers className="size-4" />
            </button>
          )}
          <button type="button" onClick={() => addToTimeline(m)} className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white hover:bg-brand-hover" aria-label={m.kind === 'audio' ? '加到音訊軌' : '加到主軌'} title={m.kind === 'audio' ? '加到音訊軌' : '接在主軌最後面'}>
            <Plus className="size-4" />
          </button>
        </div>
      </div>
      {p.foldering && <div className="mt-1.5"><FolderPicker folders={p.folders} onPick={p.onMoveFolder} /></div>}
      {p.info && <InfoPanel m={m} />}
      {p.scenes.length > 0 && (
        <div className="mt-1.5">
          <button type="button" className="flex items-center gap-1 text-[11px] font-bold text-ink-soft hover:text-ink" aria-expanded={scenesOpen} data-testid={`scenes-toggle-${m.id}`} onClick={() => setScenesOpen((v) => !v)}>
            {scenesOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            <Scissors className="size-3" /> {p.scenes.length} 個分段
          </button>
          {scenesOpen && <SceneList m={m} scenes={p.scenes} />}
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <dt className="text-ink-mute">{k}</dt>
      <dd className="min-w-0 truncate text-right font-semibold">{v}</dd>
    </div>
  );
}

/** 素材資訊、用在時間軸哪裡、自動分段 */
function InfoPanel({ m }: { m: MediaItem }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const [fps, setFps] = useState<number | null | undefined>(undefined);
  const placed = useMemo(() => layoutMain(data.clips), [data.clips]);
  const where = useMemo(() => usageOf(data, m.id, placed), [data, m.id, placed]);
  const [sens, setSens] = useState('mid');
  const [job, setJob] = useState<{ p: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const measure = async () => {
    setFps(null);
    const v = await estimateFps(m.proxy || m.url);
    setFps(v ?? undefined);
    if (v === undefined) toast('這個瀏覽器量不出幀率', 'info');
  };

  const go = (u: { type: 'clip' | 'overlay' | 'audio'; id: string; start: number }) => {
    const { setTime, select } = useEditor.getState();
    setTime(u.start);
    select({ type: u.type, id: u.id });
  };
  const label = (type: string) => (type === 'clip' ? '主軌' : type === 'overlay' ? '疊加' : '音訊');

  const detect = async () => {
    const src = m.proxy || m.url;
    if (!src) return toast('這個素材還沒有檔案，先重新提供素材', 'error');
    const ctl = new AbortController();
    abort.current = ctl;
    setJob({ p: 0 });
    try {
      const step = Math.max(0.4, m.duration / 300);
      const { diffs, times } = await sampleDiffs(src, m.duration, { step, signal: ctl.signal, onProgress: (p) => setJob({ p }) });
      const sensitivity = SENS.find((s) => s.id === sens)!.v;
      let cuts = pickCuts(diffs, times, { sensitivity, minGap: Math.max(1.5, step * 2) });
      // 切太細就留下變化最大的
      if (cuts.length + 1 > MAX_SCENES) {
        const score = new Map(times.map((t, i) => [t, diffs[i]]));
        cuts = [...cuts].sort((a, b) => score.get(b)! - score.get(a)!).slice(0, MAX_SCENES - 1).sort((a, b) => a - b);
      }
      const segs = segmentsFrom(cuts, m.duration);
      if (segs.length < 2) {
        toast('沒有找到明顯的畫面變化，可以把靈敏度調高再試一次', 'info');
        return;
      }
      const thumbs = await framesAt(src, segs.map((s) => s.in + Math.min(0.3, (s.out - s.in) / 3)));
      const made: SceneClip[] = segs.map((s, i) => ({ id: uid(), of: m.id, in: s.in, out: s.out, ...(thumbs[i] ? { thumb: thumbs[i] } : {}) }));
      useEditor.getState().commit((d) => ({ ...d, scenes: [...(d.scenes ?? []).filter((x) => x.of !== m.id), ...made] }));
      toast(`分成 ${made.length} 個片段，展開素材底下的「分段」就能一個個加到時間軸`, 'success');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message || '分段失敗', 'error');
    } finally {
      setJob(null);
      abort.current = null;
    }
  };

  return (
    <div className="mt-2 rounded-lg bg-sunken/60 p-2 text-[11px]" data-testid="media-info-panel">
      <dl>
        {m.width && m.height && <Row k="解析度" v={`${m.width} × ${m.height}`} />}
        <Row k="長度" v={m.kind === 'image' ? '圖片（可自訂）' : formatTime(m.duration, true)} />
        {m.kind === 'video' && (
          <Row
            k="幀率"
            v={
              fps === undefined ? (
                <button type="button" className="font-bold text-brand hover:underline" data-testid="measure-fps" onClick={() => void measure()}>測量</button>
              ) : fps === null ? (
                '測量中…'
              ) : (
                `${fps} fps`
              )
            }
          />
        )}
        {m.local && <Row k="檔案大小" v={sizeText(m.local.size)} />}
        {m.local && <Row k="原始檔名" v={m.local.fileName} />}
      </dl>
      <div className="mt-1.5 border-t border-line pt-1.5">
        <div className="font-bold text-ink-soft">用在哪裡（{where.length} 處）</div>
        {where.length === 0 ? (
          <div className="mt-0.5 text-ink-mute">還沒用在時間軸上</div>
        ) : (
          <ul className="mt-1 flex flex-wrap gap-1">
            {where.map((u) => (
              <li key={u.id}>
                <button type="button" data-testid="usage-jump" onClick={() => go(u)} className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-semibold hover:border-brand/50 hover:text-brand" title="跳到時間軸上的這個位置">
                  {label(u.type)} {formatTime(u.start)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {m.kind === 'video' && m.duration >= 8 && (
        <div className="mt-1.5 border-t border-line pt-1.5">
          <div className="font-bold text-ink-soft">自動分段</div>
          <p className="mt-0.5 leading-relaxed text-ink-mute">找出畫面換了的地方，把長影片切成一個個片段列在底下，不會改動原檔。</p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <select aria-label="分段靈敏度" className="h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px] outline-none" value={sens} onChange={(e) => setSens(e.target.value)} disabled={!!job}>
              {SENS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            {job ? (
              <>
                <span className="flex items-center gap-1 text-ink-soft"><Loader2 className="size-3 animate-spin" /> 分析中 {Math.round(job.p * 100)}%</span>
                <button type="button" className="ml-auto font-bold text-ink-mute underline" onClick={() => abort.current?.abort()}>取消</button>
              </>
            ) : (
              <Button size="sm" variant="secondary" data-testid="detect-scenes" onClick={() => void detect()}>
                <Scissors className="size-3.5" /> 偵測分段
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SceneList({ m, scenes }: { m: MediaItem; scenes: SceneClip[] }) {
  const toast = useToast();
  return (
    <div className="mt-1 space-y-1" data-testid="scene-list">
      <div className="flex gap-2 text-[11px] font-bold">
        <button
          type="button"
          className="text-brand hover:underline"
          onClick={() => {
            scenes.forEach((s) => addToTimeline(m, undefined, { in: s.in, out: s.out }));
            toast(`已把 ${scenes.length} 個片段依序加到主軌`, 'success');
          }}
        >
          全部加到主軌
        </button>
        <button type="button" className="text-ink-mute hover:text-red-600" onClick={() => useEditor.getState().commit((d) => ({ ...d, scenes: d.scenes?.filter((x) => x.of !== m.id) }))}>
          清除分段
        </button>
      </div>
      {scenes.map((s, i) => (
        <div key={s.id} className="flex items-center gap-2 rounded-lg bg-sunken/60 p-1">
          <div className="grid h-8 w-12 shrink-0 place-items-center overflow-hidden rounded bg-sunken">
            {s.thumb ? <img src={s.thumb} alt="" className="h-full w-full object-cover" /> : <Film className="size-3.5 text-ink-mute" />}
          </div>
          <div className="min-w-0 flex-1 text-[11px]">
            <div className="font-bold">片段 {i + 1}</div>
            <div className="text-ink-mute tabular-nums">{formatTime(s.in)}–{formatTime(s.out)}（{formatTime(s.out - s.in)}）</div>
          </div>
          <button type="button" onClick={() => addToOverlay(m, undefined, { in: s.in, out: s.out })} className="grid size-7 place-items-center rounded-lg border border-line text-ink-soft hover:border-brand/50 hover:text-brand" aria-label={`疊加片段 ${i + 1}`} title="疊加到主軌上方"><Layers className="size-3.5" /></button>
          <button type="button" onClick={() => addToTimeline(m, undefined, { in: s.in, out: s.out })} className="grid size-7 place-items-center rounded-lg bg-brand text-white hover:bg-brand-hover" aria-label={`加入片段 ${i + 1} 到主軌`} data-testid="scene-add"><Plus className="size-3.5" /></button>
        </div>
      ))}
    </div>
  );
}
