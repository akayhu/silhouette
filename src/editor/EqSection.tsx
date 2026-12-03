import { normalizeTone, PAN_PRESETS, PITCH_LIMIT, type Tone } from '../lib/tone';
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

/** 變調與聲像：影片原聲和音訊片段都能用 */
export function ToneSection({ kind, id }: { kind: 'clip' | 'audio'; id: string }) {
  const item = useEditor((s) => (kind === 'clip' ? s.data.clips : s.data.audio).find((c) => c.id === id)) as { tone?: Tone } | undefined;
  if (!item) return null;
  const tone = normalizeTone(item.tone) ?? {};
  const { commit, live, checkpoint } = useEditor.getState();
  const write = (next: Tone, record: boolean) => {
    if (!ensureUnlocked(trackOf({ type: kind, id }, useEditor.getState().data))) return;
    const key = kind === 'clip' ? 'clips' : 'audio';
    const value = normalizeTone(next);
    (record ? commit : live)((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((c) => (c.id === id ? { ...c, tone: value } : c)) }));
  };
  const panId = PAN_PRESETS.find((p) => (p.tone.pan ?? 0) === (tone.pan ?? 0) && p.tone.panTo === tone.panTo)?.id ?? '';
  return (
    <Section title="變調與聲像">
      <div data-testid="tone-section">
        <Slider label="音高" value={tone.pitch ?? 0} min={-PITCH_LIMIT} max={PITCH_LIMIT} step={1} format={(v) => (v > 0 ? `+${v} 半音` : v < 0 ? `${v} 半音` : '原音')} onStart={checkpoint} onChange={(pitch) => write({ ...tone, pitch }, false)} />
        <div className="mb-1 mt-3 text-xs font-bold text-ink-soft">聲像（左右聲道）</div>
        <Chips options={[...(panId ? [] : [{ id: '', label: '自訂' }]), ...PAN_PRESETS.map((p) => ({ id: p.id, label: p.label }))]} value={panId} onChange={(v) => { const p = PAN_PRESETS.find((x) => x.id === v); if (p) write({ pitch: tone.pitch, ...p.tone }, true); }} />
        <div className="mt-3">
          <Slider label="左右位置" value={Math.round((tone.pan ?? 0) * 100)} min={-100} max={100} format={(v) => (v === 0 ? '置中' : v < 0 ? `偏左 ${-v}%` : `偏右 ${v}%`)} onStart={checkpoint} onChange={(v) => write({ ...tone, pan: v / 100, panTo: undefined }, false)} />
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">變調不改變速度，小幅度（±3 半音）最自然，調太多會有機械感。聲像要用耳機聽才明顯；「由左滑到右」會在片段播放期間慢慢移動。預覽和匯出一致。</p>
    </Section>
  );
}
