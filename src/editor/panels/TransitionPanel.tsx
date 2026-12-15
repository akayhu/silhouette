import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, MousePointerClick, Repeat, Square, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { detectBeats } from '../../lib/beats';
import { uid } from '../../lib/format';
import { segmentOf } from '../../lib/noiseAudio';
import { frameSignatureReader } from '../../lib/shotSimilarity';
import { soundAll, beatAll, conflicts, presetTransition, emptyOnly, sceneThreshold, trimmedCount } from '../../lib/transitionExtra';
import { audioCategoryOf, audioTrackOf, captionLocked, isLocked, layoutMain } from '../../lib/timeline';
import {
  beatDuration, colorDistance, EASE_LABELS, follow, junctionSound, MAX_EDGE_FADE, MAX_TRANSITION, MIN_TRANSITION, mixTypes,
  parseFavorites, sameShot, SCENE_CHANGE, setJunctionSound, TRANSITION_CATEGORIES, type EdgeFade, type TransitionEase,
} from '../../lib/transitionTools';
import { TRANSITION_TYPES, type LibraryTrack, type ProjectData, type Transition, type TransitionType } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { Slider } from '../Inspector';
import { JunctionOverview, MyTransitions, SoundForAll } from './TransitionExtras';
import { ensureUnlocked, LockedBanner } from '../locks';
import { useEditor } from '../store';

const TYPES: { id: TransitionType; label: string; anim: string; flash?: 'white' | 'black' }[] = [
  { id: 'fade', label: '溶解', anim: 'tr-fade' },
  { id: 'flash', label: '閃白', anim: 'tr-swap', flash: 'white' },
  { id: 'dip', label: '閃黑', anim: 'tr-swap', flash: 'black' },
  { id: 'slideLeft', label: '左推', anim: 'tr-slide-left' },
  { id: 'slideRight', label: '右推', anim: 'tr-slide-right' },
  { id: 'slideUp', label: '上推', anim: 'tr-slide-up' },
  { id: 'zoom', label: '拉近', anim: 'tr-zoom' },
  { id: 'blur', label: '模糊', anim: 'tr-blur' },
  { id: 'wipe', label: '擦除', anim: 'tr-wipe' },
  { id: 'circle', label: '圓形展開', anim: 'tr-circle' },
  { id: 'slideDown', label: '下推', anim: 'tr-slide-down' },
  { id: 'wipeUp', label: '擦除（下）', anim: 'tr-wipe-up' },
  { id: 'shutter', label: '百葉窗', anim: 'tr-shutter' },
  { id: 'spin', label: '旋轉', anim: 'tr-spin' },
  { id: 'diagonal', label: '斜角擦除', anim: 'tr-diagonal' },
  { id: 'iris', label: '方形展開', anim: 'tr-iris' },
  { id: 'pixelate', label: '像素化', anim: 'tr-pixelate' },
  { id: 'mirrorSplit', label: '左右分屏', anim: 'tr-mirror-split' },
  { id: 'flipCard', label: '翻牌', anim: 'tr-flip-card' },
  { id: 'ripple', label: '波紋', anim: 'tr-ripple' },
  { id: 'glitch', label: '故障感', anim: 'tr-glitch' },
  { id: 'stretch', label: '擠壓', anim: 'tr-stretch' },
  { id: 'bounceUp', label: '彈跳上推', anim: 'tr-bounce-up' },
  { id: 'doubleWipe', label: '上下擦除', anim: 'tr-double-wipe' },
  { id: 'rotate3d', label: '立體翻轉', anim: 'tr-rotate3d' },
  { id: 'softWipe', label: '柔邊擦除', anim: 'tr-soft-wipe' },
  { id: 'doors', label: '開門', anim: 'tr-doors' },
  { id: 'mosaic', label: '馬賽克', anim: 'tr-mosaic' },
];

const LABELS: Record<string, string> = Object.fromEntries(TYPES.map((t) => [t.id, t.label]));
const DEFAULT_DURATION = 0.5;
const FAV_KEY = 'silhouette.transitionFavs';

const loadFavs = () => {
  try {
    return parseFavorites(localStorage.getItem(FAV_KEY), TRANSITION_TYPES);
  } catch {
    return [];
  }
};

/** 改轉場並讓字幕、貼紙、疊加、音訊跟著畫面移動 */
function retransition(d: ProjectData, next: Map<string, Transition | undefined>): ProjectData {
  const clips = d.clips.map((c, i) => (i > 0 && next.has(c.id) ? { ...c, transition: next.get(c.id) } : c));
  const moved = follow(d, layoutMain(d.clips), layoutMain(clips), {
    caption: (id) => captionLocked(d, id),
    audio: (a) => isLocked(d, audioTrackOf(a, d.media)),
    sticker: isLocked(d, 'sticker'),
    overlay: isLocked(d, 'overlay'),
  });
  return { ...moved, clips };
}

export function TransitionPanel({ seek, togglePlay }: { seek: (t: number) => void; togglePlay: () => void }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const junction = useEditor((s) => s.junction);
  const loop = useEditor((s) => s.loop);
  const { commit, live, checkpoint, setJunction } = useEditor.getState();
  const locked = !!data.locks?.main;
  const [category, setCategory] = useState('all');
  const [favs, setFavs] = useState<TransitionType[]>(loadFavs);
  const [sounds, setSounds] = useState<LibraryTrack[]>([]);
  const [busy, setBusy] = useState('');
  const [fillOnly, setFillOnly] = useState(false);
  const [sens, setSens] = useState(50);
  const looping = useRef<string | null>(null);
  /** 拖長度滑桿時，每次都從拖曳前的資料算，避免誤差累積 */
  const dragBase = useRef<ProjectData | null>(null);

  useEffect(() => {
    api.music().then((r) => setSounds(r.items.filter((t) => t.category === 'sfx'))).catch(() => {});
    return () => {
      if (looping.current) useEditor.getState().setRange(null);
    };
  }, []);

  const placed = layoutMain(data.clips);
  const idx = placed.findIndex((c) => c.id === junction && c.index > 0);
  const target = idx > 0 ? placed[idx] : null;
  const junctions = placed.length - 1;
  const current = target?.transition;

  const setFor = (ids: string[], t: Transition | undefined) => commit((d) => retransition(d, new Map(ids.map((id) => [id, t]))));
  const allIds = () => placed.slice(1).map((c) => c.id);
  /** 套到很多接點：會蓋掉已有的不同轉場就先問；套完若有片段太短被縮短，提醒一聲 */
  const bulkSet = (ids: string[], t: Transition | undefined, label: string) => {
    const n = conflicts(placed, ids, t);
    if (n && !window.confirm(`${n} 個接點已經有自己的轉場，${t ? '套用後會被取代' : '移除後就沒有了'}。要繼續嗎？（可以按 ⌘Z 復原）`)) return false;
    setFor(ids, t);
    const trimmed = t ? trimmedCount(layoutMain(useEditor.getState().data.clips)) : 0;
    toast(`${label}${trimmed ? `；有 ${trimmed} 個接點的片段太短，轉場被縮短（看下面的總覽）` : ''}`, trimmed ? 'info' : 'success');
    return true;
  };

  const pick = (type: TransitionType | null) => {
    const t = type ? { ...current, type, duration: current?.duration ?? DEFAULT_DURATION } : undefined;
    if (target) return setFor([target.id], t);
    if (!junctions) return toast('主軌至少要有兩個片段才能加轉場', 'error');
    bulkSet(allIds(), t, type ? `已套用到全部 ${junctions} 個接點` : '已移除全部轉場');
  };

  const toggleFav = (type: TransitionType) => {
    const next = favs.includes(type) ? favs.filter((t) => t !== type) : [...favs, type];
    setFavs(next);
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
  };
  const inCategory = category === 'fav' ? favs : TRANSITION_CATEGORIES.find((c) => c.id === category)?.types;
  const shownTypes = inCategory ? TYPES.filter((t) => inCategory.includes(t.id)) : TYPES;

  const go = (step: number) => {
    const next = placed[Math.min(placed.length - 1, Math.max(1, idx + step))];
    if (next) setJunction(next.id);
  };
  const isLooping = !!target && loop && looping.current === target.id;
  const preview = () => {
    if (!target) return;
    const s = useEditor.getState();
    if (isLooping) {
      looping.current = null;
      s.setRange(null);
      if (s.playing) togglePlay();
      return;
    }
    looping.current = target.id;
    const start = Math.max(0, target.start - 1);
    s.setRange({ start, end: target.start + target.overlap + 1 });
    s.setLoop(true);
    seek(start);
    if (!s.playing) togglePlay();
  };

  const mix = (mode: 'cycle' | 'random') => {
    const pool = shownTypes.map((t) => t.id);
    if (!pool.length) return toast('還沒有收藏任何轉場，先點效果右上角的星號', 'info');
    const ids = fillOnly ? emptyOnly(placed, allIds()) : allIds();
    if (!ids.length) return toast('每個接點都已經有轉場了', 'info');
    const types = mixTypes(pool, ids.length, mode);
    const had = placed.filter((c) => c.index > 0 && ids.includes(c.id) && c.transition).length;
    if (had && !window.confirm(`${had} 個接點已經有自己的轉場，會被換掉。要繼續嗎？（可以按 ⌘Z 復原；勾「只填還沒有轉場的接點」就不會動它們）`)) return;
    commit((d) => retransition(d, new Map(ids.map((id, i) => [id, { type: types[i], duration: current?.duration ?? DEFAULT_DURATION, ease: current?.ease }]))));
    toast(`已把 ${ids.length} 個接點換成${mode === 'random' ? '隨機' : '輪流'}的轉場`, 'success');
  };

  const sceneOnly = async () => {
    setBusy('scene');
    const readers = new Map<string, Awaited<ReturnType<typeof frameSignatureReader>>>();
    try {
      const media = new Map(data.media.map((m) => [m.id, m]));
      const read = async (mediaId: string, time: number) => {
        const m = media.get(mediaId);
        if (!m?.url) return null;
        if (!readers.has(mediaId)) readers.set(mediaId, await frameSignatureReader(m));
        return readers.get(mediaId)!.at(time);
      };
      const changed: string[] = [];
      const same: string[] = [];
      let unknown = 0;
      for (let i = 1; i < placed.length; i++) {
        const a = placed[i - 1];
        const b = placed[i];
        if (media.get(a.mediaId)?.kind === 'video' && sameShot(a, b)) {
          same.push(b.id);
          continue;
        }
        const first = await read(a.mediaId, a.out - 0.1);
        const second = await read(b.mediaId, b.in + 0.1);
        if (!first || !second) unknown++;
        else (colorDistance(first, second) > sceneThreshold(sens, SCENE_CHANGE) ? changed : same).push(b.id);
      }
      const t = current ?? { type: 'fade' as const, duration: DEFAULT_DURATION };
      const name = TYPES.find((x) => x.id === t.type)!.label;
      if (changed.length || same.length) commit((d) => retransition(d, new Map([...changed.map((id) => [id, t] as const), ...same.map((id) => [id, undefined] as const)])));
      toast(`${changed.length} 個換場景的接點用「${name}」，${same.length} 個改成直接切${unknown ? `；${unknown} 個讀不到畫面沒有動` : ''}`, 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      readers.forEach((r) => r.close());
      setBusy('');
    }
  };

  /** 配樂的每分鐘拍數；沒有配樂或找不出節拍回傳 null（並提示） */
  const musicBeat = async () => {
    const music = data.audio.find((a) => audioCategoryOf(data.media.find((m) => m.id === a.mediaId)) === 'music');
    const m = data.media.find((x) => x.id === music?.mediaId);
    if (!music || !m?.url) {
      toast('先在音樂加一首配樂，才知道一拍有多長', 'info');
      return null;
    }
    let bpm = m.beat?.bpm;
    if (!bpm) {
      const { samples, sr } = await segmentOf(m.url, music.in, Math.min(music.out, music.in + 60));
      bpm = detectBeats(samples, sr, m.bpm)?.bpm;
    }
    if (!bpm) {
      toast('這首配樂找不出穩定的節拍', 'info');
      return null;
    }
    return { bpm, rate: music.speed ?? 1 };
  };
  const toBeats = async (beats: number) => {
    if (!target || !current) return;
    setBusy('beat');
    try {
      const b = await musicBeat();
      if (b) {
        const duration = beatDuration(b.bpm, beats, b.rate);
        setFor([target.id], { ...current, duration });
        toast(`配樂 ${Math.round(b.bpm)} BPM，轉場長度設為 ${duration} 秒`, 'success');
      }
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setBusy('');
  };
  const beatsForAll = async (beats: number) => {
    setBusy('beat');
    try {
      const b = await musicBeat();
      if (b) {
        const next = beatAll(placed, b.bpm, beats, b.rate);
        if (!next.size) toast('還沒有任何接點有轉場', 'info');
        else {
          commit((d) => retransition(d, next));
          const trimmed = trimmedCount(layoutMain(useEditor.getState().data.clips));
          toast(`配樂 ${Math.round(b.bpm)} BPM，${next.size} 個接點的長度改成 ${beats} 拍${trimmed ? `；有 ${trimmed} 個被縮短` : ''}`, trimmed ? 'info' : 'success');
        }
      }
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setBusy('');
  };

  const sound = target ? junctionSound(data, target.id) : undefined;
  const soundId = sounds.find((t) => t.url === data.media.find((m) => m.id === sound?.mediaId)?.url)?.id ?? '';
  const pickSound = (id: string) => {
    if (!target || !ensureUnlocked('audio-sfx')) return;
    commit((d) => setJunctionSound(d, target.id, target.start, sounds.find((t) => t.id === id) ?? null, uid));
  };

  const fade = data.edgeFade;
  const setFade = (patch: Partial<EdgeFade>, record = true) => {
    const fn = (d: ProjectData) => {
      const next = { ...d.edgeFade, ...patch };
      return { ...d, edgeFade: next.in || next.out || next.white ? next : undefined };
    };
    record ? commit(fn) : live(fn);
  };

  const chip = (active: boolean) => `rounded-xl border-2 px-2 py-1.5 text-xs font-bold transition ${active ? 'border-brand bg-brand-soft/60 text-brand' : 'border-line text-ink-soft hover:border-ink-mute/40'}`;
  const head = 'text-xs font-extrabold text-ink-soft';
  const hint = 'mt-1 text-[11px] leading-relaxed text-ink-mute';

  return (
    <div className="p-4">
      <h2 className="text-sm font-extrabold">轉場</h2>
      <p className="mt-1 text-xs text-ink-mute">讓兩個片段之間的切換更順。轉場時前後兩段會重疊播放，後面的字幕、貼紙、疊加和音訊會跟著往前（鎖定的軌道不動）。</p>

      <LockedBanner track="main" />

      <div className="mt-3 rounded-2xl bg-sunken/70 p-3 text-xs">
        {target ? (
          <>
            <div className="flex items-center gap-1">
              <button className="rounded-lg p-1 hover:bg-surface disabled:opacity-30" aria-label="上一個接點" disabled={idx <= 1} onClick={() => go(-1)}>
                <ChevronLeft className="size-4" />
              </button>
              <span className="flex-1 text-center font-bold">
                片段 {idx} → 片段 {idx + 1}
              </span>
              <button className="rounded-lg p-1 hover:bg-surface disabled:opacity-30" aria-label="下一個接點" disabled={idx >= junctions} onClick={() => go(1)}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <button className={`flex flex-1 items-center justify-center gap-1.5 ${chip(isLooping)}`} aria-pressed={isLooping} onClick={preview}>
                {isLooping ? <Square className="size-3.5" /> : <Repeat className="size-3.5" />} {isLooping ? '停止試看' : '試看這個接點'}
              </button>
              <button className="px-2 font-semibold text-ink-mute hover:text-ink" onClick={() => setJunction(null)}>
                取消選取
              </button>
            </div>
          </>
        ) : (
          <div className="flex gap-2 text-ink-soft">
            <MousePointerClick className="size-4 shrink-0 text-brand" />
            <span>
              點時間軸主軌上兩個片段之間的 <b className="text-brand">◇</b> 來選擇接點。
              {junctions > 0 && (
                <>
                  沒有選擇時，點下方效果會套用到全部 {junctions} 個接點。
                  <button className="ml-1 font-bold text-brand" onClick={() => go(1)}>
                    逐一調整
                  </button>
                </>
              )}
            </span>
          </div>
        )}
      </div>

      <fieldset disabled={locked} className={locked ? 'pointer-events-none opacity-50' : ''}>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[{ id: 'all', label: '全部' }, { id: 'fav', label: `收藏${favs.length ? ` ${favs.length}` : ''}` }, ...TRANSITION_CATEGORIES].map((c) => (
            <button key={c.id} className={chip(category === c.id)} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <Tile label="無" active={!!target && !current} onClick={() => pick(null)} />
          {shownTypes.map((t) => (
            <div key={t.id} className="relative">
              <Tile label={t.label} anim={t.anim} flash={t.flash} active={current?.type === t.id} onClick={() => pick(t.id)} />
              <button
                className="absolute top-1 right-1 rounded-md bg-surface/80 p-0.5"
                aria-label={`${favs.includes(t.id) ? '取消收藏' : '收藏'}${t.label}`}
                aria-pressed={favs.includes(t.id)}
                onClick={() => toggleFav(t.id)}
              >
                <Star className={`size-3 ${favs.includes(t.id) ? 'fill-amber-400 text-amber-500' : 'text-ink-mute'}`} />
              </button>
            </div>
          ))}
        </div>
        {category === 'fav' && !favs.length && <p className={hint}>點效果右上角的星號就會收進這裡。</p>}

        {target && current && (
          <div className="mt-5 space-y-3 border-t border-line pt-4">
            <Slider
              label="轉場長度"
              value={current.duration}
              min={MIN_TRANSITION}
              max={MAX_TRANSITION}
              step={0.05}
              format={(v) => `${v.toFixed(2)} 秒`}
              onStart={() => {
                checkpoint();
                dragBase.current = useEditor.getState().data;
              }}
              onChange={(v) => live((d) => retransition(dragBase.current ?? d, new Map([[target.id, { ...current, duration: v }]])))}
            />
            {target.overlap + 0.01 < current.duration && (
              <p className="text-[11px] text-ink-mute">片段太短，實際轉場長度為 {target.overlap.toFixed(1)} 秒（最多佔片段的一半）。</p>
            )}
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-xs font-bold">跟配樂節拍</span>
              {([[0.5, '半拍'], [1, '一拍'], [2, '兩拍']] as const).map(([n, label]) => (
                <button key={n} className={`flex-1 ${chip(false)}`} disabled={!!busy} onClick={() => void toBeats(n)}>
                  {label}
                </button>
              ))}
            </div>
            <div>
              <div className="text-xs font-bold">速度</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {(Object.keys(EASE_LABELS) as TransitionEase[]).map((k) => (
                  <button key={k} className={chip((current.ease ?? 'smooth') === k)} aria-pressed={(current.ease ?? 'smooth') === k} onClick={() => setFor([target.id], { ...current, ease: k === 'smooth' ? undefined : k })}>
                    {EASE_LABELS[k]}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <span className="shrink-0">這個接點的音效</span>
              <select className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 py-1.5 text-ink" value={soundId} onChange={(e) => pickSound(e.target.value)}>
                <option value="">不加</option>
                {sounds.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="secondary" size="sm" className="w-full" onClick={() => bulkSet(allIds(), current, `已套用到全部 ${junctions} 個接點`)}>
              把這個轉場套用到全部接點
            </Button>
          </div>
        )}

        {junctions > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <div className={head}>一次處理全部接點</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => mix('random')}>
                隨機混搭
              </Button>
              <Button variant="secondary" size="sm" onClick={() => mix('cycle')}>
                輪流套用
              </Button>
            </div>
            <label className="mt-2 flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" data-testid="fill-only" checked={fillOnly} onChange={(e) => setFillOnly(e.target.checked)} />
              只填還沒有轉場的接點
            </label>
            <p className={hint}>從上面目前顯示的這一類挑（選「收藏」就只用收藏的）。再按一次隨機會重抽。</p>
            <Button variant="secondary" size="sm" className="mt-2 w-full" disabled={!!busy} onClick={() => void sceneOnly()}>
              {busy === 'scene' && <Loader2 className="size-3.5 animate-spin" />} 只在換場景的地方加
            </Button>
            <div className="mt-2">
              <Slider label="換場景的靈敏度" value={sens} min={0} max={100} format={(v) => `${v}（顏色差門檻 ${sceneThreshold(v, SCENE_CHANGE)}）`} onChange={setSens} />
            </div>
            <p className={hint}>比較接點前後的畫面顏色：差很多才加轉場，其他改成直接切。越靈敏，越小的變化也算換場景。只看顏色，可能判斷錯，可按復原。</p>
            <div className="mt-3 flex items-center gap-1.5">
              <span className="shrink-0 text-xs font-bold">全部對拍</span>
              {([[0.5, '半拍'], [1, '一拍'], [2, '兩拍']] as const).map(([n, label]) => (
                <button key={n} className={`flex-1 ${chip(false)}`} data-testid={`beats-all-${n}`} disabled={!!busy} onClick={() => void beatsForAll(n)}>
                  {label}
                </button>
              ))}
            </div>
            <p className={hint}>把全部「已有轉場」的接點長度改成配樂的幾拍，效果與速度不動。</p>
            <SoundForAll
              sounds={sounds}
              onApply={(id, only) => {
                if (!ensureUnlocked('audio-sfx')) return;
                const track = sounds.find((t) => t.id === id) ?? null;
                commit((d) => soundAll(d, layoutMain(d.clips), track, uid, only));
                toast(track ? `已幫${only ? '有轉場的' : '全部'}接點加上「${track.title}」` : '已拿掉全部接點音效', 'success');
              }}
            />
            {placed.some((c) => c.index > 0 && c.transition) && (
              <button className="mt-2 w-full rounded-xl py-2 text-xs font-bold text-red-600 hover:bg-red-50" onClick={() => setFor(allIds(), undefined)}>
                移除全部轉場
              </button>
            )}
          </div>
        )}
        <MyTransitions
          current={current}
          soundId={soundId}
          labels={LABELS}
          onApply={(p, scope) => {
            const t = presetTransition(p);
            if (scope === 'one') {
              if (!target) return toast('先在時間軸選一個接點', 'info');
              setFor([target.id], t);
            } else if (!bulkSet(allIds(), t, `已套用「${p.name}」到全部 ${junctions} 個接點`)) return;
            const track = p.soundId ? sounds.find((s) => s.id === p.soundId) ?? null : null;
            // 預設沒存音效就不動接點原有的音效
            if (!p.soundId) return;
            if (!track) toast('這個預設的音效已經不在音效庫了，只套用了轉場', 'info');
            else if (ensureUnlocked('audio-sfx')) {
              if (scope === 'all') commit((d) => soundAll(d, layoutMain(d.clips), track, uid, true));
              else commit((d) => setJunctionSound(d, target!.id, target!.start, track, uid));
            }
          }}
        />

        <JunctionOverview placed={placed} labels={LABELS} select={(id) => (setJunction(id), seek(Math.max(0, (placed.find((c) => c.id === id)?.start ?? 0) - 0.5)))} />
      </fieldset>

      <div className="mt-5 border-t border-line pt-4">
        <div className={head}>片頭淡入、片尾淡出</div>
        <p className={hint}>整支影片從黑色或白色淡入、淡出，聲音一起。</p>
        <div className="mt-2 space-y-2">
          {([['in', '片頭淡入'], ['out', '片尾淡出']] as const).map(([k, label]) => (
            <Slider key={k} label={label} value={fade?.[k] ?? 0} min={0} max={MAX_EDGE_FADE} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '關')} onStart={checkpoint} onChange={(v) => setFade({ [k]: v || undefined }, false)} />
          ))}
          <div className="grid grid-cols-2 gap-2">
            {([[false, '黑色'], [true, '白色']] as const).map(([white, label]) => (
              <button key={label} className={chip(!!fade?.white === white)} aria-pressed={!!fade?.white === white} onClick={() => setFade({ white: white || undefined })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, anim, flash, active, onClick }: { label: string; anim?: string; flash?: 'white' | 'black'; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} data-active={active} className="tr-tile group block w-full text-center">
      <div className={`relative aspect-[4/3] overflow-hidden rounded-xl border-2 transition ${active ? 'border-brand' : 'border-transparent group-hover:border-brand/40'}`}>
        <div className="absolute inset-0 bg-[linear-gradient(135deg,#c9d4ff,#a99dff)]" />
        {anim ? (
          <>
            <div className="tr-b absolute inset-0 bg-[linear-gradient(135deg,#ffd9cb,#ff9a7a)]" style={{ animationName: anim }} />
            {flash && <div className="tr-flash absolute inset-0" style={{ animationName: 'tr-flash', background: flash === 'white' ? '#fff' : '#1f1d2b' }} />}
          </>
        ) : (
          <div className="absolute inset-0 grid place-items-center text-lg font-black text-white/90">∅</div>
        )}
      </div>
      <div className={`mt-1 text-[11px] font-bold ${active ? 'text-brand' : 'text-ink-soft'}`}>{label}</div>
    </button>
  );
}
