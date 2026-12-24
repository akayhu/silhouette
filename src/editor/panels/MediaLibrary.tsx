import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Bookmark, ListPlus, WandSparkles, ChevronDown, ChevronRight, Eye, Film, FolderInput, ImageIcon, Info, LayoutGrid, Layers, List, Loader2, Music, Pencil, Plus, Scissors, Search, Star, Tag, Trash2, Brush, Download, Copy as CopyIcon, FileDown, AlertTriangle } from 'lucide-react';
import { isMissing } from '../../lib/localMedia';
import { allTags, filterMedia, isFiltering, NO_FILTER, withTag, withoutTag, type KindFilter, type MediaFilter } from '../../lib/mediaFilter';
import { folderNames, normalizeFolder, referencedIds, renamed, sizeText, SORT_LABELS, sortMedia, unusedMedia, useCounts, usageOf, withFolder, type SortKey } from '../../lib/mediaOrganize';
import { batchRename, downloadName, GROUP_LABELS, groupMedia, ORIENTATION_LABELS, replaceEverywhere, RES_LABELS, type GroupMode } from '../../lib/mediaTools';
import { MARKER_COLORS, MAX_NOTE } from '../../lib/chapters';
import { estimateFps, framesAt, sampleDiffs } from '../../lib/mediaProbe';
import { DEFAULT_SCENE, MAX_SCENES, pickCuts, segmentsFrom, type SceneClip } from '../../lib/sceneDetect';
import { formatTime, uid } from '../../lib/format';
import { layoutMain } from '../../lib/timeline';
import type { MediaItem } from '../../lib/types';
import { Button, Modal, useToast, useUpgrade } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useAutoEdit } from '../AutoEditDialog';
import { openMix } from '../toolNav';
import { pickForMix } from './mixJob';
import { MediaPreview } from '../MediaPreview';
import { useEditor } from '../store';
import { healthFlags } from '../../lib/mediaHealth';
import { addToOverlay, addToTimeline, MEDIA_DRAG_TYPE, patchMedia, placeAt, ProxyTag } from './MediaPanel';
import { audioPeaks } from '../../lib/media';
import { useCommon } from './CommonLibrary';
import { ContextMenu, type MenuItem } from '../ContextMenu';
import { CompareDialog, DuplicatesDialog } from '../LibraryDialogs';
import { COLLECTIONS, findDuplicateGroups, mediaListCsv, type Collection } from '../../lib/libraryTools';
import { removeMedia } from '../../lib/mediaOrganize';

const VIEW_KEY = 'silhouette.mediaView';
const SORT_KEY = 'silhouette.mediaSort';
const GROUP_KEY = 'silhouette.mediaGroup';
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
  const listed = useMemo(() => media.filter((m) => m.origin !== 'stem' && !m.sticker), [media]);
  const refs = useMemo(() => referencedIds(data), [data]);
  const uses = useMemo(() => useCounts(data), [data]);
  const [filter, setFilter] = useState<MediaFilter>(NO_FILTER);
  const [sort, setSort] = useState<SortKey>(() => read(SORT_KEY, Object.keys(SORT_LABELS) as SortKey[], 'manual'));
  const [view, setView] = useState<'list' | 'grid'>(() => read(VIEW_KEY, ['list', 'grid'] as const, 'list'));
  const visible = useMemo(() => sortMedia(filterMedia(listed, filter, refs, { uses, now: Date.now(), missing: isMissing }), sort, uses), [listed, filter, refs, sort, uses]);
  const missingCount = useMemo(() => listed.filter(isMissing).length, [listed]);
  const dupGroups = useMemo(() => findDuplicateGroups(listed, uses), [listed, uses]);
  const [dupOpen, setDupOpen] = useState(false);
  const [comparing, setComparing] = useState<[MediaItem, MediaItem] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; m: MediaItem } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const tags = useMemo(() => allTags(listed), [listed]);
  const folders = useMemo(() => folderNames(listed), [listed]);
  const [groupMode, setGroupMode] = useState<GroupMode>(() => read(GROUP_KEY, Object.keys(GROUP_LABELS) as GroupMode[], 'folder'));
  const groups = useMemo(() => groupMedia(visible, groupMode), [visible, groupMode]);
  const [batch, setBatch] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const lastPicked = useRef<string | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [foldering, setFoldering] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<MediaItem | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [removing, setRemoving] = useState<Set<string> | null>(null);
  const { user } = useAuth();
  const upgrade = useUpgrade();
  const autoEdit = (m: MediaItem) => {
    if (user?.plan !== 'pro') return upgrade('自動剪輯是專業版功能，會自動剪掉空拍並加上字幕。');
    if (isMissing(m)) return toast('這個素材還沒有檔案，先重新提供素材', 'error');
    useAutoEdit.getState().enqueue(m);
  };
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
    box.current?.focus({ preventScroll: true });
  };
  const clearPicked = () => (setPicked(new Set()), (lastPicked.current = null));

  const removeIds = (ids: Set<string>) => useEditor.getState().commit((d) => removeMedia(d, ids));
  /** 時間軸上用到的素材先問；沒用到的直接移除 */
  const requestRemove = (ids: Set<string>) => {
    if ([...ids].some((id) => refs.has(id))) return setRemoving(ids);
    finishRemove(ids);
  };
  const finishRemove = (ids: Set<string>) => {
    removeIds(ids);
    setRemoving(null);
    toast(`已移除 ${ids.size} 個素材`, 'success', { label: '復原', run: () => useEditor.getState().undo() });
    clearPicked();
  };
  const removePicked = () => requestRemove(new Set(pickedItems.map((m) => m.id)));
  const insertAtPlayhead = (items: MediaItem[]) => {
    if (placeAt(items, useEditor.getState().time, 'playhead')) toast(`已插在播放頭，後面的內容往後移`, 'success');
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
    toast(`已清掉 ${ids.size} 個沒用到的素材`, 'success', { label: '復原', run: () => useEditor.getState().undo() });
  };

  const exportList = () => {
    const rows = filter.query || isFiltering(filter) ? visible : listed;
    const url = URL.createObjectURL(new Blob([mediaListCsv(rows, uses, isMissing)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '素材清單.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已匯出 ${rows.length} 個素材的清單`, 'success');
  };
  const askRelink = () => window.dispatchEvent(new CustomEvent('pianke:relink'));
  const menuItems = (m: MediaItem): MenuItem[] => {
    const group = picked.has(m.id) && picked.size > 1 ? pickedItems : [m];
    const ids = new Set(group.map((x) => x.id));
    const n = group.length > 1 ? `（${group.length} 個）` : '';
    return [
      { label: '預覽', run: () => setPreviewing(m) },
      { label: `插在播放頭${n}`, run: () => insertAtPlayhead(group) },
      { label: `加到主軌最後${n}`, run: () => group.forEach((x) => addToTimeline(x)) },
      { label: `疊加${n}`, disabled: group.every((x) => x.kind === 'audio'), run: () => group.filter((x) => x.kind !== 'audio').forEach((x) => addToOverlay(x)) },
      ...(group.length === 2 ? [{ label: '並排比較這兩個', run: () => setComparing([group[0], group[1]]) }] : []),
      { label: m.fav ? '取消收藏' : '收藏', run: () => patchMediaItems(ids, (x) => (m.fav ? (({ fav: _f, ...r }) => r)(x) : { ...x, fav: true })) },
      { label: '改名', run: () => setRenaming(m.id) },
      { label: '加標籤', run: () => setTagging(m.id) },
      { label: '放進資料夾', run: () => setFoldering(m.id) },
      { label: '素材資訊', run: () => setInfo(m.id) },
      ...(m.defaultRange ? [{ label: '清除記住的入出點', run: () => patchOne(m.id, (x) => (({ defaultRange: _r, ...r }) => r)(x)) }] : []),
      { label: `移除${n}`, run: () => requestRemove(ids) },
    ];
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
      onPatch={(fn) => patchOne(m.id, fn)}
      onRemove={() => requestRemove(new Set([m.id]))}
      onContext={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, m }))}
      onInsert={() => insertAtPlayhead([m])}
      onAutoEdit={() => autoEdit(m)}
      dragIds={() => (picked.has(m.id) ? visible.filter((x) => picked.has(x.id)).map((x) => x.id) : [m.id])}
    />
  );

  return (
    <>
      <h2 className="text-sm font-extrabold">素材庫</h2>
      {missingCount > 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft/40 p-2.5 text-xs" role="alert" data-testid="missing-banner">
          <AlertTriangle className="size-4 shrink-0 text-brand" />
          <span className="min-w-0 flex-1 leading-relaxed"><b>{missingCount} 個素材找不到原檔</b>（換了裝置或清過瀏覽器資料）。選回檔案就會依檔名和大小自動配對。</span>
          <button type="button" data-testid="missing-relink" onClick={askRelink} className="shrink-0 rounded-lg bg-brand px-2.5 py-1.5 font-bold text-white hover:bg-brand-hover">重新提供</button>
          <button type="button" data-testid="missing-filter" onClick={() => setFilter((f) => ({ ...f, collection: f.collection === 'missing' ? 'all' : 'missing' }))} className="shrink-0 font-bold text-brand hover:underline">{filter.collection === 'missing' ? '看全部' : '只看缺檔'}</button>
        </div>
      )}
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
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="快速集合">
            {COLLECTIONS.filter((c) => c.id !== 'all' && (c.id !== 'missing' || missingCount > 0)).map((c) => (
              <button key={c.id} type="button" aria-pressed={filter.collection === c.id} data-testid={`collection-${c.id}`} onClick={() => setFilter((f) => ({ ...f, collection: f.collection === c.id ? 'all' : (c.id as Collection) }))} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${filter.collection === c.id ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft hover:text-ink'}`}>
                {c.label}{c.id === 'missing' ? ` ${missingCount}` : ''}
              </button>
            ))}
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
            {dupGroups.length > 0 && (
              <button type="button" data-testid="open-dups" onClick={() => setDupOpen(true)} className="grid h-8 w-8 place-items-center rounded-lg bg-sunken text-ink-soft transition hover:text-brand" aria-label={`找到 ${dupGroups.length} 組重複素材，點開整理`} title={`找到 ${dupGroups.length} 組重複素材`}>
                <CopyIcon className="size-3.5" />
              </button>
            )}
            <button type="button" data-testid="export-list" onClick={() => exportList()} className="grid h-8 w-8 place-items-center rounded-lg bg-sunken text-ink-soft transition hover:text-brand" aria-label="匯出素材清單（CSV）" title="匯出素材清單（CSV）">
              <FileDown className="size-3.5" />
            </button>
            {cleanup.items.length > 0 && (
              <button type="button" data-testid="open-cleanup" onClick={() => setCleaning(true)} className="grid h-8 w-8 place-items-center rounded-lg bg-sunken text-ink-soft transition hover:text-brand" aria-label="清理沒用到的素材" title={`清理沒用到的素材（${cleanup.items.length} 個）`}>
                <Brush className="size-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <select aria-label="分組方式" data-testid="media-group" className="h-8 min-w-0 flex-1 rounded-lg bg-sunken px-1.5 text-[11px] font-bold text-ink-soft outline-none" value={groupMode} onChange={(e) => { setGroupMode(e.target.value as GroupMode); write(GROUP_KEY, e.target.value); setCollapsed(new Set()); }}>
              {(Object.keys(GROUP_LABELS) as GroupMode[]).map((k) => (
                <option key={k} value={k}>分組：{GROUP_LABELS[k]}</option>
              ))}
            </select>
            <select aria-label="畫面方向" data-testid="media-shape" className="h-8 min-w-0 flex-1 rounded-lg bg-sunken px-1.5 text-[11px] font-bold text-ink-soft outline-none" value={filter.shape ?? ''} onChange={(e) => setFilter((f) => ({ ...f, shape: (e.target.value || null) as MediaFilter['shape'] }))}>
              <option value="">方向：全部</option>
              {(Object.keys(ORIENTATION_LABELS) as (keyof typeof ORIENTATION_LABELS)[]).map((k) => (
                <option key={k} value={k}>{ORIENTATION_LABELS[k]}</option>
              ))}
            </select>
            <select aria-label="解析度" data-testid="media-res" className="h-8 min-w-0 flex-1 rounded-lg bg-sunken px-1.5 text-[11px] font-bold text-ink-soft outline-none" value={filter.res ?? ''} onChange={(e) => setFilter((f) => ({ ...f, res: (e.target.value || null) as MediaFilter['res'] }))}>
              <option value="">解析度：全部</option>
              {(Object.keys(RES_LABELS) as (keyof typeof RES_LABELS)[]).map((k) => (
                <option key={k} value={k}>{RES_LABELS[k]}</option>
              ))}
            </select>
          </div>
          {listed.some((m) => m.color) && (
            <div className="flex items-center gap-1.5" role="group" aria-label="顏色標籤">
              {MARKER_COLORS.filter((c) => listed.some((m) => m.color === c)).map((c) => (
                <button key={c} type="button" aria-label={`只看顏色 ${c}`} aria-pressed={filter.color === c} onClick={() => setFilter((f) => ({ ...f, color: f.color === c ? null : c }))} className={`size-5 rounded-full border-2 transition ${filter.color === c ? 'border-ink' : 'border-transparent hover:border-line'}`} style={{ background: c }} />
              ))}
            </div>
          )}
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
            <Button size="sm" variant="secondary" data-testid="picked-mix" onClick={() => { if (pickForMix(pickedItems) < 2) return toast('智能混剪至少要選 2 個影片或照片', 'info'); openMix(); clearPicked(); }}>混剪</Button>
            {pickedItems.length === 2 && <Button size="sm" variant="secondary" data-testid="picked-compare" onClick={() => setComparing([pickedItems[0], pickedItems[1]])}>比較</Button>}
            <Button size="sm" variant="secondary" data-testid="picked-insert" onClick={() => (insertAtPlayhead(pickedItems), clearPicked())}>插在播放頭</Button>
            <button type="button" className={iconBtn} aria-label="收藏選取的素材" title="收藏／取消收藏" onClick={favPicked}><Star className="size-3.5" /></button>
            <button type="button" className={iconBtn} aria-label="批次改名" title="批次改名" data-testid="picked-rename" onClick={() => setBatch((v) => !v)}><Pencil className="size-3.5" /></button>
            <button type="button" className={iconBtn} aria-label="移到資料夾" title="移到資料夾" data-testid="picked-folder" onClick={() => setFoldering(foldering === '*' ? null : '*')}><FolderInput className="size-3.5" /></button>
            <Button size="sm" variant="danger" onClick={removePicked}>移除</Button>
            <button className="px-1 text-[11px] font-bold text-ink-mute underline" onClick={clearPicked}>取消</button>
          </div>
          {batch && <BatchRename items={pickedItems} onApply={(names) => {
            const map = new Map(pickedItems.map((m, i) => [m.id, names[i]]));
            useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (map.has(x.id) ? { ...x, name: map.get(x.id)! } : x)) }));
            toast(`已幫 ${pickedItems.length} 個素材改名`, 'success');
            setBatch(false);
          }} />}
          {foldering === '*' && <FolderPicker folders={folders} onPick={(f) => moveToFolder(new Set(pickedItems.map((m) => m.id)), f)} />}
        </div>
      )}
      <div
        ref={box}
        data-testid="media-list"
        className="mt-3 space-y-2 outline-none"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest('input,select,textarea')) return;
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            setPicked(new Set(visible.map((x) => x.id)));
          } else if (e.key === 'Escape' && picked.size) clearPicked();
          else if ((e.key === 'Delete' || e.key === 'Backspace') && picked.size) {
            e.preventDefault();
            e.nativeEvent.stopImmediatePropagation();
            removePicked();
          } else if (e.key === 'Enter' && picked.size) {
            e.preventDefault();
            insertAtPlayhead(pickedItems);
          } else if (e.key.startsWith('Arrow') && visible.length) {
            e.preventDefault();
            const at = visible.findIndex((x) => x.id === lastPicked.current);
            const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
            const next = visible[Math.max(0, Math.min(visible.length - 1, at < 0 ? 0 : at + step))];
            pick(next, { shiftKey: e.shiftKey, metaKey: false, ctrlKey: false });
            if (e.shiftKey) lastPicked.current = next.id;
            document.querySelector(`[data-testid="media-card-${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
          }
        }}
      >
        {listed.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">還沒有素材</p>}
        {listed.length > 0 && visible.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">沒有符合的素材</p>}
        {groups.map((g) => {
          const shut = g.key !== null && collapsed.has(g.key);
          return (
            <section key={g.key ?? '__none'} aria-label={g.label} className="space-y-2">
              {g.key !== null && (
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    data-testid={`folder-${g.key}`}
                    aria-expanded={!shut}
                    onClick={() =>
                      setCollapsed((s) => {
                        const n = new Set(s);
                        if (n.has(g.key!)) n.delete(g.key!);
                        else n.add(g.key!);
                        return n;
                      })
                    }
                    className="flex min-w-0 flex-1 items-center gap-1 text-left text-xs font-extrabold text-ink-soft hover:text-ink"
                  >
                    {shut ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronDown className="size-3.5 shrink-0" />}
                    <span className="truncate">{g.label}</span>
                    <span className="font-semibold text-ink-mute">{g.items.length}</span>
                  </button>
                  {g.folder && (
                    <button type="button" className="text-[11px] font-bold text-ink-mute hover:text-brand" title="素材不會刪除，只是移出這個資料夾" onClick={() => moveToFolder(new Set(g.items.map((x) => x.id)), null)}>
                      解散
                    </button>
                  )}
                </div>
              )}
              {!shut && (view === 'grid' ? <div className="grid grid-cols-2 gap-2">{g.items.map(card)}</div> : g.items.map(card))}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">可以把素材直接拖到時間軸（多選後拖其中一個就一起放）：影片和圖片丟在主軌會插在丟的位置，丟在疊加軌就疊上去，音訊丟哪裡都會放進音訊軌。點名稱兩下可以改名，星號收藏的會固定排在最前面。</p>
      <Modal open={!!removing} onClose={() => setRemoving(null)}>
        <h2 className="text-lg font-bold">時間軸上還在用</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft" data-testid="remove-warning">
          {[...(removing ?? [])].filter((id) => refs.has(id)).map((id) => `「${media.find((m) => m.id === id)?.name}」用了 ${Math.max(1, uses.get(id) ?? 0)} 處`).join('、')}。移除素材會把時間軸上這些片段一起拿掉（可以按復原）。
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setRemoving(null)}>先不要</Button>
          <Button variant="danger" data-testid="confirm-remove" onClick={() => finishRemove(removing!)}>一起移除</Button>
        </div>
      </Modal>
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
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">清完可以按復原（Ctrl／⌘+Z）全部找回，所以檔案還留著。要真的空出空間，到「上傳」分頁按「釋放空間」。</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setCleaning(false)}>先不要</Button>
          <Button variant="danger" data-testid="confirm-cleanup" onClick={doCleanup}>清掉 {cleanup.items.length} 個</Button>
        </div>
      </Modal>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.m)} onClose={() => setMenu(null)} />}
      {dupOpen && <DuplicatesDialog groups={dupGroups} uses={uses} onClose={() => setDupOpen(false)} />}
      {comparing && <CompareDialog a={comparing[0]} b={comparing[1]} onClose={() => { setComparing(null); clearPicked(); }} />}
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
  if (m.kind === 'audio') return <AudioThumb m={m} big={big} />;
  return <PictureThumb m={m} big={big} />;
}

/** 一次只解碼一個音訊檔，素材多時不會一起搶記憶體 */
let peakQueue: Promise<unknown> = Promise.resolve();
const peaksTried = new Set<string>();

function AudioThumb({ m, big }: { m: MediaItem; big: boolean }) {
  const [frac, setFrac] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (m.peaks || !m.url || m.duration > 900 || peaksTried.has(m.id)) return;
    peaksTried.add(m.id);
    peakQueue = peakQueue.then(async () => {
      const peaks = await fetch(m.url).then((r) => r.blob()).then((b) => audioPeaks(b)).catch(() => undefined);
      // 不算一個編輯動作
      if (peaks) patchMedia(new Map([[m.id, { peaks }]]));
    });
  }, [m.id, m.url, m.peaks, m.duration]);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setFrac(null);
  };
  useEffect(() => stop, []);
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center gap-px overflow-hidden rounded-lg bg-sunken px-1 ${big ? 'aspect-video w-full' : 'h-12 w-16'}`}
      data-testid="audio-thumb"
      title="滑過試聽，左右移動可以換位置"
      onMouseMove={(e) => {
        if (!m.url) return;
        const r = e.currentTarget.getBoundingClientRect();
        const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        setFrac(f);
        const t = f * m.duration;
        if (!audio.current) {
          audio.current = new Audio(m.url);
          audio.current.currentTime = t;
          // 瀏覽器還不准自動出聲時就安靜地不播
          void audio.current.play().catch(() => {});
        } else if (Math.abs(audio.current.currentTime - t) > Math.max(2, m.duration / 12)) audio.current.currentTime = t;
      }}
      onMouseLeave={stop}
    >
      {m.peaks ? (
        m.peaks.map((p, i) => <span key={i} className={`min-w-0 flex-1 rounded-full ${frac !== null && i / m.peaks!.length <= frac ? 'bg-brand' : 'bg-mint'}`} style={{ height: `${Math.max(6, p * 70)}%` }} />)
      ) : (
        <Music className="size-5 text-mint" />
      )}
      <span className="absolute right-0.5 bottom-1 rounded bg-white/90 px-1 text-[9px] font-bold text-[#16171b]">{formatTime(m.duration)}</span>
    </div>
  );
}

function PictureThumb({ m, big }: { m: MediaItem; big: boolean }) {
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
      {m.thumb ? <img src={m.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : m.kind === 'image' ? <ImageIcon className="size-5 text-ink-mute" /> : <Film className="size-5 text-ink-mute" />}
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
  onPatch: (fn: (m: MediaItem) => MediaItem) => void;
  onRemove: () => void;
  onContext: (e: React.MouseEvent) => void;
  onInsert: () => void;
  onAutoEdit: () => void;
  dragIds: () => string[];
}

function MediaCard(p: CardProps) {
  const aspect = useEditor((s) => s.data.aspect);
  const { m, grid } = p;
  const kindLabel = m.origin === 'tts' ? '朗讀配音' : m.origin === 'library' ? '音樂庫' : m.builtin ? '內建素材' : m.kind === 'video' ? '影片' : m.kind === 'image' ? '圖片' : '音訊';
  const KindIcon = m.kind === 'video' ? Film : m.kind === 'image' ? ImageIcon : Music;
  const [scenesOpen, setScenesOpen] = useState(false);
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MEDIA_DRAG_TYPE, p.dragIds().join(','));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      aria-selected={p.picked}
      onContextMenu={p.onContext}
      data-testid={`media-card-${m.id}`}
      onClick={(e) => !(e.target as HTMLElement).closest('button,input,select,a') && p.onPick(e)}
      className={`group rounded-xl border bg-surface p-1.5 transition [contain-intrinsic-size:auto_96px] [content-visibility:auto] hover:border-brand/40 hover:shadow-card ${p.picked ? 'border-brand bg-brand-soft/40' : 'border-line'}`}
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
            <div className="flex items-center gap-1.5">
              {m.color && <span className="size-2.5 shrink-0 rounded-full" style={{ background: m.color }} aria-label="顏色標籤" data-testid="color-dot" />}
              <div className="min-w-0 truncate text-xs font-bold" title="點兩下改名" onDoubleClick={p.onRename}>{m.name}</div>
            </div>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-ink-mute">
            <KindIcon className="size-3" />
            {kindLabel}
            {p.used && <span className="rounded bg-mint-soft px-1 font-bold text-mint">{p.uses > 1 ? `用了 ${p.uses} 處` : '使用中'}</span>}
            {isMissing(m) && <span className="rounded bg-brand-soft px-1 font-bold text-brand">需重新提供</span>}
            <ProxyTag media={m} />
            {m.defaultRange && m.kind !== 'image' && (
              <button type="button" data-testid={`range-${m.id}`} title="插入時預設只用這一段，點一下清除" onClick={() => p.onPatch((x) => (({ defaultRange: _r, ...r }) => r)(x))} className="rounded bg-sky-100 px-1 font-bold text-sky-800">
                只用 {formatTime(m.defaultRange.in)}–{formatTime(m.defaultRange.out)} ✕
              </button>
            )}
            {healthFlags(m, aspect).map((fl) => (
              <span key={fl.id} title={fl.hint} data-testid={`health-${fl.id}`} className="rounded bg-amber-100 px-1 font-bold text-amber-800">{fl.label}</span>
            ))}
          </div>
          {m.note && <div className="mt-0.5 truncate text-[10px] text-ink-soft" title={m.note}>📝 {m.note}</div>}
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
          <div className="mt-1 flex flex-wrap items-center gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
            <button type="button" onClick={p.onFav} data-testid={`media-fav-${m.id}`} className={`${iconBtn} !p-1 ${m.fav ? '!text-amber-500 opacity-100' : ''}`} aria-label={m.fav ? '取消收藏' : '收藏'} aria-pressed={!!m.fav} title={m.fav ? '取消收藏' : '收藏，固定排在最前面'}>
              <Star className={`size-3.5 ${m.fav ? 'fill-amber-400' : ''}`} />
            </button>
            <button type="button" onClick={p.onPreview} className={`${iconBtn} !p-1`} aria-label="預覽素材" title="預覽：先看一遍、選一段再加到時間軸"><Eye className="size-3.5" /></button>
            {m.kind !== 'audio' && (
              <button type="button" onClick={p.onInsert} data-testid={`media-insert-${m.id}`} className={`${iconBtn} !p-1`} aria-label="插在播放頭位置" title="插在播放頭位置，後面的內容往後移"><ListPlus className="size-3.5" /></button>
            )}
            {m.kind === 'video' && (
              <button type="button" onClick={p.onAutoEdit} data-testid={`media-autoedit-${m.id}`} className={`${iconBtn} !p-1`} aria-label="自動剪輯" title="自動剪輯：剪空拍、上字幕，選版本後接到主軌"><WandSparkles className="size-3.5" /></button>
            )}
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
      {p.info && <InfoPanel m={m} onPatch={p.onPatch} />}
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
function InfoPanel({ m, onPatch }: { m: MediaItem; onPatch: (fn: (m: MediaItem) => MediaItem) => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const [fps, setFps] = useState<number | null | undefined>(undefined);
  const placed = useMemo(() => layoutMain(data.clips), [data.clips]);
  const where = useMemo(() => usageOf(data, m.id, placed), [data, m.id, placed]);
  const common = useCommon();
  const [replacing, setReplacing] = useState(false);
  const toggleCommon = () => {
    const had = common.list.some((e) => e.id === m.id);
    if (had) common.remove(m.id);
    else if (!common.add(m)) return toast('存不下這個常用素材（瀏覽器空間不夠）', 'error');
    toast(had ? '已從我的常用移除' : '已加入我的常用，開新專案也能在「我的常用」找到', 'success');
  };
  const download = async () => {
    try {
      const blob = await (await fetch(m.url)).blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = downloadName(m, blob.type);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch {
      toast('下載不了這個素材', 'error');
    }
  };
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
        <div className="flex items-center gap-1.5" role="group" aria-label="顏色標籤">
          <span className="font-bold text-ink-soft">顏色</span>
          {MARKER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`顏色 ${c}`}
              aria-pressed={m.color === c}
              data-testid={`media-color-${c.slice(1)}`}
              onClick={() => onPatch((x) => (x.color === c ? (({ color: _c, ...r }) => r)(x) : { ...x, color: c }))}
              className={`size-5 rounded-full border-2 transition ${m.color === c ? 'border-ink' : 'border-transparent hover:border-line'}`}
              style={{ background: c }}
            />
          ))}
        </div>
        <input
          aria-label="素材備註"
          data-testid="media-note"
          className="mt-1.5 h-7 w-full rounded-lg border border-line bg-surface px-2 text-[11px] outline-none focus:border-brand"
          placeholder="備註，例如：這支是主訪"
          maxLength={MAX_NOTE}
          defaultValue={m.note ?? ''}
          onBlur={(e) => {
            const note = e.currentTarget.value.trim();
            if (note !== (m.note ?? '')) onPatch((x) => (note ? { ...x, note } : (({ note: _n, ...r }) => r)(x)));
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button type="button" data-testid="media-download" disabled={!m.url} onClick={() => void download()} className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 font-bold hover:border-brand/50 hover:text-brand disabled:opacity-50">
            <Download className="size-3" /> 下載原檔
          </button>
          {m.local && (
            <button type="button" data-testid="media-common" onClick={toggleCommon} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-bold ${common.list.some((e) => e.id === m.id) ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface hover:border-brand/50 hover:text-brand'}`}>
              <Bookmark className="size-3" /> {common.list.some((e) => e.id === m.id) ? '已在我的常用' : '加入我的常用'}
            </button>
          )}
          {m.url && (
            <button type="button" data-testid="media-replace-all" onClick={() => setReplacing(true)} className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-bold hover:border-brand/50 hover:text-brand">
              全部替換成…
            </button>
          )}
        </div>
      </div>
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
      <ReplaceAllPicker open={replacing} from={m} onClose={() => setReplacing(false)} />
    </div>
  );
}

/** 全部替換：選一個同類的素材，時間軸上所有用到目前素材的片段一次換掉 */
function ReplaceAllPicker({ open, from, onClose }: { open: boolean; from: MediaItem; onClose: () => void }) {
  const toast = useToast();
  const media = useEditor((s) => s.data.media);
  const uses = useEditor((s) => useCounts(s.data).get(from.id) ?? 0);
  const choices = media.filter((x) => x.id !== from.id && x.origin !== 'stem' && x.url && (x.kind === 'audio') === (from.kind === 'audio'));
  const apply = (next: MediaItem) => {
    const r = replaceEverywhere(useEditor.getState().data, from, next);
    if (!r) return toast('時間軸上沒有用到這個素材，沒有東西可以換', 'info');
    useEditor.getState().commit(() => r.data);
    toast(`已把 ${r.count} 處換成「${next.name}」，按復原可以還原`, 'success');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose}>
      <h2 className="text-lg font-bold">全部替換「{from.name}」</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">時間軸上用到它的 {uses} 處會換成你選的素材，裁切位置、大小、濾鏡、轉場都保留；跟原素材綁在一起的倒放、變速曲線、人聲分離會清掉。</p>
      <div className="mt-3 max-h-64 space-y-1.5 overflow-auto" data-testid="replace-choices">
        {choices.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">素材庫裡沒有其他同類的素材</p>}
        {choices.map((x) => (
          <button key={x.id} type="button" onClick={() => apply(x)} className="flex w-full items-center gap-2 rounded-xl border border-line p-1.5 text-left hover:border-brand/50">
            <span className="grid h-9 w-14 shrink-0 place-items-center overflow-hidden rounded bg-sunken">{x.thumb ? <img src={x.thumb} alt="" className="h-full w-full object-cover" /> : <Film className="size-4 text-ink-mute" />}</span>
            <span className="min-w-0 flex-1 truncate text-xs font-bold">{x.name}</span>
            <span className="text-[10px] text-ink-mute">{x.kind === 'image' ? '圖片' : formatTime(x.duration)}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" onClick={onClose}>取消</Button>
      </div>
    </Modal>
  );
}

/** 批次改名：取代、前後綴、流水號，套用前先看前幾個的結果 */
function BatchRename({ items, onApply }: { items: MediaItem[]; onApply: (names: string[]) => void }) {
  const [o, setO] = useState({ find: '', replace: '', prefix: '', suffix: '', numbered: false, start: 1, pad: 2 });
  const names = batchRename(items.map((m) => m.name), { find: o.find, replace: o.replace, prefix: o.prefix, suffix: o.suffix, number: o.numbered ? { start: o.start, pad: o.pad } : null });
  const input = 'h-7 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-[11px] outline-none focus:border-brand';
  return (
    <div className="space-y-1.5 rounded-xl bg-sunken/70 p-2" data-testid="batch-rename">
      <div className="flex gap-1.5">
        <input aria-label="尋找" className={input} placeholder="尋找" value={o.find} onChange={(e) => setO({ ...o, find: e.target.value })} />
        <input aria-label="取代成" className={input} placeholder="取代成" value={o.replace} onChange={(e) => setO({ ...o, replace: e.target.value })} />
      </div>
      <div className="flex gap-1.5">
        <input aria-label="前綴" data-testid="rename-prefix" className={input} placeholder="加在前面" value={o.prefix} onChange={(e) => setO({ ...o, prefix: e.target.value })} />
        <input aria-label="後綴" className={input} placeholder="加在後面" value={o.suffix} onChange={(e) => setO({ ...o, suffix: e.target.value })} />
      </div>
      <label className="flex items-center gap-2 text-[11px] font-semibold">
        <input type="checkbox" className="accent-brand" checked={o.numbered} onChange={(e) => setO({ ...o, numbered: e.target.checked })} /> 加流水號
        {o.numbered && (
          <>
            從 <input aria-label="起始號碼" type="number" min={0} className="h-6 w-12 rounded border border-line bg-surface px-1" value={o.start} onChange={(e) => setO({ ...o, start: Number(e.target.value) })} />
            補 <input aria-label="位數" type="number" min={1} max={6} className="h-6 w-10 rounded border border-line bg-surface px-1" value={o.pad} onChange={(e) => setO({ ...o, pad: Number(e.target.value) })} /> 位
          </>
        )}
      </label>
      <ul className="text-[11px] text-ink-soft" data-testid="rename-preview">
        {names.slice(0, 3).map((n, i) => (
          <li key={i} className="truncate">{items[i].name} → <b>{n}</b></li>
        ))}
        {names.length > 3 && <li className="text-ink-mute">…共 {names.length} 個</li>}
      </ul>
      <Button size="sm" data-testid="rename-apply" onClick={() => onApply(names)}>套用</Button>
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
