import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Search, Star } from 'lucide-react';
import { StylePreview } from '../../components/StylePreview';
import { TEMPLATE_CATEGORIES, TUNE_LABELS, isTuned, type Tune, type TuneLevel, type TemplateFilter } from '../../lib/templateTools';
import type { SmartTemplate } from '../../lib/templates';
import type { LibraryTrack } from '../../lib/types';

const KEYS = { fav: 'silhouette.templateFav', recent: 'silhouette.templateRecent' } as const;
export const loadIds = (k: keyof typeof KEYS): unknown => {
  try {
    return JSON.parse(localStorage.getItem(KEYS[k]) ?? '[]');
  } catch {
    return [];
  }
};
export const saveIds = (k: keyof typeof KEYS, ids: string[]) => {
  try {
    localStorage.setItem(KEYS[k], JSON.stringify(ids));
  } catch {
    /* 存不了就算了，這次照用 */
  }
};

/** 搜尋框與分類標籤（全部、收藏、最近用過、各分類） */
export function TemplateFinder({ value, onChange, favCount, recentCount }: { value: TemplateFilter; onChange: (f: TemplateFilter) => void; favCount: number; recentCount: number }) {
  const chips: { id: TemplateFilter['category']; label: string }[] = [
    { id: 'all', label: '全部' },
    { id: 'fav', label: `收藏 ${favCount}` },
    { id: 'recent', label: `最近用過 ${recentCount}` },
    ...TEMPLATE_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
  ];
  return (
    <div className="mt-3 space-y-2" data-testid="template-finder">
      <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
        <Search className="size-3.5 shrink-0 text-ink-mute" />
        <input aria-label="搜尋模板" data-testid="template-search" className="min-w-0 flex-1 bg-transparent text-xs outline-none" placeholder="搜尋模板名稱、風格" value={value.query} onChange={(e) => onChange({ ...value, query: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="模板分類">
        {chips.map((c) => (
          <button key={c.id} type="button" aria-pressed={value.category === c.id} data-testid={`template-cat-${c.id}`} onClick={() => onChange({ ...value, category: c.id })} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${value.category === c.id ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-soft hover:text-ink'}`}>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FavStar({ on, name, onToggle }: { on: boolean; name: string; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} aria-label={on ? `取消收藏「${name}」` : `收藏「${name}」`} className="absolute top-1.5 left-1.5 z-20 grid size-6 place-items-center rounded-full bg-white/80 shadow-sm" data-testid={`template-fav-${name}`}>
      <Star className={`size-3.5 ${on ? 'fill-amber-400 text-amber-500' : 'text-ink-mute'}`} />
    </button>
  );
}

/** 套用前預覽：用你自己的字幕文字，看這個模板的字幕與花字長什麼樣（只是預覽，不會改專案） */
export function SampleLook({ tpl, caption, flower }: { tpl: SmartTemplate; caption: string; flower: string }) {
  return (
    <div className="mt-3 rounded-2xl p-3" style={{ background: tpl.swatch }} data-testid="sample-look">
      <div className="mb-1 text-[10px] font-bold text-white/80">套用後的樣子（用你的字幕）</div>
      <div className="grid place-items-center gap-1.5 py-1">
        <StylePreview style={tpl.flower} text={flower} size={18} />
        <StylePreview style={tpl.caption} text={caption} size={12} />
      </div>
    </div>
  );
}

/** 配樂試聽：只放前 8 秒 */
export function Audition({ track }: { track: LibraryTrack | undefined }) {
  const el = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(false);
    el.current?.pause();
  }, [track?.id]);
  if (!track) return null;
  const toggle = () => {
    const a = el.current!;
    if (on) {
      a.pause();
      setOn(false);
      return;
    }
    a.currentTime = 0;
    void a.play().then(() => setOn(true)).catch(() => setOn(false));
    window.setTimeout(() => (a.pause(), setOn(false)), 8000);
  };
  return (
    <>
      <audio ref={el} src={track.url} preload="none" onEnded={() => setOn(false)} />
      <button type="button" onClick={toggle} aria-label={on ? '停止試聽' : `試聽「${track.title}」`} data-testid="audition" className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-white">
        {on ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </button>
    </>
  );
}

/** 套用強度與微調：輕／標準／重，加上花字數量、配樂音量、換配樂 */
export function TuneBox({ tune, onChange, library, defaultMusic }: { tune: Tune; onChange: (t: Tune) => void; library: LibraryTrack[]; defaultMusic: string | undefined }) {
  const sel = 'h-8 rounded-lg border border-line bg-surface px-1.5 text-xs outline-none';
  const musicId = tune.music ?? defaultMusic;
  return (
    <div className="mt-3 rounded-xl border border-line p-3" data-testid="tune-box">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold">套用強度</span>
        {isTuned(tune) && <button type="button" className="text-[11px] font-bold text-brand hover:underline" onClick={() => onChange({ level: 'normal' })} data-testid="tune-reset">恢復模板原樣</button>}
      </div>
      <div className="mt-1.5 flex overflow-hidden rounded-lg bg-sunken" role="group" aria-label="套用強度">
        {(['light', 'normal', 'heavy'] as TuneLevel[]).map((l) => (
          <button key={l} type="button" aria-pressed={tune.level === l} data-testid={`tune-${l}`} onClick={() => onChange({ ...tune, level: l })} className={`flex-1 py-1.5 text-xs font-bold transition ${tune.level === l ? 'bg-brand text-white' : 'text-ink-soft hover:text-ink'}`}>
            {TUNE_LABELS[l]}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">輕：花字減半、不加貼紙、少音效、特寫轉場放輕。重：花字更多、加貼紙、特寫轉場更頻繁。</p>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-ink-soft">
        <label className="space-y-1">
          <span className="font-bold">花字數量</span>
          <select aria-label="花字數量" data-testid="tune-flowers" className={`${sel} w-full`} value={tune.flowerMax ?? ''} onChange={(e) => onChange({ ...tune, flowerMax: e.target.value === '' ? undefined : Number(e.target.value) })}>
            <option value="">依模板</option>
            <option value="0">不要花字</option>
            {[1, 2, 3, 5, 8].map((n) => <option key={n} value={n}>最多 {n} 個</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-bold">配樂音量</span>
          <select aria-label="配樂音量" data-testid="tune-volume" className={`${sel} w-full`} value={tune.musicVolume ?? ''} onChange={(e) => onChange({ ...tune, musicVolume: e.target.value === '' ? undefined : Number(e.target.value) })}>
            <option value="">依模板</option>
            <option value="0.12">很小聲</option>
            <option value="0.25">小聲</option>
            <option value="0.4">中等</option>
            <option value="0.6">大聲</option>
          </select>
        </label>
      </div>
      {library.length > 0 && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-soft">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="font-bold">配樂（可試聽與更換）</span>
            <select aria-label="換配樂" data-testid="tune-music" className={`${sel} w-full`} value={tune.music ?? ''} onChange={(e) => onChange({ ...tune, music: e.target.value || undefined })}>
              <option value="">依模板{defaultMusic ? `：${library.find((t) => t.id === defaultMusic)?.title ?? ''}` : ''}</option>
              {library.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </label>
          <div className="pt-4"><Audition track={library.find((t) => t.id === musicId)} /></div>
        </div>
      )}
    </div>
  );
}
