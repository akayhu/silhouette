import { useEffect, useMemo, useState } from 'react';
import { Activity, Check, Download, ExternalLink, Film, FolderPlus, Images, Loader2, Music2, RotateCcw, WandSparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatTime } from '../../lib/format';
import { checkOpeningHook, swapToOpening } from '../../lib/hookCheck';
import { findSimilarAdjacentShots, type SimilarShotPair } from '../../lib/shotSimilarity';
import { brollCandidates } from '../../lib/autoBroll';
import { takeIntentTemplate } from '../../lib/autoPick';
import { AUTO_STEPS } from '../../lib/autoProgress';
import { applyTemplateToClips, makeFlowers, type SmartEditResult } from '../../lib/smartEdit';
import { NO_TEMPLATE_FILTER, NO_TUNE, cleanIds, filterTemplates, pushRecent, toggleFav, tuneTemplate, type TemplateFilter, type Tune } from '../../lib/templateTools';
import { FavStar, SampleLook, TemplateFinder, TuneBox, loadIds, saveIds } from './TemplateExtras';
import { cutKey } from '../../lib/aiTools';
import { editKey, PART_LABELS, type SmartPart } from '../../lib/smartParts';
import { applyCandidate, cancelSmart, exportHighlights, findHighlightClips, highlightKey, makeHighlightProjects, previewCuts, runAuto, runTemplates, toggleCut, togglePart, useSmart } from './smartJob';
import { SMART_TEMPLATES, type SmartTemplate } from '../../lib/templates';
import type { LibraryTrack } from '../../lib/types';
import { StylePreview } from '../../components/StylePreview';
import { Button, ProBadge, useToast, useUpgrade } from '../../components/ui';
import { useEditor } from '../store';
import { ensureUnlocked } from '../locks';
import { MyTemplates } from './MyTemplates';
import { EditAssist } from './EditAssist';
import { PanelNav, panelContentClass, PanelShell } from '../PanelNav';
import { Slider } from '../Inspector';
import { photoFlashPhotos, planPhotoFlash } from '../../lib/photoFlash';

const MAX_COMPARE = 3;

type Section = 'apply' | 'suggest' | 'assist' | 'photo' | 'mine';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'apply', label: '套用模板' },
  { id: 'suggest', label: '智慧建議' },
  { id: 'assist', label: '剪輯輔助' },
  { id: 'photo', label: '照片' },
  { id: 'mine', label: '我的' },
];

/** 比較候選時：用跑出來的結果顯示第一句字幕與第一個花字的樣子 */
function CandidateLook({ tpl, captions }: { tpl: SmartTemplate; captions: SmartEditResult['data']['captions'] }) {
  const line = captions.find((c) => !c.role);
  const flower = captions.find((c) => c.role === 'flower');
  return (
    <div className="mt-1.5 grid place-items-center gap-1 rounded-xl p-2" style={{ background: tpl.swatch }} data-testid="candidate-look">
      {flower && <StylePreview style={tpl.flower} text={flower.text} size={15} />}
      <StylePreview style={tpl.caption} text={line?.text.slice(0, 14) ?? '字幕長這樣'} size={11} />
    </div>
  );
}

function summaryLines(c: SmartEditResult['counts']) {
  return [
    c.cuts > 0 && `剪掉 ${c.cuts} 段空拍，共 ${c.removed.toFixed(1)} 秒`,
    c.subtitles > 0 && `自動字幕 ${c.subtitles} 句`,
    c.captionStyled > 0 && `${c.captionStyled} 句字幕換上模板樣式`,
    c.flowers > 0 && `花字 ${c.flowers} 個`,
    c.music && `配樂「${c.music}」`,
    c.sfx > 0 && `音效 ${c.sfx} 個`,
    c.filter && `濾鏡「${c.filter}」`,
    c.punch + c.shake > 0 && `重點特寫 ${c.punch + c.shake} 個`,
    c.transitions > 0 && `轉場 ${c.transitions} 個`,
    c.stickers > 0 && `貼紙 ${c.stickers} 個`,
    c.broll > 0 && `空鏡 ${c.broll} 段`,
  ].filter(Boolean) as string[];
}

export function SmartEditPanel({ seek }: { seek: (t: number) => void }) {
  const [section, setSection] = useState<Section>('apply');
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';
  const upgrade = useUpgrade();
  const toast = useToast();
  const hasClips = useEditor((s) => s.data.clips.length > 0);
  const captionCount = useEditor((s) => s.data.captions.filter((c) => !c.role).length);
  const clipsKey = useEditor((s) => highlightKey(s.data));
  const [library, setLibrary] = useState<LibraryTrack[]>([]);
  // 首頁選過「我要剪這種影片」就預先選好對應模板（只用一次）
  const [intent] = useState(() => takeIntentTemplate(SMART_TEMPLATES));
  const [selected, setSelected] = useState<SmartTemplate[]>([intent ?? SMART_TEMPLATES[0]]);
  const [regen, setRegen] = useState(false);
  // 模板搜尋、收藏、最近用過；套用強度；套用範圍
  const [tf, setTf] = useState<TemplateFilter>(NO_TEMPLATE_FILTER);
  const validIds = useMemo(() => new Set(SMART_TEMPLATES.map((t) => t.id)), []);
  const [fav, setFav] = useState<string[]>(() => cleanIds(loadIds('fav'), validIds));
  const [recent, setRecent] = useState<string[]>(() => cleanIds(loadIds('recent'), validIds, 6));
  const [tune, setTune] = useState<Tune>(NO_TUNE);
  const [scope, setScope] = useState<'all' | 'clips'>('all');
  const selItems = useEditor((s) => s.selected);
  const clipSel = useMemo(() => selItems.filter((x) => x.type === 'clip').map((x) => x.id), [selItems]);
  const shownTemplates = useMemo(() => filterTemplates(SMART_TEMPLATES, tf, fav, recent), [tf, fav, recent]);
  const captionsAll = useEditor((s) => s.data.captions);
  const brollPool = useEditor((s) => brollCandidates(s.data).length);
  const [withBroll, setWithBroll] = useState(true);
  // 照片快閃：用照片做的短影音
  const dMedia = useEditor((s) => s.data.media);
  const dClips = useEditor((s) => s.data.clips);
  const dOverlays = useEditor((s) => s.data.overlays);
  const photoSource = useMemo(() => photoFlashPhotos({ media: dMedia, clips: dClips, overlays: dOverlays }), [dMedia, dClips, dOverlays]);
  const hasCaptionsOrStickers = useEditor((s) => s.data.captions.length + s.data.stickers.length > 0);
  const [flashSec, setFlashSec] = useState(1);
  const [flashSoft, setFlashSoft] = useState(true);
  const [flashMusic, setFlashMusic] = useState(true);
  const [flashDone, setFlashDone] = useState<{ photos: number; duration: number; music: string | null } | null>(null);
  const [weakOpening, setWeakOpening] = useState<string | null>(null);
  const [similarPairs, setSimilarPairs] = useState<SimilarShotPair[]>([]);
  const { status, progress: autoProgress, done, candidates, preview, parts, highlights, highlightSec, vertical, highlightBusy: hlBusy, highlightAbort, projects: madeProjects, files: madeFiles } = useSmart();
  const projectData = useEditor((s) => s.data);
  // 播放時 store 一直在變，只有專案內容或預覽換了才重算
  const previewValid = useMemo(() => !!preview && preview.base === editKey(projectData), [preview, projectData]);
  const aspect = useEditor((s) => s.data.aspect);
  const shownHighlights = highlights && highlights.key === clipsKey ? highlights : null;
  const picked = shownHighlights?.picked ?? new Set<number>();
  const setDone = (v: null) => useSmart.setState({ done: v });
  const anyPart = Object.values(parts).some(Boolean);

  useEffect(() => {
    api.music().then((r) => setLibrary(r.items)).catch(() => setLibrary([]));
  }, []);

  // 開場強度檢查、連續鏡頭相似度檢查：都要逐格讀取畫面，只在主軌片段真的變動時才重新算一次
  useEffect(() => {
    setWeakOpening(null);
    setSimilarPairs([]);
    if (!clipsKey) return;
    let cancelled = false;
    const base = useEditor.getState().data;
    checkOpeningHook(base).then((r) => {
      if (!cancelled && useEditor.getState().data === base && r.weak && r.betterClipId) setWeakOpening(r.betterClipId);
    });
    const mediaById = new Map(base.media.map((m) => [m.id, m]));
    findSimilarAdjacentShots(base.clips, mediaById).then((pairs) => {
      if (!cancelled && useEditor.getState().data === base && pairs.length) setSimilarPairs(pairs);
    });
    return () => {
      cancelled = true;
    };
  }, [clipsKey]);

  const applyBetterOpening = () => {
    if (!weakOpening) return;
    if (!ensureUnlocked('main')) return;
    useEditor.getState().commit((d) => swapToOpening(d, weakOpening));
    setWeakOpening(null);
    toast('已把動態較大的片段換到開場', 'success');
  };

  const makeProjects = () => makeHighlightProjects((n) => upgrade(`免費版每月最多建立 3 個專案${n ? `，已建立 ${n} 個` : ''}。升級專業版就不限專案數。`));

  const toggle = (t: SmartTemplate) => {
    useSmart.setState({ done: null, candidates: null });
    setSelected((s) => {
      if (s.some((x) => x.id === t.id)) return s.filter((x) => x.id !== t.id);
      if (s.length >= MAX_COMPARE) return s; // 最多比較 3 個，避免要跑太多次分析
      return [...s, t];
    });
  };

  // 一鍵自動剪輯：不用選模板，剪空拍、剪掉講錯重講、上字幕，依內容挑模板，花字、配樂、音效一次配好
  const startAuto = () => {
    if (!isPro) return upgrade('一鍵自動剪輯是專業版功能，剪輯、字幕、花字、配樂和音效一次完成。');
    void runAuto(library, { regenerateCaptions: regen, broll: withBroll && brollPool > 0 });
  };

  const run = () => {
    if (!isPro) return upgrade('智能剪輯是專業版功能，一鍵完成剪輯、字幕、花字、配樂和音效。');
    const next = pushRecent(recent, selected.map((t) => t.id));
    setRecent(next);
    saveIds('recent', next);
    const tuned = selected.map((t) => tuneTemplate(t, tune));
    if (scope === 'clips' && clipSel.length) {
      const base = useEditor.getState().data;
      const r = applyTemplateToClips(base, tuned[0], clipSel, parts);
      if (r.data === base) return toast('沒有東西需要套用：選取範圍內沒有字幕可換樣式，也沒有勾選濾鏡', 'info');
      useEditor.getState().commit(() => r.data);
      const bits = [r.counts.captionStyled > 0 && `${r.counts.captionStyled} 句字幕換樣式`, r.counts.flowers > 0 && `花字 ${r.counts.flowers} 個`, r.counts.filter && `濾鏡「${r.counts.filter}」`].filter(Boolean);
      toast(`已把「${tuned[0].name}」套用到選取的 ${clipSel.length} 個片段：${bits.join('、') || '沒有可變動的項目'}`, 'success', { label: '復原', run: () => useEditor.getState().undo() });
      return;
    }
    void runTemplates(tuned, library, regen);
  };
  const toggleFavorite = (id: string) => {
    const next = toggleFav(fav, id);
    setFav(next);
    saveIds('fav', next);
  };
  const sampleTpl = selected[0] ? tuneTemplate(selected[0], tune) : null;
  const sample = useMemo(() => {
    if (!sampleTpl) return null;
    const lines = captionsAll.filter((c) => !c.role);
    const flower = makeFlowers(lines.slice(0, 80), sampleTpl, aspect)[0]?.text;
    return { caption: lines[0]?.text.slice(0, 14) || '字幕長這樣', flower: flower || '重點花字', real: lines.length > 0 };
  }, [sampleTpl, captionsAll, aspect]);

  const showCuts = () => {
    if (!isPro) return upgrade('智能剪輯是專業版功能，一鍵完成剪輯、字幕、花字、配樂和音效。');
    void previewCuts();
  };

  const runPhotoFlash = () => {
    if (!isPro) return upgrade('照片快閃是專業版功能，照片一鍵排成快閃影片、配上音樂。');
    const base = useEditor.getState().data;
    const result = planPhotoFlash(base, library, { secondsPerPhoto: flashSec, softFilter: flashSoft, music: flashMusic });
    if (!result.ok) return toast(result.reason, 'info');
    useEditor.getState().commit(() => result.data);
    setFlashDone({ photos: result.photos, duration: result.duration, music: result.music });
    toast(`已排成照片快閃：${result.photos} 張，共 ${result.duration.toFixed(1)} 秒`, 'success');
  };

  const undo = () => {
    useEditor.getState().undo();
    setDone(null);
  };

  const lines = done ? summaryLines(done.counts) : [];

  return (
    <PanelShell>
      <PanelNav sections={SECTIONS} value={section} onChange={setSection} />
      <div className={panelContentClass}>
      {section === 'suggest' && <>
      <h2 className="text-sm font-extrabold">智慧建議</h2>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">依畫面動態、字幕密度抓出開場強度、鏡頭相似度跟精彩片段，純訊號分析，不是真的能聽懂內容的 AI。</p>
      {!weakOpening && !similarPairs.length && !hasClips && <p className="mt-3 rounded-xl bg-sunken p-3 text-xs text-ink-soft">主軌上還沒有影片，先加入影片再回來看建議。</p>}
      {(weakOpening || similarPairs.length > 0) && (
        <div className="mt-3 divide-y divide-line rounded-xl border border-line">
          {weakOpening && (
            <div className="flex items-start gap-2.5 p-3">
              <Activity className="mt-0.5 size-4 shrink-0 text-brand" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold">開場有點靜</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">前幾秒畫面變化不大，容易被滑掉；後面有一段動態明顯更強。</p>
                <Button size="sm" className="mt-2" onClick={applyBetterOpening}>
                  換成開場
                </Button>
              </div>
            </div>
          )}
          {similarPairs.length > 0 && (
            <div className="flex items-start gap-2.5 p-3">
              <Images className="mt-0.5 size-4 shrink-0 text-brand" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold">有 {similarPairs.length} 處銜接畫面很像</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">兩段接起來色調、畫面都很接近，可能看不太出來有剪接。</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {similarPairs.map((p, i) => (
                    <button key={p.nextId} className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-soft hover:border-brand/40 hover:text-brand" onClick={() => seek(p.at)}>
                      接點 {i + 1}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {hasClips && (
        <div className="mt-3 rounded-xl border border-line p-3">
          <div className="flex items-start gap-2.5">
            <Film className="mt-0.5 size-4 shrink-0 text-brand" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold">精彩片段</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">依字幕密度、強調詞和畫面動態，抓出影片裡幾段比較突出的時間窗，可以一鍵轉成新專案，或直接匯出成短片檔案。</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="片段長度">
                {[15, 20, 30, 60].map((n) => (
                  <button key={n} type="button" aria-pressed={highlightSec === n} onClick={() => useSmart.setState({ highlightSec: n })} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${highlightSec === n ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
                    {n} 秒
                  </button>
                ))}
              </div>
              <Button variant="secondary" size="sm" className="mt-2" disabled={!!hlBusy} onClick={() => void findHighlightClips()}>
                {hlBusy && !shownHighlights ? <Loader2 className="size-3.5 animate-spin" /> : <Film className="size-3.5" />}
                {hlBusy && !shownHighlights ? hlBusy : '找精彩片段'}
              </Button>
              {shownHighlights && (
                <>
                  <ul className="mt-2.5 space-y-1.5">
                    {shownHighlights.items.map(({ candidate: h, thumb }, i) => (
                      <li key={h.start} className="flex items-center gap-2.5 rounded-xl bg-sunken p-2">
                        <input
                          type="checkbox"
                          className="accent-brand"
                          aria-label={`選取第 ${i + 1} 段`}
                          checked={picked.has(i)}
                          disabled={!!hlBusy}
                          onChange={(e) => useSmart.setState({ highlights: { ...shownHighlights, picked: new Set(e.target.checked ? [...picked, i] : [...picked].filter((x) => x !== i)) } })}
                        />
                        <img src={thumb} alt="" className="h-12 w-8 shrink-0 rounded-md object-cover" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold">{h.title ?? `第 ${i + 1} 段`}</div>
                          <div className="text-[11px] text-ink-mute">
                            {formatTime(h.start)} - {formatTime(h.end)}
                          </div>
                        </div>
                        <button className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold text-brand hover:bg-brand-soft" onClick={() => seek(h.start)}>
                          跳到這段
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">勾選的片段會連同字幕、貼紙、配樂一起切出來，不會動到目前的專案。</p>
                  {aspect !== '9:16' && (
                    <label className="mt-2 flex items-center gap-2 text-xs">
                      <input type="checkbox" className="accent-brand" data-testid="highlight-vertical" checked={vertical} disabled={!!hlBusy} onChange={(e) => useSmart.setState({ vertical: e.target.checked })} />
                      轉成直式 9:16（依畫面重點重新構圖）
                    </label>
                  )}
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button size="sm" disabled={!!hlBusy || !picked.size} onClick={() => void makeProjects()}>
                      <FolderPlus className="size-3.5" /> 轉成新專案（{picked.size}）
                    </Button>
                    <Button variant="secondary" size="sm" disabled={!!hlBusy || !picked.size} onClick={() => void exportHighlights(isPro)}>
                      <Download className="size-3.5" /> 匯出成檔案（{picked.size}）
                    </Button>
                  </div>
                  {hlBusy && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-xs text-ink-soft">
                      <span className="flex items-center gap-1.5"><Loader2 className="size-3.5 animate-spin" /> {hlBusy}</span>
                      {highlightAbort && (
                        <button className="font-bold text-brand" onClick={() => highlightAbort.abort()}>取消</button>
                      )}
                    </div>
                  )}
                  {madeProjects.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {madeProjects.map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-xs">
                          <span className="truncate font-bold">{m.name}</span>
                          <a href={`/editor/${m.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 font-bold text-brand">
                            開啟 <ExternalLink className="size-3" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {madeFiles.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {madeFiles.map((f) => (
                        <li key={f.url} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-xs">
                          <span className="min-w-0">
                            <span className="block truncate font-bold">{f.name}</span>
                            <span className="text-ink-mute">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                          </span>
                          <a href={f.url} download={f.name} className="inline-flex shrink-0 items-center gap-1 font-bold text-brand">
                            下載 <Download className="size-3" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      </>}

      {section === 'mine' && <MyTemplates />}
      {section === 'assist' && <EditAssist seek={seek} />}
      {section === 'photo' && <>
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-extrabold">照片快閃</h2>
        {!isPro && <ProBadge />}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-mute">
        <strong className="font-bold text-ink-soft">用照片做的短影音</strong>（回憶、旅遊、商品照）：每張照片只停一下、慢慢放大，換張時閃一下白光，再配上節奏明快的音樂。
      </p>
      {photoSource === 'has-video' ? (
        <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">主軌上有影片。照片快閃只用在全部都是照片的專案，才不會打亂口白和字幕的時間；有影片的話請用「套用模板」。</p>
      ) : photoSource.length === 0 ? (
        <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">先到「素材」上傳幾張照片（照片不用先放上時間軸），再回來按下面的按鈕。</p>
      ) : (
        <p className="mt-3 rounded-xl bg-sunken p-3 text-xs leading-relaxed text-ink-soft">
          目前有 {photoSource.length} 張照片，會依現在的順序排列。
          {hasCaptionsOrStickers && <span className="mt-1 block text-amber-700">專案裡已經有字幕或貼紙，照片時間改變後它們不會跟著動，套用後請自己對一下。</span>}
        </p>
      )}
      <div className="mt-4 space-y-3">
        <Slider label="每張停留" value={flashSec} min={0.5} max={2} step={0.1} format={(v) => `${v.toFixed(1)} 秒`} onChange={(v) => (setFlashSec(v), setFlashDone(null))} />
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5 accent-brand" checked={flashSoft} onChange={(e) => (setFlashSoft(e.target.checked), setFlashDone(null))} />
          <span>
            柔和奶油色調
            <span className="block text-[11px] text-ink-mute">每張照片套上淡淡的柔光濾鏡</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5 accent-brand" checked={flashMusic} onChange={(e) => (setFlashMusic(e.target.checked), setFlashDone(null))} />
          <span>
            自動配樂
            <span className="block text-[11px] text-ink-mute">挑節奏明快的無版權音樂，放到影片結束並淡出</span>
          </span>
        </label>
      </div>
      {flashDone ? (
        <div className="mt-4 rounded-2xl bg-brand-soft/60 p-3">
          <div className="text-sm font-extrabold text-brand">已排成照片快閃</div>
          <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
            <li>・{flashDone.photos} 張照片，共 {flashDone.duration.toFixed(1)} 秒</li>
            <li>・慢慢放大，換張閃白</li>
            {flashDone.music && <li>・配樂「{flashDone.music}」</li>}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={() => (useEditor.getState().undo(), setFlashDone(null))}>
              <RotateCcw className="size-3.5" /> 復原
            </Button>
            <Button size="sm" onClick={() => setFlashDone(null)}>
              調整重排
            </Button>
          </div>
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={runPhotoFlash} disabled={photoSource === 'has-video' || photoSource.length === 0}>
          <WandSparkles className="size-4" /> 排成照片快閃
        </Button>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">再按一次會依新的設定重排，並換掉上一次配的音樂；你自己加的音訊不會被動到。</p>
      </>}

      {section === 'apply' && <>
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-extrabold">智能剪輯</h2>
        {!isPro && <ProBadge />}
      </div>
      <div className="mt-3 rounded-2xl border border-brand/25 bg-brand-soft/50 p-3">
        <div className="text-sm font-extrabold text-brand">一鍵自動剪輯</div>
        <p className="mt-1 text-xs leading-relaxed text-ink-soft">
          不用選模板：自動剪掉空拍和「嗯、啊」、幾乎一樣的整句重講只留後面那次，辨識字幕，依內容挑模板，重點句做成花字，音樂音效一起配好。
        </p>
        <Button className="mt-2.5 w-full" onClick={startAuto} disabled={!!status || !hasClips || !anyPart}>
          {status ? <Loader2 className="size-4 animate-spin" /> : <WandSparkles className="size-4" />}
          {autoProgress ? '處理中…' : (status ?? (!hasClips ? '先把影片加到主軌' : '一鍵自動剪輯'))}
        </Button>
        {autoProgress && (
          <ol className="mt-3 space-y-1.5" aria-label="一鍵自動剪輯進度" aria-live="polite">
            {AUTO_STEPS.map((label, i) => {
              const done = i < autoProgress.step;
              const active = i === autoProgress.step;
              return (
                <li key={label} aria-current={active ? 'step' : undefined} className={`flex items-start gap-2 text-xs ${done || active ? 'text-ink' : 'text-ink-mute'}`}>
                  <span className={`mt-px grid size-4 shrink-0 place-items-center rounded-full ${done ? 'bg-brand text-white' : active ? 'text-brand' : 'border border-line'}`}>
                    {done ? <Check className="size-3" strokeWidth={3.5} /> : active ? <Loader2 className="size-4 animate-spin" /> : null}
                  </span>
                  <span>
                    <span className={active ? 'font-bold' : ''}>{label}</span>
                    {active && <span className="block text-[11px] text-ink-mute">{autoProgress.detail}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {status && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-xs text-ink-soft" data-testid="smart-job" role="status">
            <span className="min-w-0 truncate">{status}</span>
            <button type="button" className="shrink-0 font-bold text-brand" onClick={cancelSmart}>取消</button>
          </div>
        )}
        {brollPool > 0 && (
          <label className="mt-2 flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5 accent-brand" checked={withBroll} onChange={(e) => setWithBroll(e.target.checked)} />
            <span>
              順便在講話的地方蓋空鏡
              <span className="block text-[11px] text-ink-mute">用素材庫裡 {brollPool} 個還沒放上時間軸的影片與圖片</span>
            </span>
          </label>
        )}
      </div>
      <details className="mt-3 rounded-xl border border-line px-3 py-2" data-testid="smart-parts">
        <summary className="cursor-pointer text-xs font-bold">套用哪些項目（{Object.values(parts).filter(Boolean).length}／{Object.keys(PART_LABELS).length}）</summary>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          {(Object.keys(PART_LABELS) as SmartPart[]).map((k) => (
            <label key={k} className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" className="accent-brand" checked={parts[k]} disabled={!!status} onChange={() => togglePart(k)} />
              {PART_LABELS[k]}
            </label>
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">沒勾的保持原狀，例如不勾濾鏡就不會動到你調過的顏色。一鍵自動剪輯和模板都照這裡。</p>
      </details>
      {parts.cut && (
        <div className="mt-2 rounded-xl border border-line px-3 py-2">
          <button type="button" className="text-xs font-bold text-brand disabled:opacity-50" data-testid="preview-cuts" disabled={!!status || !hasClips} onClick={showCuts}>
            先看會剪掉哪些段落
          </button>
          {preview && previewValid && (
            <div data-testid="cut-preview">
              <p className="mt-1 text-[11px] text-ink-mute">取消勾選的段落會保留。接著按一鍵自動剪輯或套用模板。</p>
              <ul className="mt-1.5 max-h-40 space-y-1 overflow-auto">
                {preview.cuts.map((cut) => (
                  <li key={cutKey(cut)} className="flex items-center gap-2 text-[11px]">
                    <input type="checkbox" className="accent-brand" aria-label={`剪掉 ${formatTime(cut[0], true)} 開始的段落`} checked={!preview.keep.has(cutKey(cut))} disabled={!!status} onChange={() => toggleCut(cut)} />
                    <button type="button" className="font-bold tabular-nums hover:text-brand" onClick={() => seek(cut[0])}>{formatTime(cut[0], true)}–{formatTime(cut[1], true)}</button>
                    <span className="text-ink-mute">{(cut[1] - cut[0]).toFixed(1)} 秒</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {intent && <p className="mt-3 rounded-xl bg-sunken px-3 py-2 text-xs text-ink-soft">依你在首頁選的類型，已預先選好「{intent.name}」模板，可以改選別的。</p>}
      <p className="mt-4 text-xs leading-relaxed text-ink-mute">
        想自己挑風格？選 1 個模板直接套用，或選 2-3 個先比較結果再決定。完成後每一項都能再調整，也能一鍵復原。
      </p>
      <TemplateFinder value={tf} onChange={setTf} favCount={fav.length} recentCount={recent.length} />
      <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="模板（可多選比較）">
        {shownTemplates.map((t) => {
          const on = selected.some((x) => x.id === t.id);
          const song = library.find((s) => s.id === t.music);
          return (
            <div key={t.id} className="relative">
            <FavStar on={fav.includes(t.id)} name={t.name} onToggle={() => toggleFavorite(t.id)} />
            <button
              data-testid={`template-${t.id}`}
              aria-pressed={on}
              onClick={() => toggle(t)}
              className={`relative w-full overflow-hidden rounded-2xl border-2 text-left transition ${on ? 'border-brand' : 'border-line hover:border-ink-mute/40'}`}
            >
              {on && (
                <span className="absolute top-1.5 right-1.5 z-10 grid size-5 place-items-center rounded-full bg-brand text-[10px] font-bold text-white">
                  {selected.findIndex((x) => x.id === t.id) + 1}
                </span>
              )}
              <div className="relative grid h-20 place-items-center gap-0.5 px-1" style={{ background: t.swatch }}>
                <StylePreview style={t.flower} text="超好吃！" size={17} />
                <StylePreview style={t.caption} text="字幕長這樣" size={10} />
              </div>
              <div className="p-2">
                <div className={`text-[13px] font-extrabold ${on ? 'text-brand' : ''}`}>{t.name}</div>
                <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-mute">
                  <Music2 className="size-3 shrink-0" /> {song?.title ?? '—'}
                </div>
              </div>
            </button>
            </div>
          );
        })}
      </div>
      {shownTemplates.length === 0 && <p className="mt-3 text-center text-xs text-ink-mute" data-testid="template-none">沒有符合的模板{tf.category === 'fav' ? '，點模板左上角的星號就能收藏' : tf.category === 'recent' ? '，套用過的模板會出現在這裡' : ''}</p>}
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        {selected.length === 1 ? selected[0].desc : selected.length > 1 ? `已選 ${selected.length} 個模板，跑完後可以比較實際結果再選一個套用。` : '請選至少 1 個模板。'}
      </p>

      {sampleTpl && sample && (
        <>
          <SampleLook tpl={sampleTpl} caption={sample.caption} flower={sample.flower} />
          <p className="mt-1 text-[11px] text-ink-mute">{sample.real ? '字幕文字取自你專案裡第一句字幕；花字是挑到的第一個重點句。' : '專案還沒有字幕，這裡先用範例文字。'}只是預覽，不會改到專案。</p>
        </>
      )}
      <TuneBox tune={tune} onChange={setTune} library={library} defaultMusic={selected[0]?.music} />
      {clipSel.length > 0 && (
        <div className="mt-3 rounded-xl border border-line p-3" data-testid="scope-box">
          <div className="text-xs font-bold">套用範圍</div>
          <div className="mt-1.5 flex overflow-hidden rounded-lg bg-sunken" role="group" aria-label="套用範圍">
            <button type="button" aria-pressed={scope === 'all'} data-testid="scope-all" onClick={() => setScope('all')} className={`flex-1 py-1.5 text-xs font-bold ${scope === 'all' ? 'bg-brand text-white' : 'text-ink-soft'}`}>整支影片</button>
            <button type="button" aria-pressed={scope === 'clips'} data-testid="scope-clips" onClick={() => setScope('clips')} className={`flex-1 py-1.5 text-xs font-bold ${scope === 'clips' ? 'bg-brand text-white' : 'text-ink-soft'}`}>只套用到選取的 {clipSel.length} 個片段</button>
          </div>
          {scope === 'clips' && <p className="mt-1.5 text-[11px] leading-relaxed text-ink-mute">只換這些片段範圍內的字幕樣式、花字和濾鏡（要勾選才會動）。不剪空拍、不辨識字幕、不加配樂和音效{selected.length > 1 ? '；選了多個模板時只用第一個' : ''}。</p>}
        </div>
      )}
      {captionCount > 0 && (
        <label className="mt-3 flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5 accent-brand" checked={regen} onChange={(e) => setRegen(e.target.checked)} />
          <span>
            重新辨識字幕
            <span className="block text-[11px] text-ink-soft" data-testid="regen-hint">{regen ? `會重新辨識，目前的 ${captionCount} 句字幕（含你改過的字）會被換掉` : `沒勾選：沿用目前的 ${captionCount} 句字幕，只換樣式，不會重新辨識`}</span>
          </span>
        </label>
      )}

      {candidates ? (
        <div className="mt-4 space-y-2.5">
          {candidates.map(({ tpl, result }, i) => (
            <div key={tpl.id} className="rounded-2xl border border-line bg-surface p-3">
              <div className="text-sm font-extrabold">{tpl.name}</div>
              <CandidateLook tpl={tpl} captions={result.data.captions} />
              <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
                {summaryLines(result.counts).map((l) => (
                  <li key={l}>・{l}</li>
                ))}
              </ul>
              <Button size="sm" className="mt-2.5 w-full" onClick={() => applyCandidate(i)}>
                套用「{tpl.name}」
              </Button>
            </div>
          ))}
          <Button variant="secondary" size="sm" className="w-full" onClick={() => useSmart.setState({ candidates: null })}>
            重新選擇模板
          </Button>
        </div>
      ) : done ? (
        <div className="mt-4 rounded-2xl bg-brand-soft/60 p-3">
          <div className="text-sm font-extrabold text-brand">{done.auto ? `一鍵自動剪輯完成，挑了「${done.tpl.name}」` : `已套用「${done.tpl.name}」`}</div>
          {done.auto && <p className="mt-1 text-[11px] text-ink-mute">{done.auto.length ? `依內容關鍵字：${done.auto.slice(0, 4).join('、')}` : '內容沒有明顯類型，用最通用的口播風格'}；配樂也是依字幕內容與語速挑的。</p>}
          <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
            {lines.map((l) => (
              <li key={l}>・{l}</li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={undo}>
              <RotateCcw className="size-3.5" /> 復原
            </Button>
            <Button size="sm" onClick={() => setDone(null)}>
              換個模板
            </Button>
          </div>
        </div>
      ) : (
        <Button className="mt-4 w-full" onClick={run} disabled={!!status || !hasClips || selected.length === 0 || !anyPart}>
          {status ? <Loader2 className="size-4 animate-spin" /> : <WandSparkles className="size-4" />}
          {status ?? (!hasClips ? '先把影片加到主軌' : scope === 'clips' && clipSel.length ? `套用到選取的 ${clipSel.length} 個片段` : selected.length > 1 ? `比較這 ${selected.length} 個模板` : '一鍵智能剪輯')}
        </Button>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">再套用一次會換掉上一次的花字、模板配樂和音效；你自己上傳的音樂不會被動到。之後會陸續新增模板。</p>
      </>}
      </div>
    </PanelShell>
  );
}
