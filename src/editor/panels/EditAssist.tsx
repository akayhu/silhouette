import { useState } from 'react';
import { BookOpen, Check, Flame, Loader2, MoveHorizontal, ScanSearch, Smartphone } from 'lucide-react';
import { chapterWarnings, chapterText, stamp } from '../../lib/chapters';
import { detectChapters, type DetectedChapter } from '../../lib/chapterDetect';
import { findBoring, FIX_LABELS, type BoringRange, type MotionWindow } from '../../lib/boring';
import { convertAspect, ASPECT_RATIO } from '../../lib/aspectConvert';
import { isLaugh } from '../../lib/autoScore';
import { isEmphasis } from '../../lib/autoEffects';
import { captionsInRange, pickTimelineHook, prependHook, sliceMain } from '../../lib/hookPrepend';
import { motionScoreAt } from '../../lib/mixEdit';
import { PLATFORMS, platformWarnings } from '../../lib/platforms';
import { suggestReframeX } from '../../lib/reframe';
import { aspectSize, layoutMain, mainDuration, splitMainAt } from '../../lib/timeline';
import { formatTime, uid } from '../../lib/format';
import type { Aspect, ProjectData } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';

function Card({ icon: Icon, title, desc, children }: { icon: typeof Flame; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line p-3">
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 size-4 shrink-0 text-brand" />
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-extrabold">{title}</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">{desc}</p>
        </div>
      </div>
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

/** 剪輯輔助：自動章節、預告開頭、畫面太平的段落、橫直轉換、平台檢查（都是針對目前時間軸上的內容） */
export function EditAssist({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const duration = mainDuration(data.clips);
  const hasClips = data.clips.length > 0;

  // 自動章節
  const [chapters, setChapters] = useState<DetectedChapter[] | null>(null);
  const findChapters = () => {
    const list = detectChapters(data.captions.filter((c) => !c.role));
    setChapters(list);
    if (!list.length) toast('字幕太少或話題沒什麼變化，找不到章節（至少需要 12 句字幕）', 'info');
  };
  const addChapters = () => {
    if (!chapters) return;
    const existing = useEditor.getState().data.markers;
    const fresh = chapters.filter((c) => !existing.some((m) => m.chapter && Math.abs(m.time - c.time) < 3));
    if (!fresh.length) return toast('這些章節已經有標記點了', 'info');
    useEditor.getState().commit((d) => ({ ...d, markers: [...d.markers, ...fresh.map((c) => ({ id: uid(), time: c.time, label: c.title, chapter: true }))].sort((a, b) => a.time - b.time) }));
    toast(`已加入 ${fresh.length} 個章節標記點，點標記可以改名、複製章節時間戳`, 'success');
  };

  // 預告開頭
  const hook = hasClips ? pickTimelineHook(data.captions, duration, isEmphasis, isLaugh) : null;
  const addHook = () => {
    if (!hook || !ensureUnlocked('main')) return;
    void snapshotNow('加預告開頭前');
    const placed = layoutMain(useEditor.getState().data.clips);
    useEditor.getState().commit((d) => {
      const clips = sliceMain(placed as never, hook.start, hook.end, uid);
      const len = clips.reduce((n, c) => n + (c.out - c.in) / (c.speed || 1), 0);
      return prependHook(d, clips, len, captionsInRange(d.captions, hook.start, hook.end, uid));
    });
    seek(0);
    toast('已把這一句複製到最前面當預告，後面的內容整個往後推；按復原可以還原', 'success');
  };

  // 畫面太平的段落
  const [scanning, setScanning] = useState<number | null>(null);
  const [boring, setBoring] = useState<BoringRange[] | null>(null);
  const scan = async () => {
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    const step = Math.max(3, duration / 40);
    const wins: MotionWindow[] = [];
    setScanning(0);
    try {
      for (let t = 0; t + 2 <= duration; t += step) {
        const c = placed.find((p) => t >= p.start && t < p.end);
        const media = c && d.media.find((m) => m.id === c.mediaId);
        if (c && media?.kind === 'video') {
          const motion = await motionScoreAt(media, c.in + (t - c.start) * c.speed, 2);
          wins.push({ start: t, end: Math.min(duration, t + step), motion, speaking: d.captions.some((x) => !x.role && x.start < t + step && x.end > t) });
        }
        setScanning(Math.min(1, t / duration));
      }
      const found = findBoring(wins, { minSec: Math.max(5, step * 1.5) });
      setBoring(found);
      if (!found.length) toast('沒有發現畫面特別平的段落', 'success');
    } catch {
      toast('分析失敗，請確認素材檔案都還在', 'error');
    } finally {
      setScanning(null);
    }
  };
  const fixBoring = (b: BoringRange) => {
    if (b.fix === 'broll') {
      seek(b.start);
      return toast('已跳到這裡，把空鏡素材拖到疊加軌，或按素材的疊加按鈕蓋上去', 'info');
    }
    if (!ensureUnlocked('main')) return;
    useEditor.getState().commit((d) => {
      let x: ProjectData = splitMainAt(d, b.start);
      x = splitMainAt(x, b.end);
      const placed = layoutMain(x.clips);
      const inside = new Set(placed.filter((p) => p.start >= b.start - 0.05 && p.end <= b.end + 0.05).map((p) => p.id));
      return { ...x, clips: x.clips.map((c) => (inside.has(c.id) ? (b.fix === 'zoom' ? { ...c, motion: 'zoomIn' as const } : { ...c, speed: Math.min(4, (c.speed || 1) * 1.5) }) : c)) };
    });
    toast(b.fix === 'zoom' ? '已幫這一段加上慢慢放大' : '已把這一段加快 1.5 倍', 'success');
    setBoring((list) => list?.filter((x) => x !== b) ?? null);
  };

  // 橫直轉換
  const [converting, setConverting] = useState(false);
  const convert = async (target: Aspect) => {
    if (!ensureUnlocked('main')) return;
    setConverting(true);
    try {
      const d = useEditor.getState().data;
      const { width: W, height: H } = aspectSize(target, 1080);
      const sizes: Record<string, { w: number; h: number }> = {};
      const xs: Record<string, number> = {};
      for (const m of d.media) if (m.width && m.height) sizes[m.id] = { w: m.width, h: m.height };
      for (const c of d.clips) {
        const m = d.media.find((x) => x.id === c.mediaId);
        const s = sizes[c.mediaId];
        if (!m || !s || s.w / s.h <= ASPECT_RATIO[target] * 1.04) continue;
        const r = await suggestReframeX(m, c.in, c.out, { fit: 'cover', scale: 1, W, H }).catch(() => null);
        if (r) xs[c.id] = r.x;
      }
      void snapshotNow('換畫面比例前');
      const out = convertAspect(useEditor.getState().data, target, xs, sizes);
      useEditor.getState().commit(() => out.data);
      toast(`已轉成 ${target}：${out.info.cropped} 段重新構圖${out.info.letterboxed ? `、${out.info.letterboxed} 段完整放進去補背景` : ''}。字幕、貼紙的位置請再檢查`, 'success');
    } finally {
      setConverting(false);
    }
  };

  const [platformId, setPlatformId] = useState<string | null>(null);
  const platform = PLATFORMS.find((p) => p.id === platformId);
  const warns = platform ? platformWarnings(platform, duration, data.aspect) : [];

  return (
    <div className="space-y-3" data-testid="edit-assist">
      <h2 className="text-sm font-extrabold">剪輯輔助</h2>
      {!hasClips && <p className="rounded-xl bg-sunken p-3 text-xs text-ink-soft">主軌上還沒有影片，先加入影片再來。</p>}

      <Card icon={BookOpen} title="自動章節" desc="依字幕內容找出換話題的地方，自動取名，加成章節標記點，匯出時可以複製成 YouTube 章節。">
        <Button size="sm" variant="secondary" disabled={!hasClips} onClick={findChapters} data-testid="find-chapters">
          <ScanSearch className="size-3.5" /> 找章節
        </Button>
        {chapters && chapters.length > 0 && (
          <>
            <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-sunken p-2 text-[11px] leading-relaxed" data-testid="chapter-result">{chapterText(chapters)}</pre>
            {chapterWarnings(chapters).map((w) => (
              <p key={w} className="mt-1 text-[11px] text-ink-mute">⚠ {w}</p>
            ))}
            <Button size="sm" className="mt-2" onClick={addChapters} data-testid="add-chapters">
              <Check className="size-3.5" /> 加成標記點
            </Button>
          </>
        )}
      </Card>

      <Card icon={Flame} title="預告開頭" desc="挑全片最抓人的一句（強調詞、笑聲、驚嘆號），複製 2.5～5 秒放到最前面當預告，其餘整個往後推。">
        {hook ? (
          <>
            <p className="rounded-lg bg-sunken p-2 text-[11px]" data-testid="hook-found">「{hook.text}」　{stamp(hook.start)}–{stamp(hook.end)}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => seek(hook.start)}>跳到這裡</Button>
              <Button size="sm" onClick={addHook} data-testid="add-hook">放到最前面</Button>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-ink-mute">{hasClips ? '沒有找到夠抓人的句子（需要有字幕，而且有強調詞或笑聲）。' : '先加入影片。'}</p>
        )}
      </Card>

      <Card icon={ScanSearch} title="畫面太平的段落" desc="找出畫面長時間幾乎沒變的地方，建議加慢慢放大、插空鏡或加速。只看畫面變化，不是看得懂內容。">
        <Button size="sm" variant="secondary" disabled={!hasClips || scanning !== null} onClick={() => void scan()} data-testid="scan-boring">
          {scanning !== null ? <><Loader2 className="size-3.5 animate-spin" /> 分析中 {Math.round(scanning * 100)}%</> : '開始找'}
        </Button>
        {boring && boring.length > 0 && (
          <ul className="mt-2 space-y-1.5" data-testid="boring-list">
            {boring.map((b) => (
              <li key={b.start} className="flex items-center gap-2 rounded-lg bg-sunken/60 p-2 text-[11px]">
                <button type="button" className="font-bold tabular-nums hover:text-brand" onClick={() => seek(b.start)}>{formatTime(b.start)}–{formatTime(b.end)}</button>
                <span className="text-ink-mute">畫面只有平常的 {Math.round(b.ratio * 100)}%</span>
                <button type="button" data-testid="fix-boring" onClick={() => fixBoring(b)} className="ml-auto rounded-md bg-brand px-2 py-1 font-bold text-white hover:bg-brand-hover">{FIX_LABELS[b.fix]}</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card icon={Smartphone} title="換畫面比例" desc="橫轉直、直轉橫：主軌影片依畫面重點重新構圖，放不滿的完整放進去再補背景。">
        <div className="flex flex-wrap gap-2">
          {(['9:16', '16:9', '1:1'] as Aspect[]).map((a) => (
            <Button key={a} size="sm" variant={data.aspect === a ? 'primary' : 'secondary'} disabled={!hasClips || converting || data.aspect === a} onClick={() => void convert(a)} data-testid={`convert-${a}`}>
              <MoveHorizontal className="size-3.5" /> {a}
            </Button>
          ))}
          {converting && <Loader2 className="size-4 animate-spin text-ink-mute" />}
        </div>
      </Card>

      <Card icon={Smartphone} title="平台檢查" desc="選一個平台，看目前的長度和比例適不適合。長度是常見建議，實際以平台公告為準。">
        <div className="flex flex-wrap gap-1.5">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" aria-pressed={platformId === p.id} onClick={() => setPlatformId(platformId === p.id ? null : p.id)} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${platformId === p.id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
              {p.label}
            </button>
          ))}
        </div>
        {platform && (warns.length ? warns.map((w) => <p key={w} className="mt-1.5 text-[11px] text-coral">⚠ {w}</p>) : <p className="mt-1.5 text-[11px] text-mint">✓ 長度與比例都符合 {platform.label}</p>)}
      </Card>
    </div>
  );
}
