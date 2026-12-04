import { useEffect, useMemo, useRef, useState } from 'react';
import { useProxyJobs } from '../../lib/proxy';
import { findDuplicate } from '../../lib/mediaOrganize';
import { builtinOf } from '../../lib/builtinMedia';
import { isMissing, isOnServer, moveToDevice, relinkFiles, saveLocalFile, storageUsage } from '../../lib/localMedia';
import { AlertTriangle, Camera, FolderUp, HardDrive, ImageIcon, Layers, Loader2, Palette, Sparkles, Square, UploadCloud, Video } from 'lucide-react';
import { formatTime, uid } from '../../lib/format';
import { kindOf, probe, videoPoster } from '../../lib/media';
import type { MediaItem, ProjectData } from '../../lib/types';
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
  // 內建的特效素材（顆粒、光斑、漏光…）整個蓋滿畫面，並套上適合的混合模式
  const fx = builtinOf(m.builtin);
  const full = fx?.group === '特效';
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
    ...(fx?.blend ? { blend: fx.blend } : {}),
    transform: full ? { x: 0, y: 0, scale: 1, rotation: 0, fit: 'cover' as const } : { ...DEFAULT_OVERLAY_TRANSFORM, x: 0.18 - offset, y: -0.22 + offset },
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
    const m: MediaItem = { id, name: file.name.replace(/\.[^.]+$/, ''), kind, url, origin: 'upload', thumb, local, added: Date.now(), taken: original.lastModified || undefined, ...meta };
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
  const [uploading, setUploading] = useState<{ name: string }[]>([]);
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
  const upload = (files: FileList | File[], folders?: Map<File, string | null>) => {
    // 先轉成陣列：呼叫端接著會清空 input，FileList 會跟著變空
    const list = Array.from(files);
    folders?.forEach((v, k) => folderOf.current.set(k, v));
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

  const [dupAsk, setDupAsk] = useState<{ name: string; resolve: (v: 'reuse' | 'add') => void } | null>(null);
  const askDuplicate = (name: string) => new Promise<'reuse' | 'add'>((resolve) => setDupAsk({ name, resolve }));
  const answerDup = (v: 'reuse' | 'add') => {
    dupAsk?.resolve(v);
    setDupAsk(null);
  };

  const addFiles = async (files: File[], autoEdit: boolean) => {
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) {
        toast(`不支援的檔案：${file.name}`, 'error');
        continue;
      }
      // 同一個檔案（檔名和大小一樣）已經在素材庫了：問要沿用還是再加一份
      const dup = findDuplicate(useEditor.getState().data.media, { name: file.name, size: file.size });
      if (dup && (await askDuplicate(file.name)) === 'reuse') {
        if (useEditor.getState().data.clips.length === 0 && kind !== 'audio') addToTimeline(dup);
        toast(`沿用素材庫裡的「${dup.name}」`, 'info');
        continue;
      }
      const item = { name: file.name };
      setUploading((u) => [...u, item]);
      try {
        const first = useEditor.getState().data.clips.length === 0 && kind !== 'audio';
        const m = await importMediaFile(file);
        const folder = folderOf.current.get(file);
        folderOf.current.delete(file);
        if (folder) useEditor.getState().commit((d) => ({ ...d, media: d.media.map((x) => (x.id === m.id ? { ...x, folder } : x)) }));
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
      <Modal open={!!dupAsk} onClose={() => answerDup('reuse')}>
        <h2 className="text-lg font-bold">這個檔案已經在素材庫了</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">「{dupAsk?.name}」的檔名和大小跟素材庫裡的一樣。沿用現有的就不會多佔一份空間。</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => answerDup('add')} data-testid="dup-add">還是再加一份</Button>
          <Button onClick={() => answerDup('reuse')} data-testid="dup-reuse">沿用現有的</Button>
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
export function patchMedia(changes: Map<string, Pick<Partial<MediaItem>, 'url' | 'local' | 'proxy'>>) {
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

