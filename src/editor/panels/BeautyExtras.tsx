import { useState } from 'react';
import { ScanFace, Sparkles } from 'lucide-react';
import { blemishSpots, BEAUTY_PARTS, findBlemishes, pickBeauty, sampleTimes, type Blemish, type BeautyPart } from '../../lib/beautyExtra';
import { MAX_SPOTS } from '../../lib/beautyTools';
import { faceBoxesAt, faceDetectionSupported, frameAt } from '../../lib/faceReframe';
import { uid } from '../../lib/format';
import type { ClipBeauty, MediaItem, ProjectData } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { useEditor } from '../store';

interface Props {
  clipId: string;
  media: MediaItem;
  beauty: ClipBeauty;
  from: number;
  to: number;
  /** 目前播放頭對應的素材秒數 */
  at: number;
  set: (patch: Partial<ClipBeauty>) => void;
}

/** 臉部範圍：用瀏覽器內建的臉部偵測，只處理臉（可含脖子）附近 */
export function FaceScope({ media, beauty, from, to, set }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const supported = faceDetectionSupported();
  const detect = async () => {
    setBusy(true);
    try {
      const faces: NonNullable<ClipBeauty['faces']> = [];
      for (const t of sampleTimes(from, to, 1, 60)) {
        const boxes = await faceBoxesAt(media, t);
        if (!boxes) break;
        const big = boxes.reduce<(typeof boxes)[number] | null>((a, b) => (!a || b.w * b.h > a.w * a.h ? b : a), null);
        if (big) faces.push({ t, ...big });
      }
      if (!faces.length) toast('這段畫面沒偵測到臉，改用顏色判斷', 'info');
      else {
        set({ faces, faceOnly: true });
        toast(`偵測到臉（${faces.length} 個取樣點）`, 'success');
      }
    } catch {
      toast('臉部偵測失敗', 'error');
    }
    setBusy(false);
  };
  return (
    <div className="mt-3" data-testid="face-scope">
      <label className="flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" data-testid="face-only" checked={!!beauty.faceOnly} disabled={!beauty.faces?.length} onChange={(e) => set({ faceOnly: e.target.checked })} />
        只處理臉部範圍
      </label>
      <label className="mt-2 flex items-center gap-2 text-xs font-bold">
        <input type="checkbox" data-testid="face-neck" checked={!!beauty.faceNeck} disabled={!beauty.faceOnly} onChange={(e) => set({ faceNeck: e.target.checked })} />
        一併處理脖子
      </label>
      <Button variant="secondary" size="sm" className="mt-2 w-full" data-testid="face-detect" disabled={!supported || busy} onClick={() => void detect()}>
        <ScanFace className="size-3.5" /> {busy ? '偵測中…' : beauty.faces?.length ? '重新偵測臉部' : '偵測臉部'}
      </Button>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">
        {supported ? '用瀏覽器內建的臉部偵測，全部在這台電腦上算；只偵測最大的一張臉。' : '這個瀏覽器沒有開啟臉部偵測（Chrome 可在 chrome://flags 開啟「Experimental Web Platform features」），目前用顏色判斷。'}
      </p>
    </div>
  );
}

/** 自動找痘痘：在目前這格找比周圍更紅的小斑點，勾選後加入 */
export function AutoBlemish({ clipId, media, beauty, at, set }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<(Blemish & { on: boolean })[] | null>(null);
  const spots = beauty.spots ?? [];
  const find = async () => {
    setBusy(true);
    try {
      const v = await frameAt(media, at);
      const w = 360;
      const h = Math.max(1, Math.round((w * (v.videoHeight || media.height || 9)) / (v.videoWidth || media.width || 16)));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(v, 0, 0, w, h);
      v.removeAttribute('src');
      const list = findBlemishes(g.getImageData(0, 0, w, h).data, w, h);
      setFound(list.map((b) => ({ ...b, on: true })));
      if (!list.length) toast('這一格沒找到明顯的痘痘', 'info');
    } catch {
      toast('讀不到這一格畫面', 'error');
    }
    setBusy(false);
  };
  const add = () => {
    const picked = (found ?? []).filter((b) => b.on);
    const next = blemishSpots(picked, spots, at, uid, MAX_SPOTS);
    set({ spots: next });
    setFound(null);
    toast(`加入 ${next.length - spots.length} 個痘痘`, 'success');
  };
  return (
    <div className="mt-2" data-testid="auto-blemish" data-clip={clipId}>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" className="flex-1" data-testid="blemish-find" disabled={busy || spots.length >= MAX_SPOTS} onClick={() => void find()}>
          <Sparkles className="size-3.5" /> {busy ? '搜尋中…' : '自動找痘痘'}
        </Button>
        <Button variant="secondary" size="sm" data-testid="blemish-clear" disabled={!spots.length} onClick={() => set({ spots: undefined })}>
          全部清掉
        </Button>
      </div>
      {found && found.length > 0 && (
        <div className="mt-2 rounded-xl border border-line p-2">
          <div className="max-h-28 space-y-1 overflow-y-auto">
            {found.map((b, i) => (
              <label key={i} className="flex items-center gap-2 text-[11px] font-bold">
                <input type="checkbox" data-testid={`blemish-${i}`} checked={b.on} onChange={(e) => setFound(found.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                第 {i + 1} 處（{Math.round(b.u * 100)}%, {Math.round(b.v * 100)}%）
              </label>
            ))}
          </div>
          <Button size="sm" className="mt-2 w-full" data-testid="blemish-add" disabled={!found.some((b) => b.on)} onClick={add}>
            加入勾選的 {found.filter((b) => b.on).length} 處
          </Button>
        </div>
      )}
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">在目前這一格找比周圍皮膚更紅的小圓點，找到後可以取消勾選不要的；臉會動就逐個按「跟著臉移動」。</p>
    </div>
  );
}

let copied: ClipBeauty | null = null;

/** 複製這個片段的美肌，選要貼的項目，貼到其他選取的片段 */
export function BeautyTransfer({ clipId, beauty }: { clipId: string; beauty: ClipBeauty }) {
  const toast = useToast();
  const selected = useEditor((s) => s.selected);
  const [parts, setParts] = useState<Set<BeautyPart>>(new Set(['smooth', 'tone']));
  const [has, setHas] = useState(!!copied);
  const targets = selected.filter((s) => (s.type === 'clip' || s.type === 'overlay') && s.id !== clipId);
  const toggle = (p: BeautyPart) => setParts((cur) => (cur.has(p) ? new Set([...cur].filter((x) => x !== p)) : new Set([...cur, p])));
  const paste = () => {
    if (!copied) return;
    const src = copied;
    const ids = new Set(targets.map((t) => t.id));
    useEditor.getState().commit((d: ProjectData) => ({
      ...d,
      clips: d.clips.map((c) => (ids.has(c.id) ? { ...c, beauty: pickBeauty(src, c.beauty, parts) } : c)),
      overlays: d.overlays.map((o) => (ids.has(o.id) ? { ...o, beauty: pickBeauty(src, o.beauty, parts) } : o)),
    }));
    toast(`已貼到 ${ids.size} 個片段`, 'success');
  };
  return (
    <div className="mt-5 border-t border-line pt-4" data-testid="beauty-transfer">
      <div className="text-xs font-extrabold text-ink-soft">複製與選擇性貼上</div>
      <div className="mt-2 space-y-1">
        {BEAUTY_PARTS.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-xs font-bold">
            <input type="checkbox" data-testid={`bpart-${p.id}`} checked={parts.has(p.id)} onChange={() => toggle(p.id)} />
            {p.label}
          </label>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" data-testid="beauty-copy" onClick={() => ((copied = structuredClone(beauty)), setHas(true), toast('已複製這個片段的美肌', 'success'))}>
          複製這個片段
        </Button>
        <Button size="sm" data-testid="beauty-paste" disabled={!has || !targets.length || !parts.size} onClick={paste}>
          貼到選取的 {targets.length} 個
        </Button>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">先在時間軸按住 Shift 選好要貼的片段。取樣的膚色和臉部偵測是各片段自己的畫面資料，不會被覆蓋。</p>
    </div>
  );
}
