import { meterName } from '../lib/meter';
import { remapSpans } from '../lib/captionSpans';
import { SpanTools } from './SpanTools';
import { FADE_SHAPES } from '../lib/fade';
import { useState, type ReactNode } from 'react';
import { captionLineCount, DEFAULT_HIGHLIGHT } from '../lib/engine';
import { captionWords } from '../lib/captions';
import { ArrowDown, ArrowUp, AudioLines, Copy, Crop, Film, Layers, Loader2, MousePointerClick, RotateCcw, Smile, Trash2, Type } from 'lucide-react';
import { stickerDef, stickerUrl } from '../lib/stickers';
import { uid } from '../lib/format';
import { suggestReframeX } from '../lib/reframe';
import { SPLIT_PRESETS, splitAll, splitCount, splitRegions } from '../lib/splitLayout';
import { aspectSize, clearCaptionStyleDefault, clipLength, hasCaptionStyleDefault, saveCaptionStyleDefault, DEFAULT_OVERLAY_TRANSFORM, DEFAULT_TRANSFORM, layoutMain, overlayEnd, overlayLaneCount, placeOverlayLane, removeItems, removeMainClip, transformOf } from '../lib/timeline';
import { formatTime } from '../lib/format';
import type { Aspect, CaptionAnimation, CaptionShadow, CaptionStyle, ClipMotion, ClipTransform, OverlayClip, ProjectData, StickerAnimation, StickerItem } from '../lib/types';
import { Button, useToast } from '../components/ui';
import { colorAlpha, ColorPicker, withAlpha } from '../components/ColorPicker';
import { AudioExtras } from './AudioExtras';
import { VocalsSection } from './VocalsSection';
import { DetachAudio, FlipButtons } from './ClipTools';
import { cropRect } from '../lib/pose';
import { ReplaceSection, StabilizeSection, MaskSection, BlendSection, ChromaSection, CropSection, CutoutSection, OverlayFrameSection, CurveControls, KeyframeSection, ReverseButton } from './AdvancedClip';
import { screenEffectName } from '../lib/screenFx';
import { shapeName } from '../lib/shapes';
import { ShapeFields } from './ShapeControls';
import { FontSelect } from './FontSelect';
import { AnimationSection } from './AnimationSection';
import { VoiceEffectPicker } from './VoiceEffectPicker';
import { VolumeEnvelope } from './VolumeEnvelope';
import { CompSection, EqSection, ToneSection } from './EqSection';
import { TrackSection } from './TrackSection';
import { MarkerInspector } from './MarkerInspector';
import { VIZ_MAX, VIZ_MIN, VIZ_STYLES } from '../lib/visualizer';
import { ensureUnlocked } from './locks';
import { renameGroup, scaleSpeed, wholeRun } from '../lib/clipGroup';
import { groupSelection, ungroupSelection } from './groupActions';
import { DEFAULT_CLIP_FILTER, FILTER_PRESETS, type FilterId } from '../lib/filters';
import { applyTimelapse, clearTimelapse, lapseBlocked, LAPSES } from '../lib/timelapse';
import { useClipTabs } from './ClipTabs';
import { useEditor } from './store';
import { TranslationField } from './TranslationField';
import { StickerLook, StickerMulti } from './StickerExtras';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const MOTIONS: { id: ClipMotion; label: string }[] = [
  { id: 'none', label: '無' },
  { id: 'zoomIn', label: '慢慢放大' },
  { id: 'zoomOut', label: '慢慢縮小' },
  { id: 'punch', label: '特寫推近' },
  { id: 'shake', label: '震動' },
];
export const CAPTION_COLORS = ['#ffffff', '#ffe14a', '#ff7a59', '#7cf0c4', '#a9a2ff', '#1f1d2b'];
const FONTS = [
  { id: 'Noto Sans TC', label: '思源黑體' },
  { id: 'Noto Serif TC', label: '思源宋體' },
  { id: 'Chiron Hei HK', label: '港風黑體' },
  { id: 'Chiron Sung HK', label: '港風宋體' },
  { id: 'Noto Sans HK', label: '思源黑體（港）' },
  { id: 'Plus Jakarta Sans', label: 'Jakarta（英文）' },
];
const ANIMS: { id: CaptionAnimation; label: string }[] = [
  { id: 'none', label: '無' },
  { id: 'fade', label: '淡入' },
  { id: 'pop', label: '彈出' },
  { id: 'slide', label: '上滑' },
  { id: 'typewriter', label: '打字機' },
  { id: 'karaoke', label: '卡拉 OK' },
];

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="border-b border-line px-4 py-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-extrabold tracking-wide text-ink-soft">{title}</h3>
        {aside}
      </div>
      {children}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, format, onChange, onStart }: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void; onStart?: () => void }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-xs font-semibold text-ink-soft">
        <span>{label}</span>
        <span className="tabular-nums text-ink">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onPointerDown={onStart} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** 字幕進場動畫選項：卡片有實際播放的小動畫預覽（滑過或選中才播放），選的時候看得出效果長怎樣 */
const ANIM_PREVIEW: Partial<Record<CaptionAnimation, string>> = { fade: 'cap-fade', pop: 'cap-pop', slide: 'cap-slide', typewriter: 'cap-sweep' };

const OUT_ANIMS = [
  { id: 'none', label: '無' },
  { id: 'fade', label: '淡出' },
  { id: 'pop', label: '縮小' },
  { id: 'slide', label: '滑出' },
] as const;
export function AnimationPicker({ value, onChange }: { value: CaptionAnimation; onChange: (v: CaptionAnimation) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {ANIMS.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)} data-active={value === o.id} className="cap-tile group text-center">
          <div className={`relative flex h-11 items-center justify-center overflow-hidden rounded-lg border-2 bg-sunken transition ${value === o.id ? 'border-brand' : 'border-transparent group-hover:border-brand/40'}`}>
            {o.id === 'karaoke' ? (
              <span className="relative text-[13px] font-black">
                <span className="text-ink">字幕</span>
                <span className="cap-sweep absolute inset-0 text-brand" style={{ animationName: 'cap-sweep' }}>
                  字幕
                </span>
              </span>
            ) : (
              <span className="cap-b text-[13px] font-black text-ink" style={ANIM_PREVIEW[o.id] ? { animationName: ANIM_PREVIEW[o.id] } : undefined}>
                字幕
              </span>
            )}
          </div>
          <div className={`mt-1 text-[11px] font-bold ${value === o.id ? 'text-brand' : 'text-ink-soft'}`}>{o.label}</div>
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string | number>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.id)}
          onClick={() => onChange(o.id)}
          className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${value === o.id ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 把目前字幕樣式存成「之後新增、自動產生字幕」的預設，存在這台瀏覽器 */
function StyleDefaultButtons({ style }: { style: CaptionStyle }) {
  const toast = useToast();
  const [has, setHas] = useState(hasCaptionStyleDefault);
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" onClick={() => (saveCaptionStyleDefault(style), setHas(true), toast('已存成預設：之後新增、自動產生的字幕都用這個樣式', 'success'))}>
          存成預設樣式
        </Button>
        <Button variant="secondary" size="sm" disabled={!has} onClick={() => (clearCaptionStyleDefault(), setHas(false), toast('已還原成內建預設樣式', 'success'))}>
          還原預設
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-ink-mute">預設樣式存在這台瀏覽器，新增字幕和 AI 自動字幕都會用它。</p>
    </>
  );
}

export function Inspector({ seek }: { seek: (t: number) => void }) {
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selected);
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const toast = useToast();
  const { commit, live, checkpoint, select } = useEditor.getState();
  const clipTabs = useClipTabs(data.media.find((x) => x.id === data.clips.find((c) => c.id === selection?.id)?.mediaId)?.kind === 'video');

  if (selected.length > 1) return <MultiInspector />;

  if (!selection)
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div>
          <MousePointerClick className="mx-auto size-8 text-ink-mute/60" />
          <p className="mt-3 text-sm font-semibold text-ink-soft">在時間軸點選片段或字幕</p>
          <p className="mt-1 text-xs text-ink-mute">就能在這裡調整屬性</p>
        </div>
      </div>
    );

  if (selection.type === 'clip') {
    const clip = layoutMain(data.clips).find((c) => c.id === selection.id);
    if (!clip) return null;
    const m = data.media.find((x) => x.id === clip.mediaId);
    const update = (patch: Partial<typeof clip>) => live((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)) }));
    // 目前播放頭位置的疊加片段，層數低的先；第 1 個放第二格，依序往後
    const overlaysNow = data.overlays.filter((o) => time >= o.start && time < overlayEnd(o)).sort((a, b) => a.lane - b.lane);
    const applySplit = (preset: (typeof SPLIT_PRESETS)[number]) => {
      const need = splitCount(preset) - 1;
      if (!overlaysNow.length) return toast('請先把另一個素材疊加到畫面上，才能套用分割畫面版型', 'info');
      if (overlaysNow.length < need) return toast(`「${preset.name}」需要 ${need} 個疊加素材，目前播放頭位置只有 ${overlaysNow.length} 個，請再疊加 ${need - overlaysNow.length} 個`, 'info');
      const used = overlaysNow.slice(0, need);
      const sizeOf = (mediaId: string) => {
        const x = data.media.find((k) => k.id === mediaId);
        return { w: x?.width ?? 0, h: x?.height ?? 0 };
      };
      const transforms = splitAll(preset, data.aspect, [sizeOf(clip.mediaId), ...used.map((o) => sizeOf(o.mediaId))]);
      const byOverlay = new Map(used.map((o, k) => [o.id, transforms[k + 1]]));
      commit((d) => ({
        ...d,
        clips: d.clips.map((c) => (c.id === clip.id ? { ...c, transform: transforms[0] } : c)),
        overlays: d.overlays.map((o) => (byOverlay.has(o.id) ? { ...o, transform: byOverlay.get(o.id) } : o)),
      }));
      toast(`已套用「${preset.name}」`, 'success');
    };
    return (
      <div>
        <Section title="影片片段">
          <div className="truncate text-sm font-bold">{m?.name}</div>
          <div className="mt-1 text-xs text-ink-mute">
            時間軸 {formatTime(clip.start, true)} – {formatTime(clip.end, true)}
            {m?.kind === 'video' && ` ・ 來源 ${formatTime(clip.in, true)} – ${formatTime(clip.out, true)}`}
          </div>
        </Section>
        {clipTabs.bar}
        {clipTabs.tab === 'frame' && (
          <>
            <FrameSection clipId={clip.id} />
            <CropSection kind="clip" id={clip.id} />
            <MaskSection kind="clip" id={clip.id} />
            <StabilizeSection kind="clip" id={clip.id} />
            <ReplaceSection kind="clip" id={clip.id} />
            {m?.kind === 'image' && (
              <Section title="顯示時間">
                <Slider label="長度" value={clip.out} min={0.5} max={30} step={0.1} format={(v) => `${v.toFixed(1)} 秒`} onStart={checkpoint} onChange={(v) => update({ out: v })} />
              </Section>
            )}
            <Section title="分割畫面版型">
              <div className="grid grid-cols-2 gap-1.5">
                {SPLIT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => applySplit(p)}
                    className="flex items-center gap-2 rounded-xl border-2 border-line px-2 py-1.5 text-left text-xs font-bold text-ink-soft transition hover:border-brand/40 hover:text-brand"
                  >
                    <SplitThumb preset={p} aspect={data.aspect} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">
                {overlaysNow.length ? `目前播放頭位置有 ${overlaysNow.length} 個疊加片段。主軌片段放第一格，疊加片段依層數由低到高放後面的格子；三分、四宮格要疊加 2～3 個素材。` : '目前播放頭沒有疊加片段，請先疊加素材再套用（三分、四宮格要疊加 2～3 個）。'}
              </p>
            </Section>
          </>
        )}
        {clipTabs.tab === 'cutout' && (
          <>
            <CutoutSection kind="clip" id={clip.id} />
            <ChromaSection kind="clip" id={clip.id} />
          </>
        )}
        {clipTabs.tab === 'speed' && m?.kind === 'video' && (
          <>
            <Section title="變速">
              <Chips options={SPEEDS.map((s) => ({ id: s, label: `${s}x` }))} value={clip.speed} onChange={(speed) => commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, speed } : c)) }))} />
              <div className="mt-3">
                <div className="mb-1 text-xs font-semibold text-ink-soft">縮時（快轉並靜音）</div>
                <div className="flex gap-1.5">
                  {LAPSES.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={clip.timelapse !== undefined && clip.speed === n}
                      onClick={() => {
                        const why = lapseBlocked(clip, n);
                        if (why) return toast(why, 'info');
                        if (!ensureUnlocked('main')) return;
                        commit((d) => applyTimelapse(d, clip.id, n));
                      }}
                      className={`flex-1 rounded-xl border-2 py-1.5 text-xs font-bold transition ${clip.timelapse !== undefined && clip.speed === n ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-soft hover:border-brand/40'}`}
                    >
                      {n} 倍
                    </button>
                  ))}
                  {clip.timelapse && (
                    <button type="button" onClick={() => ensureUnlocked('main') && commit((d) => clearTimelapse(d, clip.id))} className="rounded-xl border-2 border-line px-3 py-1.5 text-xs font-bold text-ink-soft hover:border-brand/40">
                      還原
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-mute">縮時會讓片段變短並靜音，還原會回到原速和原音量。畫面不做補幀混合，快動作會比較跳。</p>
              </div>
              <CurveControls clip={clip} />
              <ReverseButton key={clip.id} clip={clip} media={m} />
            </Section>
          </>
        )}
        {clipTabs.tab === 'sound' && m?.kind === 'video' && (
          <>
            <Section title="音量">
              <Slider label="原音音量" value={Math.round(clip.volume * 100)} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => update({ volume: v / 100 })} />
              <VoiceEffectPicker value={clip.voice} onChange={(voice) => commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, voice } : c)) }))} />
              <DetachAudio key={clip.id} clip={clip} media={m} />
            </Section>
            <VolumeEnvelope kind="clip" id={clip.id} />
            <EqSection kind="clip" id={clip.id} />
            <CompSection kind="clip" id={clip.id} />
            <ToneSection kind="clip" id={clip.id} />
            <VocalsSection key={clip.id} clip={clip} media={m} />
          </>
        )}
        {clipTabs.tab === 'motion' && (
          <>
            <AnimationSection kind="clip" id={clip.id} />
            <KeyframeSection kind="clip" id={clip.id} seek={seek} />
            <Section title="動態效果">
              <Chips
                options={MOTIONS}
                value={clip.motion ?? 'none'}
                onChange={(motion) => commit((d) => ({ ...d, clips: d.clips.map((c) => (c.id === clip.id ? { ...c, motion: motion === 'none' ? undefined : motion } : c)) }))}
              />
              <p className="mt-2 text-[11px] text-ink-mute">播放這段時的運鏡，「AI 自動剪輯」也會自動設定。</p>
            </Section>
          </>
        )}
        <div className="p-4">
          <Button variant="danger" className="w-full" onClick={() => (commit((d) => removeMainClip(d, clip.id)), select(null))}>
            <Trash2 className="size-4" /> 刪除片段
          </Button>
        </div>
      </div>
    );
  }

  if (selection.type === 'sticker') return <StickerInspector id={selection.id} />;
  if (selection.type === 'overlay') return <OverlayInspector id={selection.id} seek={seek} />;

  if (selection.type === 'audio') {
    const a = data.audio.find((x) => x.id === selection.id);
    if (!a) return null;
    const m = data.media.find((x) => x.id === a.mediaId);
    return (
      <div>
        <Section title={m?.origin === 'tts' ? '朗讀配音' : m?.origin === 'library' ? '音樂庫' : '音訊'}>
          <div className="truncate text-sm font-bold">{m?.name}</div>
          <div className="mt-1 text-xs text-ink-mute">
            {formatTime(a.start, true)} – {formatTime(a.start + clipLength(a), true)}
          </div>
        </Section>
        <Section title="速度">
          <Chips
            options={SPEEDS.map((s) => ({ id: s, label: `${s}x` }))}
            value={a.speed ?? 1}
            onChange={(speed) => commit((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, speed } : x)) }))}
          />
        </Section>
        <Section title="音量">
          <Slider label="音量" value={Math.round(a.volume * 100)} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => live((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, volume: v / 100 } : x)) }))} />
          <VoiceEffectPicker value={a.voice} onChange={(voice) => commit((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, voice } : x)) }))} />
        </Section>
        <VolumeEnvelope kind="audio" id={a.id} />
        <EqSection kind="audio" id={a.id} />
        <CompSection kind="audio" id={a.id} />
        <ToneSection kind="audio" id={a.id} />
        <AudioExtras key={a.id} clip={a} media={m} />
        <Section title="淡入淡出">
          <div className="space-y-3">
            <Slider label="淡入" value={a.fadeIn ?? 0} min={0} max={Math.min(5, clipLength(a) / 2)} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '無')} onStart={checkpoint} onChange={(v) => live((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, fadeIn: v } : x)) }))} />
            <Slider label="淡出" value={a.fadeOut ?? 0} min={0} max={Math.min(5, clipLength(a) / 2)} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '無')} onStart={checkpoint} onChange={(v) => live((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, fadeOut: v } : x)) }))} />
            {(a.fadeIn || a.fadeOut) && (
              <div data-testid="fade-shape">
                <div className="mb-1 text-xs font-bold text-ink-soft">淡變曲線</div>
                <Chips options={FADE_SHAPES.map((s) => ({ id: s.id, label: s.label }))} value={a.fadeShape ?? 'linear'} onChange={(id) => commit((d) => ({ ...d, audio: d.audio.map((x) => (x.id === a.id ? { ...x, fadeShape: id === 'linear' ? undefined : id } : x)) }))} />
                <p className="mt-1 text-[11px] text-ink-mute">{FADE_SHAPES.find((s) => s.id === (a.fadeShape ?? 'linear'))?.hint}</p>
              </div>
            )}
          </div>
        </Section>
        <div className="p-4">
          <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, audio: d.audio.filter((x) => x.id !== a.id) })), select(null))}>
            <Trash2 className="size-4" /> 刪除音訊
          </Button>
        </div>
      </div>
    );
  }

  if (selection.type === 'marker') return <MarkerInspector id={selection.id} />;

  const c = data.captions.find((x) => x.id === selection.id);
  if (!c) return null;
  const setText = (text: string) => live((d) => ({ ...d, captions: d.captions.map((x) => (x.id === c.id ? { ...x, text, spans: remapSpans(x.spans, x.text, text) } : x)) }));
  const setStyle = (patch: Partial<CaptionStyle>, record = true) => {
    const fn = (d: typeof data) => ({ ...d, captions: d.captions.map((x) => (x.id === c.id ? { ...x, style: { ...x.style, ...patch } } : x)) });
    record ? commit(fn) : live(fn);
  };
  const s = c.style;
  // 行距設定只有這句實際會顯示兩行以上時才有意義：手動換行或單純文字太長自動換行都算
  const { width: capW, height: capH } = aspectSize(data.aspect, 1080);
  const wrapsToTwoLines = captionLineCount(c, capW, capH) >= 2;
  return (
    <div>
      <Section title="字幕內容" aside={<span className="text-[11px] text-ink-mute">{formatTime(c.start, true)} – {formatTime(c.end, true)}</span>}>
        <textarea
          className="h-20 w-full resize-none rounded-xl border border-line bg-surface p-2.5 text-sm outline-none focus:border-brand"
          data-testid="caption-text"
          value={c.text}
          onFocus={checkpoint}
          onChange={(e) => setText(e.target.value)}
        />
        <SpanTools caption={c} />
        <TranslationField caption={c} />
      </Section>
      <AnimationSection kind="caption" id={c.id} />
      <Section title="字型">
        <FontSelect builtIn={FONTS} value={s.font} onChange={(font) => setStyle({ font })} />
        <div className="mt-3 space-y-3">
          <Slider label="大小" value={s.size} min={28} max={140} onStart={checkpoint} onChange={(v) => setStyle({ size: v }, false)} />
          {wrapsToTwoLines && (
            <Slider
              label="行間距"
              value={Math.round((s.lineHeight ?? 1.28) * 100)}
              min={80}
              max={200}
              format={(v) => `${v}%`}
              onStart={checkpoint}
              onChange={(v) => setStyle({ lineHeight: v / 100 }, false)}
            />
          )}
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
            <input type="checkbox" checked={s.bold} onChange={(e) => setStyle({ bold: e.target.checked })} className="accent-brand" /> 粗體
          </label>
        </div>
      </Section>
      <Section title="顏色">
        <div className="space-y-3">
          <ColorRow label="文字" value={s.color} onStart={checkpoint} onChange={(color, rec) => setStyle({ color }, rec)} />
          <ColorRow label="描邊" value={s.stroke} onStart={checkpoint} onChange={(stroke, rec) => setStyle({ stroke }, rec)} />
          <div>
            <div className="mb-1.5 text-xs font-semibold text-ink-soft">底色</div>
            <div className="flex gap-1.5">
              <Swatch active={!s.background} onClick={() => setStyle({ background: null })} label="無">
                <span className="text-[10px] font-bold text-ink-mute">無</span>
              </Swatch>
              {['rgba(255,255,255,0.92)', 'rgba(255,225,74,0.95)', 'rgba(212,44,34,0.94)', 'rgba(31,29,43,0.7)'].map((bg) => (
                <Swatch key={bg} active={s.background === bg} onClick={() => setStyle({ background: bg })} label={bg} color={bg} />
              ))}
              <ColorPicker value={s.background ?? '#ffffff'} onStart={checkpoint} onChange={(background, rec) => setStyle({ background }, rec)} label="底色" />
            </div>
            {s.background && (
              <Slider
                label="透明度"
                value={Math.round(colorAlpha(s.background) * 100)}
                min={0}
                max={100}
                format={(v) => `${v}%`}
                onStart={checkpoint}
                onChange={(v) => setStyle({ background: withAlpha(s.background!, v / 100) }, false)}
              />
            )}
          </div>
        </div>
      </Section>
      <Section title="陰影">
        <ShadowControls value={s.shadow} onStart={checkpoint} onChange={(shadow, record) => setStyle({ shadow }, record)} />
      </Section>
      <Section
        title="位置"
        aside={
          <button onClick={() => setStyle({ x: 0.5 })} disabled={(s.x ?? 0.5) === 0.5} className="text-[11px] font-bold text-brand disabled:text-ink-mute">
            水平置中
          </button>
        }
      >
        <div className="space-y-3">
          <Slider label="水平位置" value={Math.round((s.x ?? 0.5) * 100)} min={0} max={100} format={hFormat} onStart={checkpoint} onChange={(v) => setStyle({ x: v / 100 }, false)} />
          <Slider label="垂直位置" value={Math.round(s.y * 100)} min={5} max={95} format={(v) => (v < 35 ? '上方' : v > 65 ? '下方' : '中間')} onStart={checkpoint} onChange={(v) => setStyle({ y: v / 100 }, false)} />
          <p className="text-[11px] text-ink-mute">也可以直接在右邊的預覽畫面上拖曳字幕。</p>
        </div>
      </Section>
      <Section title="進場動畫">
        <AnimationPicker value={s.animation} onChange={(animation) => setStyle({ animation })} />
        <div className="mt-3" data-testid="anim-out">
          <div className="mb-1.5 text-xs font-semibold text-ink-soft">出場動畫</div>
          <Chips options={[...OUT_ANIMS]} value={s.animationOut ?? 'none'} onChange={(animationOut) => setStyle({ animationOut })} />
        </div>
        {s.animation === 'karaoke' && (
          <div className="mt-3 space-y-2">
            <ColorRow label="唸到的字" value={s.highlight ?? DEFAULT_HIGHLIGHT} onStart={checkpoint} onChange={(highlight, rec) => setStyle({ highlight }, rec)} />
            <p className="text-[11px] leading-relaxed text-ink-mute">{captionWords(c) ? '依實際說話的時間逐字亮起。' : '這句沒有逐字時間，會依字幕長度平均亮起；重新產生 AI 字幕就能對準說話的時間。'}</p>
          </div>
        )}
      </Section>
      <div className="space-y-2 p-4">
        <Button variant="secondary" className="w-full" onClick={() => commit((d) => ({ ...d, captions: d.captions.map((x) => (x.role === 'card' ? x : { ...x, style: { ...s } })) }))}>
          把這個樣式套用到全部字幕
        </Button>
        <StyleDefaultButtons style={s} />
        <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, captions: d.captions.filter((x) => x.id !== c.id) })), select(null))}>
          <Trash2 className="size-4" /> 刪除字幕
        </Button>
      </div>
    </div>
  );
}

function ColorRow({ label, value, onChange, onStart }: { label: string; value: string; onChange: (v: string, record: boolean) => void; onStart: () => void }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-ink-soft">{label}</div>
      <div className="flex items-center gap-1.5">
        {CAPTION_COLORS.map((c) => (
          <Swatch key={c} color={c} active={value.toLowerCase() === c} onClick={() => onChange(c, true)} label={c} />
        ))}
        <ColorPicker value={value} onChange={onChange} onStart={onStart} label={`${label}顏色`} />
      </div>
    </div>
  );
}

/** 字幕水平位置的文字說明 */
const hFormat = (v: number) => (v === 50 ? '置中' : v < 50 ? `偏左 ${50 - v}` : `偏右 ${v - 50}`);

const SHADOW_PRESETS: { id: string; label: string; value: CaptionShadow | null }[] = [
  { id: 'none', label: '無', value: null },
  { id: 'soft', label: '柔和', value: { color: '#000000', opacity: 0.45, blur: 28, distance: 6, angle: 90 } },
  { id: 'drop', label: '投影', value: { color: '#000000', opacity: 0.85, blur: 0, distance: 10, angle: 45 } },
  { id: 'glow', label: '發光', value: { color: '#ffe14a', opacity: 0.95, blur: 45, distance: 0, angle: 90 } },
  { id: 'neon', label: '霓虹', value: { color: '#ff4fd8', opacity: 1, blur: 60, distance: 0, angle: 90 } },
];
const SHADOW_COLORS = ['#000000', '#1f1d2b', '#ffffff', '#ffe14a', '#ff4fd8', '#5b4cf5'];
const sameShadow = (a: CaptionShadow, b: CaptionShadow) => (Object.keys(a) as (keyof CaptionShadow)[]).every((k) => a[k] === b[k]);

/** 字幕陰影：先選預設，再微調顏色、透明度、模糊、距離、角度 */
function ShadowControls({ value, onChange, onStart }: { value?: CaptionShadow | null; onChange: (v: CaptionShadow | null, record: boolean) => void; onStart: () => void }) {
  const preset = !value ? 'none' : (SHADOW_PRESETS.find((p) => p.value && sameShadow(p.value, value))?.id ?? 'custom');
  const set = (patch: Partial<CaptionShadow>, record = false) => value && onChange({ ...value, ...patch }, record);
  return (
    <div className="space-y-3">
      <Chips
        options={[...SHADOW_PRESETS.map((p) => ({ id: p.id, label: p.label })), ...(preset === 'custom' ? [{ id: 'custom', label: '自訂' }] : [])]}
        value={preset}
        onChange={(id) => id !== 'custom' && onChange(SHADOW_PRESETS.find((p) => p.id === id)!.value, true)}
      />
      {value && (
        <>
          <div>
            <div className="mb-1.5 text-xs font-semibold text-ink-soft">陰影顏色</div>
            <div className="flex items-center gap-1.5">
              {SHADOW_COLORS.map((c) => (
                <Swatch key={c} color={c} active={value.color.toLowerCase() === c} onClick={() => set({ color: c }, true)} label={c} />
              ))}
              <ColorPicker value={value.color} alpha={false} onStart={onStart} onChange={(color, rec) => set({ color }, rec)} label="陰影顏色" />
            </div>
          </div>
          <Slider label="透明度" value={Math.round(value.opacity * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={onStart} onChange={(v) => set({ opacity: v / 100 })} />
          <Slider label="模糊" value={value.blur} min={0} max={100} onStart={onStart} onChange={(v) => set({ blur: v })} />
          <Slider label="距離" value={value.distance} min={0} max={40} onStart={onStart} onChange={(v) => set({ distance: v })} />
          <Slider label="角度" value={value.angle} min={0} max={359} format={(v) => `${v}°`} onStart={onStart} onChange={(v) => set({ angle: v })} />
        </>
      )}
    </div>
  );
}

function Swatch({ color, active, onClick, label, children }: { color?: string; active: boolean; onClick: () => void; label: string; children?: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`grid size-7 place-items-center rounded-lg border transition ${active ? 'border-brand ring-2 ring-brand/30' : 'border-line hover:scale-105'}`}
      style={color ? { background: color } : undefined}
    >
      {children}
    </button>
  );
}

// 九宮格對齊：x、y 為畫面中心相對畫布中心的位移
const ALIGN: { x: number; y: number; label: string }[] = [-1, 0, 1].flatMap((row) =>
  [-1, 0, 1].map((col) => ({ x: col, y: row, label: `${['上', '中', '下'][row + 1]}${['左', '中', '右'][col + 1]}` })),
);

function FrameSection({ clipId, kind = 'clip' }: { clipId: string; kind?: 'clip' | 'overlay' }) {
  const isOverlay = kind === 'overlay';
  const clip = useEditor((s) => (isOverlay ? s.data.overlays.find((c) => c.id === clipId) : s.data.clips.find((c) => c.id === clipId)));
  const media = useEditor((s) => s.data.media.find((m) => m.id === clip?.mediaId));
  const aspect = useEditor((s) => s.data.aspect);
  const { live, commit, checkpoint } = useEditor.getState();
  const toast = useToast();
  const [reframing, setReframing] = useState(false);
  if (!clip) return null;
  const DEFAULT = isOverlay ? DEFAULT_OVERLAY_TRANSFORM : DEFAULT_TRANSFORM;
  const tf = { ...DEFAULT, ...clip.transform };
  const set = (patch: Partial<ClipTransform>, record = false) => {
    const fn = (d: ProjectData): ProjectData =>
      isOverlay
        ? { ...d, overlays: d.overlays.map((c) => (c.id === clipId ? { ...c, transform: { ...DEFAULT, ...c.transform, ...patch } } : c)) }
        : { ...d, clips: d.clips.map((c) => (c.id === clipId ? { ...c, transform: { ...transformOf(c), ...patch } } : c)) };
    record ? commit(fn) : live(fn);
  };
  // 依實際畫面大小推算靠邊時的位移，讓「靠右」剛好貼齊右邊
  const { width: W, height: H } = aspectSize(aspect, 1080);
  const { sw, sh } = cropRect(tf.crop, media?.width ?? W, media?.height ?? H);
  const base = tf.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const edgeX = (1 - (sw * base * tf.scale) / W) / 2;
  const edgeY = (1 - (sh * base * tf.scale) / H) / 2;
  const isDefault = JSON.stringify(tf) === JSON.stringify(DEFAULT);
  const canReframe = tf.fit === 'cover' && media?.kind === 'video';
  const reframe = async () => {
    if (!clip || !media) return;
    setReframing(true);
    try {
      const result = await suggestReframeX(media, clip.in, clip.out, { fit: tf.fit, scale: tf.scale, W, H });
      if (!result) return toast('沒有偵測到畫面重點明顯偏向一邊，維持目前的取景就好', 'info');
      set({ x: result.x }, true);
      toast('已依畫面重點調整水平位置，可以再手動微調', 'success');
    } finally {
      setReframing(false);
    }
  };

  return (
    <Section
      title="畫面"
      aside={
        <button
          onClick={() => set(DEFAULT, true)}
          disabled={isDefault}
          className="flex items-center gap-1 text-[11px] font-bold text-ink-soft hover:text-brand disabled:opacity-40"
        >
          <RotateCcw className="size-3" /> 重設
        </button>
      }
    >
      <div className="mb-1.5 text-xs font-semibold text-ink-soft">顯示方式</div>
      <Chips
        options={[
          { id: 'contain', label: '完整顯示' },
          { id: 'cover', label: '填滿畫面' },
        ]}
        value={tf.fit}
        onChange={(fit) => set({ fit }, true)}
      />
      <div className="mt-4 mb-1.5 text-xs font-semibold text-ink-soft">快速對齊</div>
      <div className="grid w-fit grid-cols-3 gap-1">
        {ALIGN.map((a) => {
          const x = a.x * edgeX;
          const y = a.y * edgeY;
          const active = Math.abs(tf.x - x) < 0.001 && Math.abs(tf.y - y) < 0.001;
          return (
            <button
              key={a.label}
              title={a.label}
              aria-label={`對齊${a.label}`}
              onClick={() => set({ x, y }, true)}
              className={`grid size-8 place-items-center rounded-lg border transition ${active ? 'border-brand bg-brand-soft' : 'border-line hover:border-brand/50'}`}
            >
              <span className={`size-2 rounded-sm ${active ? 'bg-brand' : 'bg-ink-mute/50'}`} />
            </button>
          );
        })}
      </div>
      <div className="mt-4 space-y-3">
        <Slider label="縮放" value={Math.round(tf.scale * 100)} min={10} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
        <Slider label="水平位置" value={Math.round(tf.x * 100)} min={-100} max={100} format={(v) => (v === 0 ? '置中' : v > 0 ? `右 ${v}` : `左 ${-v}`)} onStart={checkpoint} onChange={(v) => set({ x: v / 100 })} />
        <Slider label="垂直位置" value={Math.round(tf.y * 100)} min={-100} max={100} format={(v) => (v === 0 ? '置中' : v > 0 ? `下 ${v}` : `上 ${-v}`)} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
        <Slider label="旋轉" value={tf.rotation} min={-180} max={180} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => set({ rotation: v })} />
      </div>
      {canReframe && (
        <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={reframing} onClick={reframe}>
          {reframing ? <Loader2 className="size-3.5 animate-spin" /> : <Crop className="size-3.5" />}
          {reframing ? '分析畫面中…' : '智能取景'}
        </Button>
      )}
      <p className="mt-3 text-[11px] text-ink-mute">也可以直接在預覽畫面上拖曳影片調整位置。{canReframe && '智能取景會依畫面動態自動找出重點位置，裁成「填滿畫面」時不再永遠置中。'}</p>
      <FlipButtons transform={tf} onChange={(patch) => set(patch, true)} />
    </Section>
  );
}

/** 多選時的批次編輯：只顯示選取項目共有的設定，改動會套用到每一個 */
const GROUP_SPEEDS = [0.5, 0.75, 1.25, 1.5, 2, 4];

/** 複合片段：整組改名、變速、套濾鏡、解散；選了相鄰的多段主軌片段時，提供「組成複合片段」 */
function GroupSection({ clipIds }: { clipIds: string[] }) {
  const toast = useToast();
  const data = useEditor((s) => s.data);
  const run = wholeRun(data.clips, clipIds);
  const { commit } = useEditor.getState();
  if (!run) {
    if (clipIds.length < 2) return null;
    return (
      <Section title="複合片段">
        <Button variant="secondary" size="sm" className="w-full" onClick={() => groupSelection(toast)}>組成複合片段（⌘G）</Button>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">把相鄰的主軌片段綁成一組：點一下選整組、拖曳整組一起換位置，也能整組變速、套濾鏡。</p>
      </Section>
    );
  }
  const members = data.clips.filter((c) => run.ids.includes(c.id));
  const seconds = layoutMain(data.clips).filter((c) => run.ids.includes(c.id)).reduce((s, c) => s + (c.end - c.start), 0);
  const setFilter = (preset: FilterId) =>
    commit((d) => ({ ...d, clips: d.clips.map((c) => (run.ids.includes(c.id) ? { ...c, filter: { ...DEFAULT_CLIP_FILTER, ...c.filter, preset, intensity: 1 } } : c)) }));
  return (
    <Section title="複合片段">
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-ink-soft">名稱</span>
        <input
          key={run.id}
          aria-label="複合片段名稱"
          className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-brand"
          defaultValue={data.groupNames?.[run.id] ?? '複合片段'}
          maxLength={30}
          onBlur={(e) => e.target.value.trim() !== (data.groupNames?.[run.id] ?? '') && commit((d) => renameGroup(d, run.id, e.target.value))}
        />
      </label>
      <div className="mt-1.5 text-[11px] text-ink-mute">
        {members.length} 段・共 {formatTime(seconds, true)}
      </div>
      <div className="mt-3 text-xs font-semibold text-ink-soft">整組變速（乘上倍率）</div>
      <div className="mt-1.5">
        <Chips options={GROUP_SPEEDS.map((v) => ({ id: v, label: `×${v}` }))} value={-1 as number} onChange={(v) => ensureUnlocked('main') && commit((d) => scaleSpeed(d, run.ids, v))} />
      </div>
      <div className="mt-3 text-xs font-semibold text-ink-soft">整組套同一個濾鏡</div>
      <div className="mt-1.5">
        <Chips options={FILTER_PRESETS.map((p) => ({ id: p.id, label: p.name }))} value={'' as FilterId} onChange={(p) => ensureUnlocked('main') && setFilter(p)} />
      </div>
      <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => ungroupSelection(toast)}>解散複合片段（⌘⇧G）</Button>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">組內每一段保留自己的裁切、特效和轉場。拖曳兩端的把手只調單段；解散後各段照舊。</p>
    </Section>
  );
}

function MultiInspector() {
  const selected = useEditor((s) => s.selected);
  const data = useEditor((s) => s.data);
  const time = useEditor((s) => s.time);
  const { commit, live, checkpoint, select } = useEditor.getState();
  const ids = new Set(selected.map((i) => i.id));
  const caps = data.captions.filter((c) => ids.has(c.id));
  // 行距設定只有選到的字幕裡至少一句會顯示兩行以上時才有意義：手動換行或文字太長自動換行都算
  const { width: capW, height: capH } = aspectSize(data.aspect, 1080);
  const anyTwoLines = caps.some((c) => captionLineCount(c, capW, capH) >= 2);
  const auds = data.audio.filter((a) => ids.has(a.id));
  const clips = data.clips.filter((c) => ids.has(c.id));
  const stks = data.stickers.filter((st) => ids.has(st.id));
  const ovs = data.overlays.filter((o) => ids.has(o.id));

  const apply = (fn: (d: ProjectData) => ProjectData, record: boolean) => (record ? commit(fn) : live(fn));
  const setCaps = (patch: Partial<CaptionStyle>, record = true) =>
    apply((d) => ({ ...d, captions: d.captions.map((c) => (ids.has(c.id) ? { ...c, style: { ...c.style, ...patch } } : c)) }), record);
  const setAuds = (patch: Partial<(typeof auds)[number]>, record = false) =>
    apply((d) => ({ ...d, audio: d.audio.map((a) => (ids.has(a.id) ? { ...a, ...patch } : a)) }), record);
  const setClips = (patch: Partial<(typeof clips)[number]>, record = false) =>
    apply((d) => ({ ...d, clips: d.clips.map((c) => (ids.has(c.id) ? { ...c, ...patch } : c)) }), record);

  // 把選取的字幕與音訊整組移到播放頭（最早的項目對齊播放頭）
  const movable = [...caps.map((c) => c.start), ...stks.map((st) => st.start), ...ovs.map((o) => o.start), ...auds.map((a) => a.start)];
  const earliest = movable.length ? Math.min(...movable) : 0;
  const moveToPlayhead = () => {
    const delta = time - earliest;
    commit((d) => ({
      ...d,
      captions: d.captions.map((c) => (ids.has(c.id) ? { ...c, start: c.start + delta, end: c.end + delta } : c)),
      stickers: d.stickers.map((st) => (ids.has(st.id) ? { ...st, start: st.start + delta, end: st.end + delta } : st)),
      overlays: d.overlays.map((o) => (ids.has(o.id) ? { ...o, start: o.start + delta } : o)),
      audio: d.audio.map((a) => (ids.has(a.id) ? { ...a, start: a.start + delta } : a)),
    }));
  };
  const setStks = (patch: Partial<StickerItem>, record = true) =>
    apply((d) => ({ ...d, stickers: d.stickers.map((st) => (ids.has(st.id) ? { ...st, ...patch } : st)) }), record);

  const s0 = caps[0]?.style;
  const maxFade = auds.length ? Math.min(5, ...auds.map((a) => clipLength(a) / 2)) : 5;
  const counts = [
    { n: clips.length, label: '影片', icon: Film, cls: 'bg-track-video text-ink-soft' },
    { n: caps.length, label: '字幕', icon: Type, cls: 'bg-track-caption text-[#b2432a]' },
    { n: stks.length, label: '貼紙', icon: Smile, cls: 'bg-track-sticker text-[#8a6100]' },
    { n: ovs.length, label: '疊加', icon: Layers, cls: 'bg-track-overlay text-[#1f5fbf]' },
    { n: auds.length, label: '音訊', icon: AudioLines, cls: 'bg-track-audio text-[#0d6b52]' },
  ].filter((c) => c.n);

  return (
    <div>
      <Section title="批次編輯">
        <div className="text-sm font-bold">已選取 {selected.length} 個項目</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {counts.map((c) => (
            <span key={c.label} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${c.cls}`}>
              <c.icon className="size-3" /> {c.label} {c.n}
            </span>
          ))}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">下面的設定會一次套用到所有選取的項目。拖曳其中一個字幕或音訊，整組會一起移動。</p>
        {movable.length > 0 && (
          <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={moveToPlayhead} disabled={Math.abs(time - earliest) < 0.01}>
            整組移到播放頭（{formatTime(time, true)}）
          </Button>
        )}
      </Section>

      <GroupSection clipIds={clips.map((c) => c.id)} />

      {s0 && (
        <>
          <Section title={`字幕樣式（${caps.length} 句）`}>
            <div className="space-y-3">
              <FontSelect builtIn={FONTS} value={s0.font} onChange={(font) => setCaps({ font })} />
              <Slider label="大小" value={s0.size} min={28} max={140} onStart={checkpoint} onChange={(v) => setCaps({ size: v }, false)} />
              {anyTwoLines && (
                <Slider
                  label="行間距"
                  value={Math.round((s0.lineHeight ?? 1.28) * 100)}
                  min={80}
                  max={200}
                  format={(v) => `${v}%`}
                  onStart={checkpoint}
                  onChange={(v) => setCaps({ lineHeight: v / 100 }, false)}
                />
              )}
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
                <input type="checkbox" checked={s0.bold} onChange={(e) => setCaps({ bold: e.target.checked })} className="accent-brand" /> 粗體
              </label>
              <ColorRow label="文字" value={s0.color} onStart={checkpoint} onChange={(color, rec) => setCaps({ color }, rec)} />
              <ColorRow label="描邊" value={s0.stroke} onStart={checkpoint} onChange={(stroke, rec) => setCaps({ stroke }, rec)} />
              <div>
                <div className="mb-1.5 text-xs font-semibold text-ink-soft">陰影</div>
                <ShadowControls value={s0.shadow} onStart={checkpoint} onChange={(shadow, record) => setCaps({ shadow }, record)} />
              </div>
              <Slider label="水平位置" value={Math.round((s0.x ?? 0.5) * 100)} min={0} max={100} format={hFormat} onStart={checkpoint} onChange={(v) => setCaps({ x: v / 100 }, false)} />
              <Slider label="垂直位置" value={Math.round(s0.y * 100)} min={5} max={95} format={(v) => (v < 35 ? '上方' : v > 65 ? '下方' : '中間')} onStart={checkpoint} onChange={(v) => setCaps({ y: v / 100 }, false)} />
              <div>
                <div className="mb-1.5 text-xs font-semibold text-ink-soft">進場動畫</div>
                <AnimationPicker value={s0.animation} onChange={(animation) => setCaps({ animation })} />
              </div>
              <div>
                <div className="mb-1.5 text-xs font-semibold text-ink-soft">出場動畫</div>
                <Chips options={[...OUT_ANIMS]} value={s0.animationOut ?? 'none'} onChange={(animationOut) => setCaps({ animationOut })} />
              </div>
              {s0.animation === 'karaoke' && (
                <ColorRow label="唸到的字" value={s0.highlight ?? DEFAULT_HIGHLIGHT} onStart={checkpoint} onChange={(highlight, rec) => setCaps({ highlight }, rec)} />
              )}
            </div>
          </Section>
        </>
      )}

      {stks.length > 1 && <StickerMulti ids={ids} />}
      {stks.length > 0 && (
        <Section title={`貼紙（${stks.length} 個）`}>
          <div className="space-y-3">
            <Slider label="大小" value={Math.round(stks[0].scale * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => setStks({ scale: v / 100 }, false)} />
            <Slider label="透明度" value={Math.round(stks[0].opacity * 100)} min={10} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => setStks({ opacity: v / 100 }, false)} />
            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink-soft">動畫</div>
              <Chips options={STICKER_ANIMS} value={stks[0].animation} onChange={(animation) => setStks({ animation })} />
            </div>
          </div>
        </Section>
      )}

      {auds.length > 0 && (
        <Section title={`音訊（${auds.length} 段）`}>
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink-soft">速度</div>
              <Chips options={SPEEDS.map((v) => ({ id: v, label: `${v}x` }))} value={auds[0].speed ?? 1} onChange={(speed) => setAuds({ speed }, true)} />
            </div>
            <Slider label="音量" value={Math.round(auds[0].volume * 100)} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => setAuds({ volume: v / 100 })} />
            <Slider label="淡入" value={Math.min(auds[0].fadeIn ?? 0, maxFade)} min={0} max={maxFade} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '無')} onStart={checkpoint} onChange={(v) => setAuds({ fadeIn: v })} />
            <Slider label="淡出" value={Math.min(auds[0].fadeOut ?? 0, maxFade)} min={0} max={maxFade} step={0.1} format={(v) => (v ? `${v.toFixed(1)} 秒` : '無')} onStart={checkpoint} onChange={(v) => setAuds({ fadeOut: v })} />
          </div>
        </Section>
      )}

      {clips.length > 0 && (
        <Section title={`影片片段（${clips.length} 段）`}>
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-ink-soft">變速</div>
              <Chips options={SPEEDS.map((v) => ({ id: v, label: `${v}x` }))} value={clips[0].speed} onChange={(speed) => setClips({ speed }, true)} />
            </div>
            <Slider label="原音音量" value={Math.round(clips[0].volume * 100)} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => setClips({ volume: v / 100 })} />
          </div>
        </Section>
      )}

      <div className="p-4">
        <Button variant="danger" className="w-full" onClick={() => (commit((d) => removeItems(d, selected)), select(null))}>
          <Trash2 className="size-4" /> 刪除這 {selected.length} 個項目
        </Button>
      </div>
    </div>
  );
}

export const STICKER_ANIMS: { id: StickerAnimation; label: string }[] = [
  { id: 'none', label: '無' },
  { id: 'pop', label: '彈出' },
  { id: 'bounce', label: '跳動' },
  { id: 'wobble', label: '搖擺' },
  { id: 'pulse', label: '呼吸' },
  { id: 'spin', label: '旋轉' },
  { id: 'float', label: '漂浮' },
];

function StickerInspector({ id }: { id: string }) {
  const st = useEditor((s) => s.data.stickers.find((x) => x.id === id));
  const { commit, live, checkpoint, select } = useEditor.getState();
  if (!st) return null;
  const def = stickerDef(st.stickerId);
  const set = (patch: Partial<StickerItem>, record = false) => {
    const fn = (d: ProjectData) => ({ ...d, stickers: d.stickers.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    record ? commit(fn) : live(fn);
  };
  if (st.effect) {
    const effect = st.effect;
    return (
      <div>
        <Section title="畫面特效" aside={<span className="text-[11px] text-ink-mute">{formatTime(st.start, true)} – {formatTime(st.end, true)}</span>}>
          <div className="mb-3 text-sm font-bold">{screenEffectName(effect.kind)}</div>
          <div className="space-y-3">
            {effect.kind === 'look' && (
              <label className="flex items-center justify-between gap-2 text-xs font-bold text-ink-soft">
                濾鏡
                <select className="h-8 rounded-lg border border-line bg-surface px-1.5 text-xs text-ink" value={effect.preset ?? 'none'} onChange={(e) => (checkpoint(), set({ effect: { ...effect, preset: e.target.value as FilterId } }, false))}>
                  {FILTER_PRESETS.filter((p) => p.id !== 'none').map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Slider label="強度" value={effect.strength} min={10} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(strength) => set({ effect: { ...effect, strength } })} />
            <Slider label="淡入" value={Math.round((effect.fadeIn ?? 0) * 10)} min={0} max={20} format={(v) => `${(v / 10).toFixed(1)} 秒`} onStart={checkpoint} onChange={(v) => set({ effect: { ...effect, fadeIn: v / 10 || undefined } })} />
            <Slider label="淡出" value={Math.round((effect.fadeOut ?? 0) * 10)} min={0} max={20} format={(v) => `${(v / 10).toFixed(1)} 秒`} onStart={checkpoint} onChange={(v) => set({ effect: { ...effect, fadeOut: v / 10 || undefined } })} />
            {(effect.kind === 'spotlight' || effect.kind === 'magnify') && (
              <>
                <Slider label="中心（水平）" value={Math.round((effect.x ?? 0.5) * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ effect: { ...effect, x: v / 100 } })} />
                <Slider label="中心（垂直）" value={Math.round((effect.y ?? 0.45) * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ effect: { ...effect, y: v / 100 } })} />
                <Slider label="範圍大小" value={Math.round((effect.size ?? (effect.kind === 'spotlight' ? 0.28 : 0.22)) * 100)} min={8} max={60} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ effect: { ...effect, size: v / 100 } })} />
              </>
            )}
          </div>
          <p className="mt-2 text-[11px] text-ink-mute">在時間軸的貼紙軌拖曳調整時間；按播放看效果。字幕和貼紙不受影響。</p>
        </Section>
        <div className="p-4">
          <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, stickers: d.stickers.filter((x) => x.id !== id) })), select(null))}>
            <Trash2 className="size-4" /> 刪除特效
          </Button>
        </div>
      </div>
    );
  }
  if (st.meter) {
    const meter = st.meter;
    return (
      <div>
        <Section title={meterName(meter.kind)} aside={<span className="text-[11px] text-ink-mute">{formatTime(st.start, true)} – {formatTime(st.end, true)}</span>}>
          <div className="space-y-3">
            <Slider label="大小" value={Math.round(st.scale * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
            <Slider label="透明度" value={Math.round(st.opacity * 100)} min={10} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ opacity: v / 100 })} />
            <Slider label="水平位置" value={Math.round(st.x * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ x: v / 100 })} />
            <Slider label="垂直位置" value={Math.round(st.y * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
            <ColorRow label={`${meterName(meter.kind)}顏色`} value={meter.color} onStart={checkpoint} onChange={(color, record) => set({ meter: { ...meter, color } }, record)} />
            <ColorRow label="底色" value={meter.track} onStart={checkpoint} onChange={(track, record) => set({ meter: { ...meter, track } }, record)} />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">在時間軸的貼紙軌拖曳調整出現的時間，走完的時間就是這個貼紙的長度。按播放看效果。</p>
        </Section>
        <div className="p-4">
          <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, stickers: d.stickers.filter((x) => x.id !== id) })), select(null))}>
            <Trash2 className="size-4" /> 刪除
          </Button>
        </div>
      </div>
    );
  }
  if (st.viz) {
    const viz = st.viz;
    return (
      <div>
        <Section title="音樂波形" aside={<span className="text-[11px] text-ink-mute">{formatTime(st.start, true)} – {formatTime(st.end, true)}</span>}>
          <div className="mb-3 text-xs font-semibold text-ink-soft">樣式</div>
          <Chips options={VIZ_STYLES.map((v) => ({ id: v.id, label: v.label }))} value={viz.style} onChange={(style) => set({ viz: { ...viz, style } }, true)} />
          <div className="mt-4 space-y-3">
            <Slider label="長條數量" value={viz.count} min={VIZ_MIN} max={VIZ_MAX} onStart={checkpoint} onChange={(count) => set({ viz: { ...viz, count } })} />
            <Slider label="大小" value={Math.round(st.scale * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
            <Slider label="透明度" value={Math.round(st.opacity * 100)} min={10} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ opacity: v / 100 })} />
            <ColorRow label="顏色" value={viz.color} onStart={checkpoint} onChange={(color, record) => set({ viz: { ...viz, color } }, record)} />
            <Slider label="垂直位置" value={Math.round(st.y * 100)} min={5} max={95} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-mute">長條跟著目前的音樂、人聲和影片原聲跳動（低音在左、高音在右），按播放看效果。在時間軸的貼紙軌拖曳調整出現的時間。</p>
        </Section>
        <div className="p-4">
          <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, stickers: d.stickers.filter((x) => x.id !== id) })), select(null))}>
            <Trash2 className="size-4" /> 刪除音樂波形
          </Button>
        </div>
      </div>
    );
  }
  const duplicate = () => {
    const copy = { ...st, id: uid(), x: Math.min(0.9, st.x + 0.08), y: Math.min(0.9, st.y + 0.08) };
    commit((d) => ({ ...d, stickers: [...d.stickers, copy] }));
    select({ type: 'sticker', id: copy.id });
  };
  return (
    <div>
      <Section title={st.shape ? '圖形' : '貼紙'} aside={<span className="text-[11px] text-ink-mute">{formatTime(st.start, true)} – {formatTime(st.end, true)}</span>}>
        <div className="flex items-center gap-3">
          {def && <img src={stickerUrl(def)} alt="" className="size-14 rounded-xl bg-sunken p-1.5" />}
          <div>
            <div className="text-sm font-bold">{st.shape ? shapeName(st.shape.kind) : (def?.name ?? '貼紙')}</div>
            <div className="text-[11px] text-ink-mute">在右側預覽畫面可以直接拖曳位置</div>
          </div>
        </div>
      </Section>
          <Section title="外觀">
            <div className="space-y-3">
              <Slider label="大小" value={Math.round(st.scale * 100)} min={20} max={300} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ scale: v / 100 })} />
              <Slider label="旋轉" value={st.rotation} min={-180} max={180} format={(v) => `${v}°`} onStart={checkpoint} onChange={(v) => set({ rotation: v })} />
              <Slider label="透明度" value={Math.round(st.opacity * 100)} min={10} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ opacity: v / 100 })} />
            </div>
          </Section>
          <Section title="位置" aside={<button className="text-[11px] font-bold text-ink-soft hover:text-brand" onClick={() => set({ x: 0.5, y: 0.5 }, true)}>置中</button>}>
            <div className="space-y-3">
              <Slider label="水平" value={Math.round(st.x * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ x: v / 100 })} />
              <Slider label="垂直" value={Math.round(st.y * 100)} min={0} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ y: v / 100 })} />
            </div>
          </Section>
          {st.shape && (
            <Section title="圖形樣式">
              <ShapeFields shape={st.shape} onStart={checkpoint} onChange={(shape, record) => set({ shape }, record)} />
            </Section>
          )}
          <StickerLook st={st} set={set} />
          <TrackSection id={st.id} />
          <Section title="動畫">
            <Chips options={STICKER_ANIMS} value={st.animation} onChange={(animation) => set({ animation }, true)} />
          </Section>
          <AnimationSection kind="sticker" id={st.id} />
          <div className="grid grid-cols-2 gap-2 p-4">
            <Button variant="secondary" onClick={duplicate}>
              <Copy className="size-4" /> 複製一個
            </Button>
            <Button variant="danger" onClick={() => (commit((d) => ({ ...d, stickers: d.stickers.filter((x) => x.id !== id) })), select(null))}>
              <Trash2 className="size-4" /> 刪除
            </Button>
          </div>
        </div>
      );
    }

    function OverlayInspector({ id, seek }: { id: string; seek: (t: number) => void }) {
      const o = useEditor((s) => s.data.overlays.find((x) => x.id === id));
      const media = useEditor((s) => s.data.media.find((m) => m.id === o?.mediaId));
      const lanes = useEditor((s) => overlayLaneCount(s.data.overlays));
      const { commit, live, checkpoint, select } = useEditor.getState();
      const clipTabs = useClipTabs(media?.kind === 'video');
      if (!o) return null;
      const set = (patch: Partial<OverlayClip>, record = false) => {
        const fn = (d: ProjectData) => ({ ...d, overlays: d.overlays.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
        record ? commit(fn) : live(fn);
      };
      // 換層後收掉空的層，層級保持連續
      const moveLane = (delta: number) =>
        commit((d) => ({ ...d, overlays: placeOverlayLane(d.overlays, id, o.lane + delta, o.lane) }));
      return (
        <div>
          <Section title={`疊加片段・第 ${o.lane + 1} 層`} aside={<span className="text-[11px] text-ink-mute">{formatTime(o.start, true)} – {formatTime(overlayEnd(o), true)}</span>}>
            <div className="truncate text-sm font-bold">{media?.name}</div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => moveLane(1)} disabled={o.lane >= lanes}>
                <ArrowUp className="size-3.5" /> 上移一層
              </Button>
              <Button variant="secondary" size="sm" onClick={() => moveLane(-1)} disabled={o.lane === 0}>
                <ArrowDown className="size-3.5" /> 下移一層
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-ink-mute">上層的畫面會蓋在下層上面；也可以在時間軸上下拖曳換層。</p>
          </Section>
          {clipTabs.bar}
          {clipTabs.tab === 'frame' && (
            <>
              <FrameSection clipId={o.id} kind="overlay" />
              <CropSection kind="overlay" id={o.id} />
              <MaskSection kind="overlay" id={o.id} />
              <OverlayFrameSection id={o.id} />
              <StabilizeSection kind="overlay" id={o.id} />
              <ReplaceSection kind="overlay" id={o.id} />
          <Section title="外觀">
            <Slider label="透明度" value={Math.round(o.opacity * 100)} min={5} max={100} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ opacity: v / 100 })} />
          </Section>
          <BlendSection id={o.id} />
        </>
      )}
      {clipTabs.tab === 'cutout' && (
        <>
          <CutoutSection kind="overlay" id={o.id} />
          <ChromaSection kind="overlay" id={o.id} />
        </>
      )}
      {clipTabs.tab === 'speed' && media?.kind === 'video' && (
          <Section title="變速">
            <Chips options={SPEEDS.map((v) => ({ id: v, label: `${v}x` }))} value={o.speed} onChange={(speed) => set({ speed }, true)} />
          </Section>
      )}
      {clipTabs.tab === 'sound' && media?.kind === 'video' && (
          <Section title="音量">
            <Slider label="原音音量" value={Math.round(o.volume * 100)} min={0} max={200} format={(v) => `${v}%`} onStart={checkpoint} onChange={(v) => set({ volume: v / 100 })} />
          </Section>
      )}
      {clipTabs.tab === 'motion' && (
        <>
          <AnimationSection kind="overlay" id={o.id} />
          <KeyframeSection kind="overlay" id={o.id} seek={seek} />
        </>
      )}
      <div className="p-4">
        <Button variant="danger" className="w-full" onClick={() => (commit((d) => ({ ...d, overlays: d.overlays.filter((x) => x.id !== id) })), select(null))}>
          <Trash2 className="size-4" /> 刪除疊加片段
        </Button>
      </div>
    </div>
  );
}

/** 分割版型的小圖：第一格（主軌）用品牌色，其餘用灰色 */
const SCALE = 100 / 1080;
function SplitThumb({ preset, aspect }: { preset: (typeof SPLIT_PRESETS)[number]; aspect: Aspect }) {
  const { width: W, height: H } = aspectSize(aspect, 100);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-auto shrink-0 rounded-sm bg-sunken" aria-hidden style={{ aspectRatio: `${W} / ${H}` }}>
      {splitRegions(preset, aspect).map((r, k) => (
        <rect key={k} x={r.x * SCALE + 1} y={r.y * SCALE + 1} width={r.w * SCALE - 2} height={r.h * SCALE - 2} rx={2} fill={k === 0 ? 'var(--color-brand, #d42c22)' : 'currentColor'} fillOpacity={k === 0 ? 0.85 : 0.3} />
      ))}
    </svg>
  );
}
