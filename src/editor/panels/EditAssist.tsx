import { useRef, useState } from 'react';
import { BookOpen, Check, Eraser, Flame, History, Loader2, MoveHorizontal, Plus, ScanSearch, Scissors, Smartphone, Trash2, Undo2 } from 'lucide-react';
import { chapterWarnings, chapterText, stamp } from '../../lib/chapters';
import { detectChapters, type DetectedChapter } from '../../lib/chapterDetect';
import { findBoring, FIX_LABELS, type BoringRange, type MotionWindow } from '../../lib/boring';
import { reframeTo } from '../../lib/reframeAll';
import { isLaugh } from '../../lib/autoScore';
import { isEmphasis } from '../../lib/autoEffects';
import { captionsInRange, prependHook, sliceMain } from '../../lib/hookPrepend';
import { motionScoreAt } from '../../lib/mixEdit';
import { PLATFORMS, platformWarnings } from '../../lib/platforms';
import { layoutMain, mainDuration, rippleRemove, splitMainAt } from '../../lib/timeline';
import { addChapterAt, applyFillerText, doneKinds, fallbackChapters, fillerCuts, findFillers, hookCandidates, KIND_LABELS, pushLog, removeChapter, retitleChapter, shrinkPlan, type AssistEntry, type AssistKind, type FillerHit } from '../../lib/assistTools';
import { formatTime, uid } from '../../lib/format';
import type { Aspect, ProjectData } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { snapshotNow } from '../snapshot';
import { useEditor } from '../store';
import { AssistCard as Card } from './AssistCard';
import { AssistMore } from './AssistMore';
import { faceDetectionSupported } from '../../lib/faceReframe';

/** 剪輯輔助：自動章節、預告開頭、畫面太平的段落、橫直轉換、平台檢查（都是針對目前時間軸上的內容） */
export function EditAssist({ seek }: { seek: (t: number) => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const duration = mainDuration(data.clips);
  const hasClips = data.clips.length > 0;

  // 處理紀錄：每個動作做完記一筆；「復原」只在它是最新一筆、且之後沒有再改過專案時可按
  const [log, setLog] = useState<(AssistEntry & { after: ProjectData })[]>([]);
  const record = (kind: AssistKind, label: string) => setLog((l) => pushLog(l, { id: uid(), kind, label, at: Date.now(), after: useEditor.getState().data }));
  const undoLast = () => {
    useEditor.getState().undo();
    setLog((l) => l.slice(1));
  };
  const done = doneKinds(log);
  const markerChapters = data.markers.filter((m) => m.chapter).length;

  // 自動章節（找不到時有備案：依片段、每 N 秒；也能在播放頭手動加，每一章可改名、刪除）
  const [chapters, setChapters] = useState<DetectedChapter[] | null>(null);
  const findChapters = () => {
    const list = detectChapters(data.captions.filter((c) => !c.role));
    setChapters(list);
    if (!list.length) toast('字幕太少或話題沒什麼變化，可以改用下面的「依片段分章」或「每 N 秒一章」', 'info');
  };
  const placedNow = layoutMain(data.clips);
  const fallback = (mode: 'clips' | number) => {
    const list = fallbackChapters(duration, placedNow, data.captions, mode);
    if (list.length < 2) return toast('這樣只分得出一章，換個方式試試', 'info');
    setChapters(list);
  };
  const addAtPlayhead = () => {
    const t = useEditor.getState().time;
    const next = addChapterAt(chapters ?? [{ time: 0, title: '開場' }], t);
    if (next.length === (chapters ?? [0]).length && chapters) return toast('離別的章節太近了（至少隔 3 秒）', 'info');
    setChapters(next);
  };
  const addChapters = () => {
    if (!chapters) return;
    const existing = useEditor.getState().data.markers;
    const fresh = chapters.filter((c) => !existing.some((m) => m.chapter && Math.abs(m.time - c.time) < 3));
    if (!fresh.length) return toast('這些章節已經有標記點了', 'info');
    useEditor.getState().commit((d) => ({ ...d, markers: [...d.markers, ...fresh.map((c) => ({ id: uid(), time: c.time, label: c.title, chapter: true }))].sort((a, b) => a.time - b.time) }));
    record('chapters', `加入 ${fresh.length} 個章節標記點`);
    toast(`已加入 ${fresh.length} 個章節標記點，點標記可以改名、複製章節時間戳`, 'success');
  };

  // 預告開頭
  const [hookLen, setHookLen] = useState<number | undefined>(undefined);
  const [hookPick, setHookPick] = useState(0);
  const hooks = hasClips ? hookCandidates(data.captions, duration, isEmphasis, isLaugh, 3, hookLen) : [];
  const hook = hooks[Math.min(hookPick, hooks.length - 1)] ?? null;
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
    record('hook', `預告開頭：「${hook.text.slice(0, 10)}」`);
    toast('已把這一句複製到最前面當預告，後面的內容整個往後推；按復原可以還原', 'success');
  };

  // 畫面太平的段落
  const [scanning, setScanning] = useState<number | null>(null);
  const [boring, setBoring] = useState<BoringRange[] | null>(null);
  const cancelScan = useRef(false);
  const scan = async () => {
    cancelScan.current = false;
    const d = useEditor.getState().data;
    const placed = layoutMain(d.clips);
    const step = Math.max(3, duration / 40);
    const wins: MotionWindow[] = [];
    setScanning(0);
    try {
      for (let t = 0; t + 2 <= duration; t += step) {
        if (cancelScan.current) break;
        const c = placed.find((p) => t >= p.start && t < p.end);
        const media = c && d.media.find((m) => m.id === c.mediaId);
        if (c && media?.kind === 'video') {
          const motion = await motionScoreAt(media, c.in + (t - c.start) * c.speed, 2);
          wins.push({ start: t, end: Math.min(duration, t + step), motion, speaking: d.captions.some((x) => !x.role && x.start < t + step && x.end > t) });
        }
        setScanning(Math.min(1, t / duration));
      }
      if (cancelScan.current) return toast('已取消分析', 'info');
      // 照片沒有動態可比，一張照片放超過 3 秒又沒設運鏡，直接建議加慢慢放大
      const photos: BoringRange[] = placed
        .filter((p) => d.media.find((m) => m.id === p.mediaId)?.kind === 'image' && !p.motion && p.end - p.start >= 3)
        .map((p) => ({ start: p.start, end: p.end, fix: 'zoom' as const, ratio: 0 }));
      const found = [...findBoring(wins, { minSec: Math.max(5, step * 1.5) }), ...photos].sort((a, b) => a.start - b.start);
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
    record('boring', b.fix === 'zoom' ? `${formatTime(b.start)} 加慢慢放大` : `${formatTime(b.start)} 加快 1.5 倍`);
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
      const convertNow = await reframeTo(d, target);
      void snapshotNow('換畫面比例前');
      const out = convertNow(useEditor.getState().data);
      useEditor.getState().commit(() => out.data);
      record('aspect', `換成 ${target}`);
      toast(`已轉成 ${target}：${out.info.cropped} 段重新構圖${out.info.letterboxed ? `、${out.info.letterboxed} 段完整放進去補背景` : ''}。字幕、貼紙的位置請再檢查`, 'success');
    } finally {
      setConverting(false);
    }
  };

  const [platformId, setPlatformId] = useState<string | null>(null);
  const platform = PLATFORMS.find((p) => p.id === platformId);
  const warns = platform ? platformWarnings(platform, duration, data.aspect) : [];
  const shrinkTo = platform?.soft ?? null;
  const shrink = platform && shrinkTo && duration > shrinkTo ? shrinkPlan(data.captions, duration, platform.target ?? shrinkTo, isEmphasis, isLaugh) : null;
  const applyShrink = () => {
    if (!shrink?.ranges.length || !ensureUnlocked('main')) return;
    void snapshotNow('縮短長度前');
    useEditor.getState().commit((d) => rippleRemove(d, shrink.ranges));
    record('shrink', `縮短 ${Math.round(shrink.removed)} 秒`);
    toast(`已剪掉 ${Math.round(shrink.removed)} 秒（空檔 ${shrink.gaps} 處、字幕 ${shrink.lines} 句）`, 'success');
  };

  // 口頭禪
  const [fillers, setFillers] = useState<FillerHit[] | null>(null);
  const scanFillers = () => {
    const list = findFillers(data.captions);
    setFillers(list);
    if (!list.length) toast('沒有發現口頭禪', 'success');
  };
  const applyFillers = () => {
    if (!fillers?.length || !ensureUnlocked('caption')) return;
    const cuts = fillerCuts(fillers);
    if (cuts.length && !ensureUnlocked('main')) return;
    void snapshotNow('移除口頭禪前');
    useEditor.getState().commit((d) => {
      const texted = { ...d, captions: applyFillerText(d.captions, fillers) };
      return cuts.length ? rippleRemove(texted, cuts) : texted;
    });
    record('fillers', `移除 ${fillers.length} 處口頭禪`);
    toast(`已處理 ${fillers.length} 處口頭禪（剪掉 ${cuts.length} 段、改字 ${fillers.length - cuts.length} 句）`, 'success');
    setFillers(null);
  };

  return (
    <div className="space-y-3" data-testid="edit-assist">
      <h2 className="text-sm font-extrabold">剪輯輔助</h2>
      {!hasClips && <p className="rounded-xl bg-sunken p-3 text-xs text-ink-soft">主軌上還沒有影片，先加入影片再來。</p>}

      <section className="rounded-xl border border-line p-3" data-testid="assist-overview">
        <div className="flex items-center gap-2 text-xs font-extrabold"><History className="size-4 text-brand" /> 這次做了什麼</div>
        <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
          {(['chapters', 'hook', 'boring', 'fillers', 'shrink', 'aspect'] as AssistKind[]).map((k) => {
            const ok = done.has(k) || (k === 'chapters' && markerChapters > 0);
            return <li key={k} data-testid={`overview-${k}`} data-done={ok ? '1' : '0'} className={ok ? 'text-mint' : 'text-ink-mute'}>{ok ? '✓' : '○'} {KIND_LABELS[k]}</li>;
          })}
        </ul>
        {log.length > 0 && (
          <ul className="mt-2 space-y-1" data-testid="assist-log">
            {log.slice(0, 5).map((e, i) => (
              <li key={e.id} className="flex items-center gap-2 text-[11px] text-ink-soft">
                <span className="min-w-0 flex-1 truncate">{e.label}</span>
                {i === 0 && useEditor.getState().data === e.after && (
                  <button type="button" data-testid="undo-last" onClick={undoLast} className="inline-flex shrink-0 items-center gap-0.5 font-bold text-brand"><Undo2 className="size-3" />復原</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card icon={BookOpen} title="自動章節" desc="依字幕內容找出換話題的地方，自動取名，加成章節標記點，匯出時可以複製成 YouTube 章節。字幕太少時可以改用片段或固定秒數分章，每一章都能改名、刪除，也能在播放頭手動加。">
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" disabled={!hasClips} onClick={findChapters} data-testid="find-chapters">
            <ScanSearch className="size-3.5" /> 找章節
          </Button>
          <Button size="sm" variant="secondary" disabled={!hasClips} onClick={() => fallback('clips')} data-testid="chapters-by-clip">依片段分章</Button>
          <Button size="sm" variant="secondary" disabled={!hasClips} onClick={() => fallback(30)} data-testid="chapters-by-30">每 30 秒一章</Button>
          <Button size="sm" variant="secondary" disabled={!hasClips} onClick={addAtPlayhead} data-testid="chapter-at-playhead"><Plus className="size-3.5" /> 播放頭加一章</Button>
        </div>
        {chapters && chapters.length > 0 && (
          <>
            <ul className="mt-2 space-y-1" data-testid="chapter-result">
              {chapters.map((c, i) => (
                <li key={`${c.time}-${i}`} className="flex items-center gap-1.5 text-[11px]">
                  <button type="button" className="w-12 shrink-0 text-left font-bold tabular-nums hover:text-brand" onClick={() => seek(c.time)}>{stamp(c.time)}</button>
                  <input aria-label={`第 ${i + 1} 章標題`} data-testid={`chapter-title-${i}`} value={c.title} onChange={(e) => setChapters((l) => (l ? retitleChapter(l, i, e.target.value) : l))} className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1" />
                  <button type="button" aria-label={`刪除第 ${i + 1} 章`} data-testid={`chapter-del-${i}`} disabled={i === 0} onClick={() => setChapters((l) => (l ? removeChapter(l, i) : l))} className="shrink-0 rounded-md p-1 text-ink-mute hover:text-ink disabled:opacity-30"><Trash2 className="size-3.5" /></button>
                </li>
              ))}
            </ul>
            {chapterWarnings(chapters).map((w) => (
              <p key={w} className="mt-1 text-[11px] text-ink-mute">⚠ {w}</p>
            ))}
            <Button size="sm" className="mt-2" onClick={addChapters} data-testid="add-chapters">
              <Check className="size-3.5" /> 加成標記點
            </Button>
          </>
        )}
      </Card>

      <Card icon={Flame} title="預告開頭" desc="挑最抓人的前 3 句（強調詞、笑聲、驚嘆號），可以試看、選長度，選好再複製放到最前面當預告，其餘整個往後推。">
        {hook ? (
          <>
            <div className="flex items-center gap-1.5" role="group" aria-label="預告長度">
              {[undefined, 2.5, 3.5, 5].map((n) => (
                <button key={String(n)} type="button" aria-pressed={hookLen === n} data-testid={`hook-len-${n ?? 'auto'}`} onClick={() => setHookLen(n)} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${hookLen === n ? 'bg-brand text-white' : 'bg-sunken text-ink-soft'}`}>{n ? `${n} 秒` : '依句子'}</button>
              ))}
            </div>
            <ul className="mt-2 space-y-1">
              {hooks.map((h, i) => (
                <li key={h.start}>
                  <label className={`flex cursor-pointer items-center gap-2 rounded-lg p-2 text-[11px] ${i === Math.min(hookPick, hooks.length - 1) ? 'bg-brand-soft' : 'bg-sunken'}`}>
                    <input type="radio" name="hook" className="accent-brand" data-testid={`hook-pick-${i}`} checked={i === Math.min(hookPick, hooks.length - 1)} onChange={() => setHookPick(i)} />
                    <span className="min-w-0 flex-1 truncate" data-testid={i === 0 ? 'hook-found' : undefined}>「{h.text}」　{stamp(h.start)}–{stamp(h.end)}</span>
                    <button type="button" className="shrink-0 font-bold text-brand" onClick={(e) => { e.preventDefault(); seek(h.start); }}>試看</button>
                  </label>
                </li>
              ))}
            </ul>
            <Button size="sm" className="mt-2" onClick={addHook} data-testid="add-hook">放到最前面</Button>
          </>
        ) : (
          <p className="text-[11px] text-ink-mute">{hasClips ? '沒有找到夠抓人的句子（需要有字幕，而且有強調詞或笑聲）。' : '先加入影片。'}</p>
        )}
      </Card>

      <Card icon={ScanSearch} title="畫面太平的段落" desc="找出畫面長時間幾乎沒變的地方，建議加慢慢放大、插空鏡或加速。只看畫面變化，不是看得懂內容。">
        <Button size="sm" variant="secondary" disabled={!hasClips || scanning !== null} onClick={() => void scan()} data-testid="scan-boring">
          {scanning !== null ? <><Loader2 className="size-3.5 animate-spin" /> 分析中 {Math.round(scanning * 100)}%</> : '開始找'}
        </Button>
        {scanning !== null && <button type="button" data-testid="cancel-scan" className="ml-2 text-[11px] font-bold text-brand" onClick={() => (cancelScan.current = true)}>取消</button>}
        {boring && boring.length > 0 && (
          <ul className="mt-2 space-y-1.5" data-testid="boring-list">
            {boring.map((b) => (
              <li key={b.start} className="flex items-center gap-2 rounded-lg bg-sunken/60 p-2 text-[11px]">
                <button type="button" className="font-bold tabular-nums hover:text-brand" onClick={() => seek(b.start)}>{formatTime(b.start)}–{formatTime(b.end)}</button>
                <span className="text-ink-mute">{b.ratio === 0 ? '照片沒有運鏡' : `畫面只有平常的 ${Math.round(b.ratio * 100)}%`}</span>
                <button type="button" data-testid="fix-boring" onClick={() => fixBoring(b)} className="ml-auto rounded-md bg-brand px-2 py-1 font-bold text-white hover:bg-brand-hover">{FIX_LABELS[b.fix]}</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card icon={Smartphone} title="換畫面比例" desc={`橫轉直、直轉橫：主軌影片依畫面重點重新構圖，放不滿的完整放進去再補背景。${faceDetectionSupported() ? '這個瀏覽器支援臉部偵測，會優先對準人臉。' : '這個瀏覽器沒有臉部偵測，改用畫面動態估計重點。'}`}>
        <div className="flex flex-wrap gap-2">
          {(['9:16', '16:9', '1:1'] as Aspect[]).map((a) => (
            <Button key={a} size="sm" variant={data.aspect === a ? 'primary' : 'secondary'} disabled={!hasClips || converting || data.aspect === a} onClick={() => void convert(a)} data-testid={`convert-${a}`}>
              <MoveHorizontal className="size-3.5" /> {a}
            </Button>
          ))}
          {converting && <Loader2 className="size-4 animate-spin text-ink-mute" />}
        </div>
      </Card>

      <Card icon={Eraser} title="移除口頭禪" desc="找出只有「嗯、那個、就是、然後」的字幕，整句都是的剪掉那段時間（前後各留 0.05 秒），句首夾帶的把字刪掉。「這個很好」這種真的在說話的句子不會動。只看字幕文字，沒有聽聲音。">
        <Button size="sm" variant="secondary" disabled={!hasClips} onClick={scanFillers} data-testid="scan-fillers"><ScanSearch className="size-3.5" /> 找口頭禪</Button>
        {fillers && fillers.length > 0 && (
          <>
            <ul className="mt-2 space-y-1" data-testid="filler-list">
              {fillers.map((h) => (
                <li key={h.captionId} className="flex items-center gap-2 rounded-lg bg-sunken p-2 text-[11px]">
                  <button type="button" className="shrink-0 font-bold tabular-nums hover:text-brand" onClick={() => seek(h.start)}>{stamp(h.start)}</button>
                  <span className="min-w-0 flex-1 truncate">「{h.text}」{h.cleaned ? ` → 「${h.cleaned}」` : ' → 剪掉'}</span>
                </li>
              ))}
            </ul>
            <Button size="sm" className="mt-2" onClick={applyFillers} data-testid="apply-fillers"><Check className="size-3.5" /> 全部處理（{fillers.length}）</Button>
          </>
        )}
      </Card>

      <AssistMore seek={seek} />

      <Card icon={Smartphone} title="平台檢查" desc="選一個平台，看目前的長度和比例適不適合。長度是常見建議，實際以平台公告為準。">
        <div className="flex flex-wrap gap-1.5">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" aria-pressed={platformId === p.id} onClick={() => setPlatformId(platformId === p.id ? null : p.id)} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${platformId === p.id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
              {p.label}
            </button>
          ))}
        </div>
        {platform && (warns.length ? warns.map((w) => <p key={w} className="mt-1.5 text-[11px] text-coral">⚠ {w}</p>) : <p className="mt-1.5 text-[11px] text-mint">✓ 長度與比例都符合 {platform.label}</p>)}
        {platform && shrink && (
          <div className="mt-2 rounded-lg bg-sunken p-2 text-[11px]" data-testid="shrink-box">
            {shrink.ranges.length ? (
              <>
                <p>建議縮到 {platform.target ?? shrinkTo} 秒：可剪掉 {Math.round(shrink.removed)} 秒（字幕之間的空檔 {shrink.gaps} 處、最不抓人的字幕 {shrink.lines} 句），剪完約 {Math.round(shrink.resulting)} 秒{shrink.reached ? '' : '，還是比目標長，其餘請手動取捨'}。</p>
                <Button size="sm" className="mt-1.5" onClick={applyShrink} data-testid="apply-shrink"><Scissors className="size-3.5" /> 套用縮短</Button>
              </>
            ) : (
              <p>字幕太少，沒辦法判斷哪裡可以剪。</p>
            )}
          </div>
        )}
        {platform && data.aspect !== platform.aspect && (
          <Button size="sm" variant="secondary" className="mt-2" disabled={!hasClips || converting} onClick={() => void convert(platform.aspect)} data-testid="platform-convert"><MoveHorizontal className="size-3.5" /> 換成 {platform.aspect}</Button>
        )}
        {platform?.aspect === '9:16' && <p className="mt-1.5 text-[11px] text-ink-mute" data-testid="safe-zone">直式畫面下方約 20% 與右側常被按鈕、標題蓋住，重要的字幕放在中間偏上。</p>}
      </Card>
    </div>
  );
}
