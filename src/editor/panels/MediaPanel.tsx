import { useEffect, useMemo, useRef, useState } from 'react';
import { useProxyJobs } from '../../lib/proxy';
import { isMissing, isOnServer, moveToDevice, relinkFiles, saveLocalFile, storageUsage } from '../../lib/localMedia';
import { AlertTriangle, Eye, Film, HardDrive, ImageIcon, Layers, Loader2, Music, Plus, Search, Sparkles, Square, Tag, Trash2, UploadCloud, Video } from 'lucide-react';
import { allTags, filterMedia, isFiltering, NO_FILTER, withTag, withoutTag, type KindFilter, type MediaFilter } from '../../lib/mediaFilter';
import { formatTime, uid } from '../../lib/format';
import { kindOf, probe, videoPoster } from '../../lib/media';
import type { MediaItem, ProjectData } from '../../lib/types';
import { Button, Modal, ProBadge, notify, useToast, useUpgrade } from '../../components/ui';
import { convertAnimatedGif, isGifFile } from '../../lib/gifImport';
import { useAuth } from '../../lib/auth';
import { useAutoEdit } from '../AutoEditDialog';
import { MediaPreview } from '../MediaPreview';
import { RecordVideoDialog } from '../RecordVideoDialog';
import { ColorBlockDialog } from '../ColorBlockDialog';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { audioCategoryOf, DEFAULT_OVERLAY_TRANSFORM, freeOverlayLane, mainInsertIndex } from '../../lib/timeline';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';

type Section = 'upload' | 'images' | 'library';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'upload', label: '上傳' },
  { id: 'images', label: '常用圖片' },
  { id: 'library', label: '素材' },
];

/** 拖曳素材到時間軸時，用來傳素材 id 的資料類型 */
export const MEDIA_DRAG_TYPE = 'application/x-pianke-media';

/** at：丟在時間軸的哪一秒；沒有就接在主軌最後（音訊放在播放頭） */
export function addToTimeline(m: MediaItem, at?: number, range?: { in: number; out: number }) {
  if (!ensureUnlocked(m.kind === 'audio' ? `audio-${audioCategoryOf(m)}` : 'main')) return;
  const { commit, time } = useEditor.getState();
  if (m.kind === 'audio') {
    commit((d) => ({ ...d, audio: [...d.audio, { id: uid(), mediaId: m.id, start: at ?? time, in: range?.in ?? 0, out: range?.out ?? m.duration, volume: 1 }] }));
  } else {
    const clip = { id: uid(), mediaId: m.id, in: range?.in ?? 0, out: range?.out ?? m.duration, speed: 1, volume: 1 };
    commit((d) => {
      const clips = [...d.clips];
      clips.splice(at === undefined ? clips.length : mainInsertIndex(d.clips, at), 0, clip);
      return { ...d, clips };
    });
  }
}

/** 疊加到主軌上方：從播放頭開始，找沒被佔用的最低層；佔滿就往上疊一層 */
export function addToOverlay(m: MediaItem, at?: number, range?: { in: number; out: number }) {
  if (!ensureUnlocked('overlay')) return;
  const { commit, time: playhead, select, data } = useEditor.getState();
  const time = at ?? playhead;
  const len = m.kind === 'image' ? 3 : range ? range.out - range.in : m.duration;
  const lane = freeOverlayLane(data.overlays, time, time + len);
  // 每往上一層位置稍微錯開，疊起來看得出層次
  const offset = Math.min(lane, 3) * 0.06;
  const item = {
    id: uid(),
    mediaId: m.id,
    start: time,
    in: range?.in ?? 0,
    out: (range?.in ?? 0) + len,
    speed: 1,
    volume: 1,
    lane,
    opacity: 1,
    transform: { ...DEFAULT_OVERLAY_TRANSFORM, x: 0.18 - offset, y: -0.22 + offset },
  };
  commit((d) => ({ ...d, overlays: [...d.overlays, item] }));
  select({ type: 'overlay', id: item.id });
}

/**
 * 加入一個素材檔：讀出長度與縮圖、存到這台裝置（本機優先），加進素材庫。
 * 素材面板與首次使用引導共用；不放上時間軸，由呼叫端決定。
 */
export async function importMediaFile(original: File): Promise<MediaItem> {
  // 動態 GIF 先在這台電腦轉成影片，才能在時間軸上播放和匯出；轉不了就當一般圖片
  let file = original;
  if (isGifFile(original)) {
    const video = await convertAnimatedGif(original);
    if (video) {
      file = video;
      notify(`「${original.name}」是動態 GIF，已轉成影片加入（透明的地方會變黑色，疊加時混合模式選「濾色」黑色就會消失）`, 'info');
    }
  }
  const kind = kindOf(file);
  if (!kind) throw new Error(`不支援的檔案：${file.name}`);
  const preview = URL.createObjectURL(file);
  try {
    const meta = await probe(preview, kind);
    const thumb = kind === 'video' ? await videoPoster(preview) : kind === 'image' ? await imageThumb(preview) : undefined;
    const id = uid();
    const { url, local } = await saveLocalFile(id, file, file.name);
    const m: MediaItem = { id, name: file.name.replace(/\.[^.]+$/, ''), kind, url, origin: 'upload', thumb, local, ...meta };
    useEditor.getState().commit((d) => ({ ...d, media: [...d.media, m] }));
    return m;
  } finally {
    URL.revokeObjectURL(preview);
  }
}

export function MediaPanel() {
  const [section, setSection] = useState<Section>('upload');
  const projectId = useEditor((s) => s.projectId)!;
  const media = useEditor((s) => s.data.media);
  /** 分離出的人聲跟著原本的片段走，不另外列在素材庫 */
  const listed = useMemo(() => media.filter((m) => m.origin !== 'stem'), [media]);
  const images = useMemo(() => media.filter((m) => m.kind === 'image'), [media]);
  const clips = useEditor((s) => s.data.clips);
  const audio = useEditor((s) => s.data.audio);
  const used = useMemo(() => new Set([...clips.map((c) => c.mediaId), ...audio.map((a) => a.mediaId)]), [clips, audio]);
  const [uploading, setUploading] = useState<{ name: string }[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const upgrade = useUpgrade();
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';
  // 選了影片先問要不要自動剪輯（專業版功能；免費版選自動剪輯會看到升級說明，檔案照常加入）
  const [asking, setAsking] = useState<File[] | null>(null);

  const upload = (files: FileList | File[]) => {
    // 先轉成陣列：呼叫端接著會清空 input，FileList 會跟著變空
    const list = Array.from(files);
    if (list.some((f) => kindOf(f) === 'video')) setAsking(list);
    else void addFiles(list, false);
  };
  const answer = (autoEdit: boolean) => {
    const list = asking;
    setAsking(null);
    if (!list) return;
    if (autoEdit && !isPro) {
      upgrade('上傳後自動剪輯是專業版功能，會自動剪掉空拍並加上字幕。影片已先照原樣加入。');
      return void addFiles(list, false);
    }
    void addFiles(list, autoEdit);
  };

  const addFiles = async (files: File[], autoEdit: boolean) => {
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) {
        toast(`不支援的檔案：${file.name}`, 'error');
        continue;
      }
      const item = { name: file.name };
      setUploading((u) => [...u, item]);
      try {
        const first = useEditor.getState().data.clips.length === 0 && kind !== 'audio';
        const m = await importMediaFile(file);
        // 影片交給自動剪輯，分析完讓使用者選版本後才放上時間軸
        if (kind === 'video' && autoEdit) useAutoEdit.getState().enqueue(m);
        else if (first) addToTimeline(m);
      } catch (err) {
        toast((err as Error).message, 'error');
      } finally {
        setUploading((u) => u.filter((x) => x !== item));
      }
    }
  };

  const missing = media.filter(isMissing);
  const relinkInput = useRef<HTMLInputElement>(null);
  const [relinking, setRelinking] = useState(false);
  const relink = async (files: FileList) => {
    setRelinking(true);
    try {
      const found = await relinkFiles(useEditor.getState().data.media, Array.from(files));
      if (found.length) {
        patchMedia(new Map(found.map((f) => [f.id, { url: f.url }])));
      }
      const left = missing.length - found.length;
      toast(found.length ? `已找回 ${found.length} 個素材${left ? `，還有 ${left} 個沒配對到` : ''}` : '選的檔案和找不到的素材對不上，請確認是原本的檔案', found.length && !left ? 'success' : 'info');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setRelinking(false);
    }
  };

  // 舊專案還放在伺服器上的素材：移到這台裝置
  const remote = media.filter(isOnServer);
  const [moving, setMoving] = useState<string | null>(null);
  const move = async () => {
    setMoving('準備中…');
    try {
      const moved = await moveToDevice(useEditor.getState().data.media, (done, total) => setMoving(`下載中 ${done}／${total}`));
      patchMedia(new Map(moved.map((m) => [m.id, { url: m.url, local: m.local }])));
      toast(`已把 ${moved.length} 個素材移到這台裝置，伺服器上的檔案會在存檔後刪除`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setMoving(null);
    }
  };

  // 這台裝置的瀏覽器空間用量
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => {
    void storageUsage().then(setUsage);
  }, [media.length]);

  // 素材庫多選：點一下選取、Ctrl／⌘ 點選加減、Shift 點選一段、Ctrl／⌘+A 全選
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const lastPicked = useRef<string | null>(null);
  // 搜尋、類型篩選和標籤
  const [filter, setFilter] = useState<MediaFilter>(NO_FILTER);
  const visible = useMemo(() => filterMedia(listed, filter, used), [listed, filter, used]);
  const tags = useMemo(() => allTags(listed), [listed]);
  const [tagging, setTagging] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<MediaItem | null>(null);
  const [recording, setRecording] = useState(false);
  const [block, setBlock] = useState(false);
  const setTags = (id: string, fn: (m: MediaItem) => MediaItem) => useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === id ? fn(x) : x)) }));
  const pickedItems = listed.filter((m) => picked.has(m.id));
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
  const removePicked = () => {
    const ids = new Set(pickedItems.map((m) => m.id));
    useEditor.getState().commit((d) => ({
      ...d,
      media: d.media.filter((x) => !ids.has(x.id)),
      clips: d.clips.filter((c) => !ids.has(c.mediaId)),
      audio: d.audio.filter((a) => !ids.has(a.mediaId)),
    }));
    toast(`已移除 ${ids.size} 個素材`, 'success');
    clearPicked();
  };
  const addPicked = (overlay: boolean) => {
    const items = pickedItems.filter((m) => (overlay ? m.kind !== 'audio' : true));
    if (!items.length) return toast('選取的素材不能這樣加入', 'info');
    items.forEach((m) => (overlay ? addToOverlay(m) : addToTimeline(m)));
    toast(`已加入 ${items.length} 個素材`, 'success');
    clearPicked();
  };
  const removeMedia = (m: MediaItem) => {
    useEditor.getState().commit((d) => ({
      ...d,
      media: d.media.filter((x) => x.id !== m.id),
      clips: d.clips.filter((c) => c.mediaId !== m.id),
      audio: d.audio.filter((a) => a.mediaId !== m.id),
    }));
  };

  const videos = asking?.filter((f) => kindOf(f) === 'video').length ?? 0;

  return (
    <PanelShell>
      <Modal open={!!asking} onClose={() => answer(false)}>
        <h2 className="flex items-center gap-2 text-xl font-extrabold">
          <Sparkles className="size-5 text-coral" /> 要自動剪輯嗎？
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          {videos > 1 ? `這 ${videos} 支影片` : '這支影片'}可以先剪掉沒有人聲的空拍、自動上字幕，完成後讓你選剪輯前或剪輯後的版本。
        </p>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => answer(false)}>
            不用，直接加入
          </Button>
          <Button onClick={() => answer(true)}>
            <Sparkles className="size-4" /> 自動剪輯
            {!isPro && <ProBadge className="ml-1" />}
          </Button>
        </div>
      </Modal>
      <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
      <div className={panelContentClass}>
      {section === 'upload' && <>
      <h2 className="text-sm font-extrabold">上傳素材</h2>
      <button
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          upload(e.dataTransfer.files);
        }}
        className={`mt-3 flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${over ? 'border-brand bg-brand-soft/60' : 'border-line hover:border-brand/50 hover:bg-brand-soft/30'}`}
      >
        <UploadCloud className="size-7 text-brand" />
        <span className="mt-2 text-sm font-bold">加入影片、圖片、音樂</span>
        <span className="mt-0.5 text-xs text-ink-mute">點一下或把檔案拖進來</span>
      </button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setRecording(true)} data-testid="open-record">
        <Video className="size-4" /> 錄螢幕或鏡頭
      </Button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setBlock(true)} data-testid="open-block">
        <Square className="size-4" /> 加色塊或黑場
      </Button>
      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-mute">
        <HardDrive className="mt-0.5 size-3.5 shrink-0" />
        素材只存在這台裝置的瀏覽器裡，不會上傳。換電腦或清除瀏覽器資料後需要重新提供素材，請保留原始檔案，或在「我的專案」匯出專案檔備份。
      </p>
      {usage && (
        <p className="mt-1 pl-5 text-[11px] text-ink-mute tabular-nums">
          這台裝置已使用 {formatBytes(usage.used)}，瀏覽器可用上限約 {formatBytes(usage.quota)}
        </p>
      )}
      {remote.length > 0 && (
        <div className="mt-3 rounded-xl border border-line bg-sunken/60 p-3">
          <div className="text-xs font-bold">{remote.length} 個素材還存在伺服器上</div>
          <div className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">
            這是改成本機剪輯之前上傳的。移到這台裝置後，伺服器上的檔案會刪除；之後換裝置時，需要重新提供素材。
          </div>
          <button
            className="mt-2 w-full rounded-lg border border-ink/20 bg-surface py-2 text-xs font-bold hover:border-brand hover:text-brand disabled:opacity-50"
            disabled={!!moving}
            onClick={() => void move()}
          >
            {moving ?? '移到這台裝置'}
          </button>
        </div>
      )}
      {missing.length > 0 && (
        <div className="mt-3 rounded-xl border border-brand/30 bg-brand-soft/40 p-3" role="alert">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-brand" />
            <div className="min-w-0 flex-1 text-xs">
              <div className="font-bold">這台裝置找不到 {missing.length} 個素材</div>
              <div className="mt-0.5 leading-relaxed text-ink-soft">
                可能是換了電腦或清除過瀏覽器資料。選回原本的檔案就能接著剪（可以一次選多個，會依檔名和大小自動配對）。
              </div>
              <div className="mt-1 truncate text-[11px] text-ink-mute">{missing.map((m) => m.local!.fileName).join('、')}</div>
            </div>
          </div>
          <button
            className="mt-2 w-full rounded-lg bg-brand py-2 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50"
            disabled={relinking}
            onClick={() => relinkInput.current?.click()}
          >
            {relinking ? '配對中…' : '重新提供素材'}
          </button>
          <input ref={relinkInput} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={(e) => (e.target.files && relink(e.target.files), (e.target.value = ''))} />
        </div>
      )}
      <input ref={input} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ''))} />
      </>}

      {section === 'images' && <>
      <h2 className="text-sm font-extrabold">常用疊加圖片</h2>
      {images.length === 0 ? (
        <p className="mt-3 py-6 text-center text-xs text-ink-mute">素材庫裡還沒有圖片，加進來的圖片會自動列在這裡</p>
      ) : (
        <div className="mt-3">
          <div className="grid grid-cols-5 gap-1.5">
            {images.map((m) => (
              <button
                key={m.id}
                onClick={() => addToOverlay(m)}
                className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-sunken hover:border-brand/50"
                aria-label={`疊加「${m.name}」到播放頭位置`}
                title={`疊加「${m.name}」`}
              >
                {m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="m-auto size-5 text-ink-mute" />}
                <span className="absolute inset-0 hidden items-center justify-center bg-ink/55 group-hover:flex">
                  <Layers className="size-4 text-white" />
                </span>
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">點一下直接疊加到播放頭位置，適合品牌圖卡、Logo 這類常重複用的圖片。</p>
        </div>
      )}
      </>}

      {section === 'library' && <>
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
            <button type="button" aria-pressed={filter.unusedOnly} onClick={() => setFilter((f) => ({ ...f, unusedOnly: !f.unusedOnly }))} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${filter.unusedOnly ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`} title="只看還沒用在時間軸上的素材">
              沒用到的
            </button>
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
        <div className="sticky top-0 z-10 mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-brand/30 bg-surface p-2 shadow-card" role="toolbar" aria-label="選取的素材">
          <span className="mr-auto text-xs font-bold">已選 {pickedItems.length} 個</span>
          <Button size="sm" variant="secondary" onClick={() => addPicked(false)}>加入主軌</Button>
          <Button size="sm" variant="secondary" onClick={() => addPicked(true)}>疊加</Button>
          <Button size="sm" variant="danger" onClick={removePicked}>移除</Button>
          <button className="px-1 text-[11px] font-bold text-ink-mute underline" onClick={clearPicked}>取消</button>
        </div>
      )}
      <div
        className="mt-3 space-y-2 outline-none"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            setPicked(new Set(visible.map((x) => x.id)));
          } else if (e.key === 'Escape' && picked.size) clearPicked();
        }}
      >
        {uploading.map((u) => (
          <div key={u.name} className="flex items-center gap-3 rounded-xl bg-sunken/70 p-2 text-xs font-semibold text-ink-soft">
            <Loader2 className="size-4 animate-spin" /> 加入中：<span className="truncate">{u.name}</span>
          </div>
        ))}
        {listed.length === 0 && uploading.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">還沒有素材</p>}
        {listed.length > 0 && visible.length === 0 && <p className="py-6 text-center text-xs text-ink-mute">沒有符合的素材</p>}
        {visible.map((m) => (
          <div
            key={m.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            aria-selected={picked.has(m.id)}
            onClick={(e) => !(e.target as HTMLElement).closest('button') && pick(m, e)}
            className={`group flex cursor-pointer items-center gap-3 rounded-xl border bg-surface p-1.5 transition hover:border-brand/40 hover:shadow-card ${picked.has(m.id) ? 'border-brand bg-brand-soft/40' : 'border-line'}`}
          >
            <div className="relative grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken">
              {m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" /> : m.kind === 'audio' ? <Music className="size-5 text-mint" /> : <Film className="size-5 text-ink-mute" />}
              <span className="absolute right-0.5 bottom-0.5 rounded bg-white/90 px-1 text-[9px] font-bold text-[#16171b]">{formatTime(m.duration)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold">{m.name}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[10px] text-ink-mute">
                {m.kind === 'video' ? <Film className="size-3" /> : m.kind === 'image' ? <ImageIcon className="size-3" /> : <Music className="size-3" />}
                {m.origin === 'tts' ? '朗讀配音' : m.origin === 'library' ? '音樂庫' : m.kind === 'video' ? '影片' : m.kind === 'image' ? '圖片' : '音訊'}
                {used.has(m.id) && <span className="ml-1 rounded bg-mint-soft px-1 font-bold text-mint">使用中</span>}
                {isMissing(m) && <span className="ml-1 rounded bg-brand-soft px-1 font-bold text-brand">需重新提供</span>}
                <ProxyTag media={m} />
              </div>
              {(m.tags?.length || tagging === m.id) && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {m.tags?.map((t) => (
                    <span key={t} className="inline-flex items-center gap-0.5 rounded-full bg-sunken px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">
                      #{t}
                      <button type="button" aria-label={`移除標籤 ${t}`} className="text-ink-mute hover:text-red-600" onClick={() => setTags(m.id, (x) => withoutTag(x, t))}>✕</button>
                    </span>
                  ))}
                  {tagging === m.id && (
                    <input
                      autoFocus
                      aria-label="新增標籤"
                      className="h-5 w-20 rounded-full border border-brand/40 bg-surface px-2 text-[10px] outline-none"
                      placeholder="輸入後按 Enter"
                      maxLength={14}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setTags(m.id, (x) => withTag(x, e.currentTarget.value));
                          e.currentTarget.value = '';
                        } else if (e.key === 'Escape') setTagging(null);
                      }}
                      onBlur={() => setTagging(null)}
                    />
                  )}
                </div>
              )}
            </div>
            <button onClick={() => setPreviewing(m)} className="rounded-lg p-1.5 text-ink-mute opacity-0 transition group-hover:opacity-100 hover:bg-sunken hover:text-ink" aria-label="預覽素材" title="預覽：先看一遍、標出要用的那一段再插入">
              <Eye className="size-3.5" />
            </button>
            <button onClick={() => setTagging(tagging === m.id ? null : m.id)} className="rounded-lg p-1.5 text-ink-mute opacity-0 transition group-hover:opacity-100 hover:bg-sunken hover:text-ink" aria-label="加標籤" title="加標籤">
              <Tag className="size-3.5" />
            </button>
            <button onClick={() => removeMedia(m)} className="rounded-lg p-1.5 text-ink-mute opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600" aria-label="移除素材">
              <Trash2 className="size-3.5" />
            </button>
            {m.kind !== 'audio' && (
              <button
                onClick={() => addToOverlay(m)}
                className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-ink-soft hover:border-brand/50 hover:text-brand"
                aria-label="疊加到主軌上方"
                title="疊加到主軌上方（畫中畫）"
              >
                <Layers className="size-4" />
              </button>
            )}
            <button
              onClick={() => addToTimeline(m)}
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white hover:bg-brand-hover"
              aria-label={m.kind === 'audio' ? '加到音訊軌' : '加到主軌'}
              title={m.kind === 'audio' ? '加到音訊軌' : '接在主軌最後面'}
            >
              <Plus className="size-4" />
            </button>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-ink-mute">可以把素材直接拖到時間軸：影片和圖片丟在主軌會插在丟的位置，丟在疊加軌就疊上去，音訊丟哪裡都會放進音訊軌。點一下素材可以選取，Ctrl／⌘ 加選、Shift 選一段、Ctrl／⌘+A 全選，一次加入或移除。按「＋」影片和圖片會接在主軌最後面，音樂會從播放頭放進音訊軌；按「疊加」會把影片或圖片疊在主軌上方（畫中畫），可以一層一層往上疊。</p>
      </>}
      </div>
      {previewing && <MediaPreview media={previewing} onClose={() => setPreviewing(null)} />}
      {recording && <RecordVideoDialog onClose={() => setRecording(false)} />}
      {block && <ColorBlockDialog onClose={() => setBlock(false)} />}
    </PanelShell>
  );
}

/** 高解析度影片的預覽代理檔狀態：背景轉檔中、或已經加速 */
function ProxyTag({ media }: { media: MediaItem }) {
  const job = useProxyJobs((s) => s.jobs[media.id]);
  if (job) {
    return (
      <span className="ml-1 rounded bg-sunken px-1 font-bold text-ink-soft" title="高解析度影片正在背景轉成預覽用的小檔，讓拖曳和跳轉更順；匯出仍然用原檔，畫質不變。">
        {job.state === 'queued' ? '等待預覽加速' : `預覽加速中 ${Math.round(job.progress * 100)}%`}
      </span>
    );
  }
  if (!media.proxy) return null;
  return (
    <span className="ml-1 rounded bg-sunken px-1 font-bold text-ink-soft" title="預覽播放的是轉好的小檔，拖曳和跳轉更順；匯出仍然用原檔，畫質不變。">
      預覽已加速
    </span>
  );
}

function formatBytes(n: number) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/**
 * 換掉素材的網址（重新提供素材、移到這台裝置、接上預覽代理檔）：不算一個編輯動作，
 * 復原紀錄裡的舊版本也一起換，按復原不會又變回找不到或指回伺服器。
 */
export function patchMedia(changes: Map<string, Pick<Partial<MediaItem>, 'url' | 'local' | 'proxy'>>) {
  if (!changes.size) return;
  const patch = (d: ProjectData) =>
    d.media.some((m) => changes.has(m.id)) ? { ...d, media: d.media.map((m) => (changes.has(m.id) ? { ...m, ...changes.get(m.id) } : m)) } : d;
  useEditor.setState((st) => ({ data: patch(st.data), past: st.past.map(patch), future: st.future.map(patch) }));
}

function imageThumb(src: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const scale = 240 / Math.max(img.naturalWidth, img.naturalHeight);
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve('');
    img.src = src;
  });
}

