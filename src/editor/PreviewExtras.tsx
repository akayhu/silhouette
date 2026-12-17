import { useEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, Copy, Download } from 'lucide-react';
import { BACKGROUNDS, PLATFORMS, holdPeak, isClipping, meterFill, peakToDb, type BgId, type PlatformId, type ZoneRect } from '../lib/previewView';
import { formatTime } from '../lib/format';

/** 預覽「檢視」選單：安全區平台、背景色、音量表、隱藏字幕、截圖 */
export function ViewMenu({
  platform,
  onPlatform,
  bg,
  onBg,
  meter,
  onMeter,
  hideCaptions,
  onHideCaptions,
  onSave,
  onCopy,
}: {
  platform: PlatformId;
  onPlatform: (p: PlatformId) => void;
  bg: BgId;
  onBg: (b: BgId) => void;
  meter: boolean;
  onMeter: (on: boolean) => void;
  hideCaptions: boolean;
  onHideCaptions: (on: boolean) => void;
  onSave: () => void;
  onCopy: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const chip = (on: boolean) => `rounded-md px-2 py-1 text-[11px] font-bold ${on ? 'bg-ink text-white' : 'bg-sunken text-ink-soft hover:text-ink'}`;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="view-menu" className="flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-bold text-ink-soft hover:bg-surface hover:text-ink">
        檢視 <ChevronDown className="size-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-64 space-y-3 rounded-xl border border-line bg-surface p-3 shadow-card" data-testid="view-panel">
          <div>
            <p className="mb-1 text-[11px] font-bold text-ink-mute">安全區（只適用直式 9:16）</p>
            <select value={platform} onChange={(e) => onPlatform(e.target.value as PlatformId)} aria-label="安全區平台" data-testid="platform-select" className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-xs">
              {PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-ink-mute">各平台蓋住的範圍是大約的比例，平台改版會變；要開上方的「參考線」才會顯示。</p>
          </div>
          <div>
            <p className="mb-1 text-[11px] font-bold text-ink-mute">預覽背景（畫面外的底色）</p>
            <div className="flex gap-1">
              {BACKGROUNDS.map((b) => (
                <button key={b.id} type="button" onClick={() => onBg(b.id)} aria-pressed={bg === b.id} data-testid={`bg-${b.id}`} className={chip(bg === b.id)}>{b.label}</button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            <button type="button" onClick={() => onMeter(!meter)} aria-pressed={meter} data-testid="meter-toggle" className={chip(meter)}>音量表</button>
            <button type="button" onClick={() => onHideCaptions(!hideCaptions)} aria-pressed={hideCaptions} data-testid="hide-captions" className={chip(hideCaptions)}>暫時隱藏字幕</button>
          </div>
          <div>
            <p className="mb-1 flex items-center gap-1 text-[11px] font-bold text-ink-mute"><Camera className="size-3.5" /> 目前畫面截圖</p>
            <div className="flex gap-1">
              <button type="button" onClick={onSave} data-testid="shot-save" className={`${chip(false)} flex items-center gap-1`}><Download className="size-3" /> 存成圖片</button>
              <button type="button" onClick={onCopy} data-testid="shot-copy" className={`${chip(false)} flex items-center gap-1`}><Copy className="size-3" /> 複製</button>
            </div>
            <p className="mt-1 text-[10px] text-ink-mute">解析度是目前的預覽畫質；要更清楚請先把預覽畫質調高。</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** 平台介面會蓋住的區域，畫成半透明斜線區塊 */
export function ZoneOverlay({ zones }: { zones: ZoneRect[] }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden data-testid="zone-overlay">
      {zones.map((z) => (
        <div
          key={z.label}
          className="absolute grid place-items-center overflow-hidden bg-[repeating-linear-gradient(135deg,rgb(255_60_60/0.28)_0_6px,rgb(255_60_60/0.12)_6px_12px)] text-[10px] font-bold text-white [text-shadow:0_0_3px_rgb(0_0_0/0.8)]"
          style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }}
        >
          {z.label}
        </div>
      ))}
    </div>
  );
}

/** 雙聲道音量表：條長是峰值，頂到 0 dB 變紅並停留一下 */
export function LevelMeter({ getLevels, active }: { getLevels: () => [number, number]; active: boolean }) {
  const bars = useRef<(HTMLDivElement | null)[]>([null, null]);
  const clip = useRef<(HTMLDivElement | null)[]>([null, null]);
  useEffect(() => {
    const hold = [0, 0];
    const clipUntil = [0, 0];
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const lv = active ? getLevels() : [0, 0];
      for (let i = 0; i < 2; i++) {
        hold[i] = holdPeak(hold[i], lv[i], dt);
        if (isClipping(lv[i])) clipUntil[i] = now + 1500;
        const b = bars.current[i];
        if (b) b.style.width = `${meterFill(peakToDb(hold[i])) * 100}%`;
        const c = clip.current[i];
        if (c) c.style.opacity = now < clipUntil[i] ? '1' : '0.15';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getLevels, active]);
  return (
    <div className="flex items-center gap-2 px-4 pb-1" data-testid="level-meter" aria-label="音量表">
      <span className="w-6 text-[10px] font-bold text-ink-mute">音量</span>
      <div className="flex-1 space-y-0.5">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-1">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
              <div ref={(el) => { bars.current[i] = el; }} className="h-full rounded-full bg-[linear-gradient(90deg,#22c55e_0_70%,#eab308_70%_90%,#ef4444_90%)]" style={{ width: 0, backgroundSize: '100vw 100%', backgroundRepeat: 'no-repeat' }} />
            </div>
            <div ref={(el) => { clip.current[i] = el; }} className="size-1.5 rounded-full bg-red-500 opacity-15" title="爆音警示" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 預覽下方的進度條：直接拖就能跳到那個時間 */
export function ProgressBar({ time, duration, seek }: { time: number; duration: number; seek: (t: number) => void }) {
  return (
    <div className="px-4 pb-1">
      <input
        type="range"
        min={0}
        max={Math.max(0.01, duration)}
        step={0.01}
        value={Math.min(time, duration)}
        onChange={(e) => seek(Number(e.target.value))}
        disabled={duration <= 0}
        aria-label="預覽進度"
        aria-valuetext={`${formatTime(time, true)} / ${formatTime(duration, true)}`}
        data-testid="preview-progress"
        className="h-4 w-full cursor-pointer accent-[var(--color-brand)]"
      />
    </div>
  );
}
