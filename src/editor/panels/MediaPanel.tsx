import { useEffect, useMemo, useRef, useState } from 'react';
import { useProxyJobs } from '../../lib/proxy';
import { planRelink, unreadableHint, type RelinkGuess } from '../../lib/mediaFiles';
import { placeMain } from '../../lib/mediaPlace';
import { audioPeaks } from '../../lib/media';
import { getFolderMode, importBatch, setFolderMode, withBusy } from '../mediaImport';
import { FOLDER_MODES, bytesText, type FolderMode } from '../../lib/importPlan';
import { probeHealth } from '../../lib/healthProbe';
import { ImportReview } from '../ImportReview';
import { PicturesPanel } from './PicturesPanel';
import { rangeFor } from '../../lib/libraryTools';
import { clampPreset, effectivePreset, placeImage, presetSpan, type PicPreset } from '../../lib/picPresets';
import { FreeSpaceDialog } from './FreeSpaceDialog';
import { builtinOf } from '../../lib/builtinMedia';
import { isMissing, isOnServer, moveToDevice, relinkFiles, saveLocalFile, storageUsage } from '../../lib/localMedia';
import { AlertTriangle, Camera, FolderUp, HardDrive, ImageIcon, Layers, Palette, Sparkles, Square, UploadCloud, Video } from 'lucide-react';
import { formatTime, uid } from '../../lib/format';
import { kindOf, probe, videoPoster } from '../../lib/media';
import type { MediaItem, ProjectData, VideoClip } from '../../lib/types';
import { Button, Modal, ProBadge, notify, useToast, useUpgrade } from '../../components/ui';
import { convertAnimatedGif, isGifFile } from '../../lib/gifImport';
import { useAuth } from '../../lib/auth';
import { useAutoEdit } from '../AutoEditDialog';
import { BuiltinDialog } from '../BuiltinDialog';
import { MediaLibrary } from './MediaLibrary';
import { CommonLibrary } from './CommonLibrary';
import { captureFrame } from '../frameCapture';
import { folderOfPath } from '../../lib/mediaTools';
import { readDropped } from '../../lib/dropFiles';
import { RecordVideoDialog } from '../RecordVideoDialog';
import { ColorBlockDialog } from '../ColorBlockDialog';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { audioCategoryOf, DEFAULT_OVERLAY_TRANSFORM, freeOverlayLane, mainInsertIndex } from '../../lib/timeline';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';

type Section = 'upload' | 'images' | 'library' | 'common';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'upload', label: '上傳' },
  { id: 'images', label: '常用圖片' },
  { id: 'library', label: '素材' },
  { id: 'common', label: '我的常用' },
];

/** 拖曳素材到時間軸時，用來傳素材 id 的資料類型 */
export const MEDIA_DRAG_TYPE = 'application/x-pianke-media';

/** at：丟在時間軸的哪一秒；沒有就接在主軌最後（音訊放在播放頭） */
export function addToTimeline(m: MediaItem, at?: number, explicit?: { in: number; out: number }) {
  if (!ensureUnlocked(m.kind === 'audio' ? `audio-${audioCategoryOf(m)}` : 'main')) return;
  // 素材記住了預設入出點（在預覽裡設的），沒另外指定時就用它
  const range = rangeFor(m, explicit);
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

function overlayItem(data: ProjectData, m: MediaItem, at: number, range?: { in: number; out: number }, override?: Partial<PicPreset>) {
  // 常用圖片：有預設（自己設的或分組慣例）就照預設的位置、大小、透明度、長度；沒有就維持原本的疊加方式
  const base = m.kind === 'image' ? effectivePreset(m) : null;
  const preset = m.kind === 'image' && (base || override) ? clampPreset({ pos: 'tr', scale: 0.5, ...base, ...override }) : null;
  const span = preset ? presetSpan(preset, at, data.duration) : null;
  const time = span?.start ?? at;
  const len = span ? span.len : m.kind === 'image' ? 3 : range ? range.out - range.in : m.duration;
  const lane = freeOverlayLane(data.overlays, time, time + len);
  // 每往上一層位置稍微錯開，疊起來看得出層次
  const offset = Math.min(lane, 3) * 0.06;
  // 內建的特效素材（顆粒、光斑、漏光…）整個蓋滿畫面，並套上適合的混合模式
  const fx = builtinOf(m.builtin);
  const full = fx?.group === '特效';
  return {
    id: uid(),
    mediaId: m.id,
    start: time,
    in: range?.in ?? 0,
    out: (range?.in ?? 0) + len,
    speed: 1,
    volume: 1,
    lane,
    opacity: preset?.opacity ?? 1,
    ...(fx?.blend ? { blend: fx.blend } : {}),
    transform: preset
      ? { ...DEFAULT_OVERLAY_TRANSFORM, ...placeImage(preset.pos, preset.scale, m.width ?? 1, m.height ?? 1, data.aspect), rotation: 0, fit: m.picGroup === 'bg' ? ('cover' as const) : ('contain' as const) }
      : full ? { x: 0, y: 0, scale: 1, rotation: 0, fit: 'cover' as const } : { ...DEFAULT_OVERLAY_TRANSFORM, x: 0.18 - offset, y: -0.22 + offset },
  };
}

/** 疊加到主軌上方：從播放頭開始，找沒被佔用的最低層；佔滿就往上疊一層 */
export function addToOverlay(m: MediaItem, at?: number, explicit?: { in: number; out: number }, override?: Partial<PicPreset>) {
  if (!ensureUnlocked('overlay')) return;
  const range = rangeFor(m, explicit);
  const { commit, time: playhead, select, data } = useEditor.getState();
  const item = overlayItem(data, m, at ?? playhead, range, override);
  commit((d) => ({ ...d, overlays: [...d.overlays, item] }));
  select({ type: 'overlay', id: item.id });
}

/**
 * 一次放幾個素材，依清單順序接在一起，算一個復原步驟。
 * overlay：疊加軌；否則影片圖片進主軌（playhead 會切開中間的片段，drop 插在片段交界），音訊進音訊軌。
 */
export function placeAt(items: MediaItem[], at: number, how: 'playhead' | 'drop' | 'overlay') {
  const visual = items.filter((m) => m.kind !== 'audio');
  const sounds = items.filter((m) => m.kind === 'audio');
  if (visual.length && !ensureUnlocked(how === 'overlay' ? 'overlay' : 'main')) return false;
  if (sounds.some((m) => !ensureUnlocked(`audio-${audioCategoryOf(m)}`))) return false;
  useEditor.getState().commit((d) => {
    let next = d;
    if (how === 'overlay') {
      let t = at;
      for (const m of visual) {
        const item = overlayItem(next, m, t);
        next = { ...next, overlays: [...next.overlays, item] };
        t += item.out - item.in;
      }
    } else {
      const clips: VideoClip[] = visual.map((m) => ({ id: uid(), mediaId: m.id, in: rangeFor(m)?.in ?? 0, out: rangeFor(m)?.out ?? m.duration, speed: 1, volume: 1 }));
      next = placeMain(next, clips, at, how);
    }
    let t = at;
    for (const m of sounds) {
      next = { ...next, audio: [...next.audio, { id: uid(), mediaId: m.id, start: t, in: rangeFor(m)?.in ?? 0, out: rangeFor(m)?.out ?? m.duration, volume: 1 }] };
      t += m.duration;
    }
    return next;
  });
  return true;
}

/** 拖放或貼上的檔案：加進素材庫並放上時間軸。沒有指定位置時，影片圖片接在主軌最後、音訊放在播放頭 */
export async function importAndPlace(files: { file: File; folder?: string | null }[], at?: { time: number; overlay: boolean }) {
  const items: MediaItem[] = [];
  await importBatch(files, (f) => importMediaFile(f), (_entry, media) => items.push(media));
  if (!items.length) return;
  if (at) placeAt(items, at.time, at.overlay ? 'overlay' : 'drop');
  else items.forEach((m) => addToTimeline(m));
  notify(`已加入 ${items.length} 個素材到時間軸`, 'success');
}

/**
 * 加入一個素材檔：讀出長度與縮圖、存到這台裝置（本機優先），加進素材庫。
 * 素材面板與首次使用引導共用；不放上時間軸，由呼叫端決定。
 */
export function importMediaFile(original: File): Promise<MediaItem> {
  return withBusy(original.name, (progress) => addFileToLibrary(original, progress));
}

async function addFileToLibrary(original: File, progress: (p: number) => void = () => {}): Promise<MediaItem> {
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
  if (!kind) throw new Error(unreadableHint(file.name, file.type));
  const preview = URL.createObjectURL(file);
  try {
    const meta = await probe(preview, kind).catch(() => {
      throw new Error(unreadableHint(file.name, file.type));
    });
    progress(0.3);
    const peaks = kind === 'audio' && file.size < 60 * 1024 * 1024 ? await audioPeaks(file) : undefined;
    const thumb = kind === 'video' ? await videoPoster(preview) : kind === 'image' ? await imageThumb(preview) : undefined;
    progress(0.55);
    const id = uid();
    const { url, local } = await saveLocalFile(id, file, file.name);
    progress(0.85);
    // 素材體檢：讀音軌與幀率（失敗或太久就略過，不影響加入）
    const health = kind === 'video' ? await probeHealth(file) : undefined;
    const m: MediaItem = { id, name: file.name.replace(/\.[^.]+$/, ''), kind, url, origin: 'upload', thumb, local, added: Date.now(), taken: original.lastModified || undefined, ...(peaks ? { peaks } : {}), ...(health && Object.keys(health).length ? { health } : {}), ...meta };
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
  const images = useMemo(() => media.filter((m) => m.kind === 'image'), [media]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const upgrade = useUpgrade();
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';
  // 選了影片先問要不要自動剪輯（專業版功能；免費版選自動剪輯會看到升級說明，檔案照常加入）
  const [asking, setAsking] = useState<File[] | null>(null);

  /** 拖進來或選整個資料夾時，記下每個檔案要放進哪個素材資料夾 */
  const folderOf = useRef(new Map<File, string | null>());
  const [review, setReview] = useState<File[] | null>(null);
  const [folderMode, setFolderModeState] = useState<FolderMode>(getFolderMode);
  const upload = (files: FileList | File[], folders?: Map<File, string | null>) => {
    // 先轉成陣列：呼叫端接著會清空 input，FileList 會跟著變空
    const list = Array.from(files);
    folders?.forEach((v, k) => folderOf.current.set(k, v));
    // 一次選很多個先列出來確認；只有一個就直接加
    if (list.length >= 2) setReview(list);
    else proceed(list);
  };
  const proceed = (list: File[]) => {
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
    const entries = files.map((file) => ({ file, folder: folderOf.current.get(file) }));
    await importBatch(
      entries,
      (f) => importMediaFile(f),
      (entry, m, reused) => {
        folderOf.current.delete(entry.file);
        const first = useEditor.getState().data.clips.length === 0 && m.kind !== 'audio';
        if (reused) {
          if (first) addToTimeline(m);
          if (files.length === 1) toast(`沿用素材庫裡的「${m.name}」`, 'info');
          return;
        }
        // 影片交給自動剪輯，分析完讓使用者選版本後才放上時間軸
        if (m.kind === 'video' && autoEdit) useAutoEdit.getState().enqueue(m);
        else if (first) addToTimeline(m);
      },
    );
  };

  const missing = media.filter(isMissing);
  const relinkInput = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<(l: FileList) => Promise<void>>(async () => {});
  const [relinking, setRelinking] = useState(false);
  /** 只有大小或檔名其中一項對得上的，等使用者確認 */
  const [guesses, setGuesses] = useState<{ pairs: (RelinkGuess & { picked: boolean })[]; files: File[] } | null>(null);
  const apply = async (pairs: { id: string; file: File }[]) => {
    const found = await relinkFiles(pairs);
    patchMedia(new Map(found.map((f) => [f.id, { url: f.url, local: f.local }])));
    return found.length;
  };
  const report = (found: number) => {
    const left = useEditor.getState().data.media.filter(isMissing).length;
    toast(found ? `已找回 ${found} 個素材${left ? `，還有 ${left} 個沒配對到` : ''}` : '選的檔案和找不到的素材對不上，請確認是原本的檔案', found && !left ? 'success' : 'info');
  };
  // 素材庫的「缺檔」提示按下「重新提供」時，沿用這裡的配對流程
  useEffect(() => {
    const open = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = 'video/*,image/*,audio/*';
      input.onchange = () => input.files && void relinkRef.current(input.files);
      input.click();
    };
    window.addEventListener('pianke:relink', open);
    return () => window.removeEventListener('pianke:relink', open);
  }, []);
  const relink = async (list: FileList) => {
    setRelinking(true);
    try {
      const files = Array.from(list);
      const plan = planRelink(useEditor.getState().data.media.filter(isMissing) as (MediaItem & { local: NonNullable<MediaItem['local']> })[], files);
      const found = await apply(plan.sure.map((p) => ({ id: p.id, file: files[p.file] })));
      if (plan.unsure.length) setGuesses({ pairs: plan.unsure.map((p) => ({ ...p, picked: p.why === 'renamed' })), files });
      if (found || !plan.unsure.length) report(found);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setRelinking(false);
    }
  };
  relinkRef.current = relink;
  const confirmGuesses = async () => {
    const g = guesses!;
    setGuesses(null);
    try {
      report(await apply(g.pairs.filter((p) => p.picked).map((p) => ({ id: p.id, file: g.files[p.file] }))));
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const [freeing, setFreeing] = useState(false);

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
  const refreshUsage = () => void storageUsage().then(setUsage);
  useEffect(refreshUsage, [media.length]);

  const folderInput = useRef<HTMLInputElement>(null);
  const grabFrame = async () => {
    const blob = await captureFrame();
    if (!blob) return toast('先在時間軸加入影片，才有畫面可以擷取', 'info');
    try {
      const id = uid();
      const t = useEditor.getState().time;
      const name = `畫面 ${formatTime(t)}`;
      const saved = await saveLocalFile(id, blob, `${name}.png`);
      const preview = URL.createObjectURL(blob);
      const thumb = await imageThumb(preview);
      const meta = await probe(preview, 'image');
      URL.revokeObjectURL(preview);
      const item: MediaItem = { id, name, kind: 'image', url: saved.url, origin: 'upload', thumb, local: saved.local, folder: '擷取畫面', added: Date.now(), ...meta };
      useEditor.getState().commit((d) => ({ ...d, media: [...d.media, item] }));
      toast(`已把 ${name} 存進素材庫的「擷取畫面」資料夾，可以當封面、定格或疊加圖`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const [recording, setRecording] = useState(false);
  const [block, setBlock] = useState(false);
  const [builtin, setBuiltin] = useState(false);

  const videos = asking?.filter((f) => kindOf(f) === 'video').length ?? 0;

  return (
    <PanelShell>
      {review && <ImportReview files={review} onCancel={() => setReview(null)} onConfirm={(picked) => { setReview(null); proceed(picked); }} />}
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
      <Modal open={!!guesses} onClose={() => setGuesses(null)}>
        <h2 className="text-lg font-bold">這幾個不完全一樣，要接上嗎？</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">接錯檔案的話，剪輯位置會對到別的畫面。確定是同一個檔案再勾。</p>
        <ul className="mt-3 max-h-60 space-y-2 overflow-auto" data-testid="relink-guesses">
          {guesses?.pairs.map((p, i) => (
            <li key={p.id}>
              <label className="flex items-start gap-2 rounded-xl border border-line p-2 text-xs">
                <input type="checkbox" className="mt-0.5 accent-brand" checked={p.picked} onChange={() => setGuesses((g) => g && { ...g, pairs: g.pairs.map((x, j) => (j === i ? { ...x, picked: !x.picked } : x)) })} />
                <span className="min-w-0">
                  <span className="block truncate font-bold">{media.find((m) => m.id === p.id)?.local?.fileName}</span>
                  <span className="block truncate text-ink-soft">接到「{guesses.files[p.file].name}」</span>
                  <span className="text-ink-mute">{p.why === 'renamed' ? '大小一樣、檔名不同' : '檔名一樣、大小不同（可能是重新輸出過的版本）'}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setGuesses(null)}>先不要</Button>
          <Button data-testid="confirm-relink" disabled={!guesses?.pairs.some((p) => p.picked)} onClick={() => void confirmGuesses()}>接上勾選的</Button>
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
          void readDropped(e.dataTransfer).then((got) => got.length && upload(got.map((g) => g.file), new Map(got.map((g) => [g.file, g.folder]))));
        }}
        className={`mt-3 flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${over ? 'border-brand bg-brand-soft/60' : 'border-line hover:border-brand/50 hover:bg-brand-soft/30'}`}
      >
        <UploadCloud className="size-7 text-brand" />
        <span className="mt-2 text-sm font-bold">加入影片、圖片、音樂</span>
        <span className="mt-0.5 text-xs text-ink-mute">點一下或把檔案拖進來</span>
      </button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => folderInput.current?.click()} data-testid="open-folder-import">
        <FolderUp className="size-4" /> 加入整個資料夾
      </Button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => void grabFrame()} data-testid="grab-frame">
        <Camera className="size-4" /> 擷取目前畫面存成圖片
      </Button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setRecording(true)} data-testid="open-record">
        <Video className="size-4" /> 錄螢幕或鏡頭
      </Button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setBlock(true)} data-testid="open-block">
        <Square className="size-4" /> 加色塊或黑場
      </Button>
      <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setBuiltin(true)} data-testid="open-builtin">
        <Palette className="size-4" /> 內建背景與特效素材
      </Button>
      <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-ink-soft">
        自動分資料夾
        <select value={folderMode} onChange={(e) => { setFolderModeState(e.target.value as FolderMode); setFolderMode(e.target.value as FolderMode); }} data-testid="folder-mode" className="h-7 rounded-lg border border-line bg-surface px-1.5 text-[11px]">
          {FOLDER_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-mute">
        <HardDrive className="mt-0.5 size-3.5 shrink-0" />
        素材只存在這台裝置的瀏覽器裡，不會上傳。換電腦或清除瀏覽器資料後需要重新提供素材，請保留原始檔案，或在「我的專案」匯出專案檔備份。
      </p>
      {usage && (
        <p className="mt-1 pl-5 text-[11px] text-ink-mute tabular-nums">
          這台裝置已使用 {formatBytes(usage.used)}，瀏覽器可用上限約 {formatBytes(usage.quota)}
        </p>
      )}
      <button type="button" className="mt-1 pl-5 text-[11px] font-bold text-brand hover:underline" data-testid="open-free-space" onClick={() => setFreeing(true)}>
        釋放空間：刪掉沒有專案在用的素材檔
      </button>
      {freeing && <FreeSpaceDialog onClose={() => setFreeing(false)} onDone={refreshUsage} />}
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
      <input
        ref={folderInput}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory 不在標準型別裡，但 Chrome、Safari、Edge、Firefox 都支援
        webkitdirectory=""
        className="hidden"
        data-testid="folder-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).filter((f) => kindOf(f));
          if (files.length) upload(files, new Map(files.map((f) => [f, folderOfPath((f as File & { webkitRelativePath?: string }).webkitRelativePath)])));
          else if (e.target.files?.length) toast('這個資料夾裡沒有影片、圖片或音訊', 'info');
          e.target.value = '';
        }}
      />
      <input ref={input} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ''))} />
      </>}

      {section === 'images' && <PicturesPanel />}

      {section === 'library' && <MediaLibrary />}
      {section === 'common' && <CommonLibrary />}
      </div>
      {recording && <RecordVideoDialog onClose={() => setRecording(false)} />}
      {builtin && <BuiltinDialog onClose={() => setBuiltin(false)} />}
      {block && <ColorBlockDialog onClose={() => setBlock(false)} />}
    </PanelShell>
  );
}

/** 高解析度影片的預覽代理檔狀態：背景轉檔中、或已經加速 */
export function ProxyTag({ media }: { media: MediaItem }) {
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
export function patchMedia(changes: Map<string, Pick<Partial<MediaItem>, 'url' | 'local' | 'proxy' | 'peaks'>>) {
  if (!changes.size) return;
  const patch = (d: ProjectData) =>
    d.media.some((m) => changes.has(m.id)) ? { ...d, media: d.media.map((m) => (changes.has(m.id) ? { ...m, ...changes.get(m.id) } : m)) } : d;
  useEditor.setState((st) => ({ data: patch(st.data), past: st.past.map(patch), future: st.future.map(patch) }));
}

export function imageThumb(src: string): Promise<string> {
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

