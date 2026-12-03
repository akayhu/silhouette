import { normalizeComp } from '../lib/compressor';
import { EQ_LIMIT, EQ_PRESETS, normalizeEq, type Eq } from '../lib/eq';
import { trackOf } from '../lib/timeline';
import { Chips, Section, Slider } from './Inspector';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

const NONE: Eq = { low: 0, mid: 0, high: 0 };
const fmt = (v: number) => (v > 0 ? `+${v} dB` : `${v} dB`);

/** 等化器：低音、中音、高音各調 ±12 dB；影片原聲和音訊片段都能用 */
export function EqSection({ kind, id }: { kind: 'clip' | 'audio'; id: string }) {
  const item = useEditor((s) => (kind === 'clip' ? s.data.clips : s.data.audio).find((c) => c.id === id)) as { eq?: Eq } | undefined;
  if (!item) return null;
  const eq = normalizeEq(item.eq) ?? NONE;
  const { commit, live, checkpoint } = useEditor.getState();
  const write = (next: Eq, record: boolean) => {
    if (!ensureUnlocked(trackOf({ type: kind, id }, useEditor.getState().data))) return;
    const key = kind === 'clip' ? 'clips' : 'audio';
    const value = normalizeEq(next);
    (record ? commit : live)((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((c) => (c.id === id ? { ...c, eq: value } : c)) }));
  };
  const active = EQ_PRESETS.find((p) => p.eq.low === eq.low && p.eq.mid === eq.mid && p.eq.high === eq.high)?.id ?? '';
  return (
    <Section title="等化器（低音、中音、高音）">
      <Chips options={[{ id: '', label: '無' }, ...EQ_PRESETS.map((p) => ({ id: p.id, label: p.label }))]} value={active} onChange={(v) => write(EQ_PRESETS.find((p) => p.id === v)?.eq ?? NONE, true)} />
      <div className="mt-3 space-y-3">
        <Slider label="低音" value={eq.low} min={-EQ_LIMIT} max={EQ_LIMIT} step={0.5} format={fmt} onStart={checkpoint} onChange={(low) => write({ ...eq, low }, false)} />
        <Slider label="中音" value={eq.mid} min={-EQ_LIMIT} max={EQ_LIMIT} step={0.5} format={fmt} onStart={checkpoint} onChange={(mid) => write({ ...eq, mid }, false)} />
        <Slider label="高音" value={eq.high} min={-EQ_LIMIT} max={EQ_LIMIT} step={0.5} format={fmt} onStart={checkpoint} onChange={(high) => write({ ...eq, high }, false)} />
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">低音 200Hz 以下、中音 1kHz 附近、高音 3.5kHz 以上。配樂太悶就拉高高音，人聲太薄就加一點低音；調太多可能失真。預覽和匯出一致。</p>
    </Section>
  );
}

/** 人聲壓縮器：把忽大忽小的聲音壓得比較平均 */
export function CompSection({ kind, id }: { kind: 'clip' | 'audio'; id: string }) {
  const item = useEditor((s) => (kind === 'clip' ? s.data.clips : s.data.audio).find((c) => c.id === id)) as { comp?: number } | undefined;
  if (!item) return null;
  const { commit, live, checkpoint } = useEditor.getState();
  const write = (amount: number, record: boolean) => {
    if (!ensureUnlocked(trackOf({ type: kind, id }, useEditor.getState().data))) return;
    const key = kind === 'clip' ? 'clips' : 'audio';
    const value = normalizeComp(amount);
    (record ? commit : live)((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((c) => (c.id === id ? { ...c, comp: value } : c)) }));
  };
  return (
    <Section title="人聲壓縮（讓大小聲更平均）">
      <Slider label="壓縮強度" value={item.comp ?? 0} min={0} max={100} format={(v) => (v ? `${v}%` : '關')} onStart={checkpoint} onChange={(v) => write(v, false)} />
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">說話忽大忽小、靠麥克風遠近時用：大聲的部分壓小，再把整體補回音量，聽起來比較平均。拉太高會讓背景雜音也被放大，建議先用「降噪」。預覽和匯出一致。</p>
    </Section>
  );
}
