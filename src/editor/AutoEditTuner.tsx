import { useState } from 'react';
import { ChevronDown, ChevronRight, Flame, Undo2 } from 'lucide-react';
import { INTENSITY_LABELS, REASON_LABELS, REASON_WHY, type RemovedReason, STYLES, type Analysis, type Hook, type Intensity3, type PaceStyle, type PlanSettings, type RemovedPart, type Variant } from '../lib/autoPlan';
import { PLATFORMS, platformWarnings } from '../lib/platforms';
import { formatTime } from '../lib/format';

export interface TunerProps {
  analysis: Analysis;
  settings: PlanSettings;
  onSettings: (s: PlanSettings) => void;
  platformId: string | null;
  onPlatform: (id: string | null) => void;
  variants: Variant[];
  hook: Hook | null;
  hookOn: boolean;
  onHook: (on: boolean) => void;
  effectsOn: boolean;
  onEffects: (on: boolean) => void;
  parts: RemovedPart[];
  restored: Set<number>;
  onRestore: (i: number) => void;
  reached: boolean;
  keptSec: number;
  aspect: string;
  ctaOn: boolean;
  onCta: (on: boolean) => void;
  ctaText: string;
  keepReasons: RemovedReason[];
  suggested: RemovedReason[];
  onKeepReason: (r: RemovedReason) => void;
  autoAll: boolean;
  onAutoAll: (on: boolean) => void;
}

const chip = (on: boolean) => `rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${on ? 'bg-brand text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
const same = (a: PlanSettings, b: PlanSettings) => a.intensity === b.intensity && a.style === b.style && a.targetSec === b.targetSec && a.variant === b.variant;

/** 自動剪輯的調整區：平台、強度、風格、目標長度、三種方案、預告開頭、前後對照 */
export function AutoEditTuner(p: TunerProps) {
  const [open, setOpen] = useState(false);
  const { settings: s } = p;
  const platform = PLATFORMS.find((x) => x.id === p.platformId) ?? null;
  const warnings = platform ? platformWarnings(platform, p.keptSec, p.aspect) : [];
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-line p-3.5" data-testid="auto-tuner">
      <div>
        <div className="mb-1.5 text-[11px] font-extrabold text-ink-soft">平台預設</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="平台預設">
          {PLATFORMS.map((x) => (
            <button key={x.id} type="button" aria-pressed={p.platformId === x.id} data-testid={`platform-${x.id}`} className={chip(p.platformId === x.id)} onClick={() => p.onPlatform(p.platformId === x.id ? null : x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        {warnings.map((w) => (
          <p key={w} className="mt-1.5 text-[11px] text-coral" data-testid="platform-warning">⚠ {w}</p>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 text-[11px] font-extrabold text-ink-soft">剪輯強度</div>
          <div className="flex gap-1.5" role="group" aria-label="剪輯強度">
            {(Object.keys(INTENSITY_LABELS) as Intensity3[]).map((k) => (
              <button key={k} type="button" aria-pressed={s.intensity === k} data-testid={`intensity-${k}`} className={chip(s.intensity === k)} onClick={() => p.onSettings({ ...s, intensity: k, variant: 0 })}>
                {INTENSITY_LABELS[k]}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-ink-mute">保守：短停頓留著；積極：連呼吸聲也剪掉。</p>
        </div>
        <div>
          <label className="mb-1.5 block text-[11px] font-extrabold text-ink-soft" htmlFor="auto-style">剪輯風格</label>
          <select id="auto-style" data-testid="auto-style" className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand" value={s.style} onChange={(e) => p.onSettings({ ...s, style: e.target.value as PaceStyle, variant: 0 })}>
            {(Object.keys(STYLES) as PaceStyle[]).map((k) => (
              <option key={k} value={k}>{STYLES[k].label}</option>
            ))}
          </select>
          <p className="mt-1 text-[10px] text-ink-mute">{STYLES[s.style].hint}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-extrabold text-ink-soft" htmlFor="auto-target">目標長度</label>
        <input
          id="auto-target"
          data-testid="auto-target"
          type="number"
          min={5}
          max={3600}
          placeholder="不限"
          className="h-8 w-20 rounded-lg border border-line bg-surface px-2 text-xs outline-none focus:border-brand"
          value={s.targetSec ?? ''}
          onChange={(e) => {
            const v = Number(e.target.value);
            p.onSettings({ ...s, targetSec: e.target.value && v >= 5 ? v : null, variant: 0 });
          }}
        />
        <span className="text-[11px] text-ink-mute">秒　超過就從最不重要的句子開始剪</span>
        {s.targetSec !== null && !p.reached && <span className="text-[11px] text-coral">剪不到這麼短，最短約 {formatTime(p.keptSec)}</span>}
      </div>

      <div>
        <div className="mb-1.5 text-[11px] font-extrabold text-ink-soft">不滿意？換一種剪法</div>
        <div className="grid gap-2 sm:grid-cols-3">
          {p.variants.map((v, i) => (
            <button
              key={v.label}
              type="button"
              data-testid={`variant-${i}`}
              aria-pressed={same(s, v.settings)}
              onClick={() => p.onSettings(v.settings)}
              className={`rounded-xl border-2 px-2.5 py-2 text-left transition ${same(s, v.settings) ? 'border-brand bg-brand-soft/50' : 'border-line hover:border-brand/40'}`}
            >
              <span className="block text-xs font-extrabold">{v.label}</span>
              <span className="block text-[11px] text-ink-soft tabular-nums">{formatTime(v.plan.kept)}・{v.plan.cuts} 處剪接</span>
            </button>
          ))}
        </div>
      </div>

      <label className={`flex items-start gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm ${p.hook ? '' : 'opacity-60'}`}>
        <input type="checkbox" className="mt-0.5 size-4 accent-brand" disabled={!p.hook} checked={p.hookOn && !!p.hook} onChange={(e) => p.onHook(e.target.checked)} data-testid="auto-hook" />
        <Flame className="mt-0.5 size-4 shrink-0 text-coral" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">加預告開頭</span>
          <span className="block truncate text-xs text-ink-soft">{p.hook ? `最前面先放「${p.hook.text}」（${(p.hook.range[1] - p.hook.range[0]).toFixed(1)} 秒），之後可以搭配標題字卡` : '找不到夠抓人的句子（字幕太少或沒有重點句）'}</span>
        </span>
      </label>
      <label className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm">
        <input type="checkbox" className="size-4 accent-brand" checked={p.effectsOn} onChange={(e) => p.onEffects(e.target.checked)} data-testid="auto-effects" />
        <span className="flex-1">
          <span className="block font-semibold">套用後順便加運鏡與轉場</span>
          <span className="block text-xs text-ink-soft">依風格用「{{ light: '少', normal: '適中', strong: '多' }[STYLES[s.style].effects]}」的強度，套用到整個專案</span>
        </span>
      </label>

      <label className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm">
        <input type="checkbox" className="size-4 accent-brand" checked={p.ctaOn} onChange={(e) => p.onCta(e.target.checked)} data-testid="auto-cta" />
        <span className="flex-1">
          <span className="block font-semibold">結尾加行動呼籲</span>
          <span className="block text-xs text-ink-soft">最後 2.5 秒顯示「{p.ctaText}」，文字依平台，之後可改</span>
        </span>
      </label>
      <label className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm">
        <input type="checkbox" className="size-4 accent-brand" checked={p.autoAll} onChange={(e) => p.onAutoAll(e.target.checked)} data-testid="auto-all" />
        <span className="flex-1">
          <span className="block font-semibold">之後的影片都用這組設定自動套用</span>
          <span className="block text-xs text-ink-soft">一次丟進很多支時，剩下的分析完不再詢問，直接照這組設定加到主軌；沒有人聲的影片會原樣加入</span>
        </span>
      </label>

      <div>
        <button type="button" className="flex items-center gap-1 text-[11px] font-extrabold text-ink-soft hover:text-ink" aria-expanded={open} data-testid="auto-diff-toggle" onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} 前後對照：剪掉了 {p.parts.length} 段
        </button>
        {open && (
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-auto" data-testid="auto-diff">
            {p.parts.map((x, i) => (
              <li key={`${x.range[0]}-${i}`} className="flex items-center gap-2 rounded-lg bg-sunken/60 px-2 py-1 text-[11px]">
                <span className="tabular-nums text-ink-soft">{formatTime(x.range[0])}–{formatTime(x.range[1])}</span>
                <span className="text-ink-mute">{(x.range[1] - x.range[0]).toFixed(1)} 秒</span>
                <span title={REASON_WHY[x.reason]} className="rounded bg-surface px-1.5 py-0.5 font-bold text-ink-soft">{REASON_LABELS[x.reason]}</span>
                <span className="hidden truncate text-ink-mute sm:inline">{REASON_WHY[x.reason]}</span>
                <button type="button" data-testid={`restore-${i}`} onClick={() => p.onRestore(i)} className={`ml-auto inline-flex items-center gap-1 font-bold ${p.restored.has(i) ? 'text-brand' : 'text-ink-mute hover:text-brand'}`}>
                  <Undo2 className="size-3" /> {p.restored.has(i) ? '已還原' : '還原'}
                </button>
              </li>
            ))}
            {p.parts.length === 0 && <li className="text-[11px] text-ink-mute">沒有剪掉任何段落</li>}
          </ul>
        )}
        {open && [...new Set([...p.parts.map((x) => x.reason), ...p.keepReasons])].length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5" data-testid="keep-reasons">
            {[...new Set([...p.parts.map((x) => x.reason), ...p.keepReasons])].map((r) => (
              <button key={r} type="button" aria-pressed={p.keepReasons.includes(r)} data-testid={`keep-${r}`} onClick={() => p.onKeepReason(r)} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${p.keepReasons.includes(r) ? 'bg-brand text-white' : p.suggested.includes(r) ? 'bg-coral/15 text-coral' : 'bg-sunken text-ink-soft hover:text-ink'}`}>
                {p.keepReasons.includes(r) ? '✓ ' : ''}以後不要剪「{REASON_LABELS[r]}」{p.suggested.includes(r) && !p.keepReasons.includes(r) ? '（你常還原這類）' : ''}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
