import { useState } from 'react';
import { Loader2, ScanSearch, Trash2 } from 'lucide-react';
import { uid } from '../../lib/format';
import { segmentOf } from '../../lib/noiseAudio';
import { envFromRegions, makeNoiseSample, parseNoiseSamples, scanNoise, type NoiseRegion, type NoiseSample } from '../../lib/noiseExtra';
import type { ClipDenoise, MediaItem } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { EnvelopeEditor } from '../EnvelopeEditor';

const SAMPLE_KEY = 'silhouette.noiseSamples';
const SCAN_SECONDS = 600;
const head = 'text-xs font-extrabold text-ink-soft';
const hint = 'mt-1 text-[11px] leading-relaxed text-ink-mute';

interface Props {
  denoise?: ClipDenoise;
  target: { in: number; out: number; start: number; speed: number };
  set: (patch: Partial<ClipDenoise> | undefined) => void;
  getSound: () => { media: MediaItem; from: number; to: number };
  seek: (t: number) => void;
}

/** 降噪強度曲線，加上整段掃描：找出雜音變大的區段，勾選後只在那些地方降噪 */
export function EnvSection({ denoise, target, set, getSound, seek }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<(NoiseRegion & { on: boolean })[] | null>(null);
  const scan = async () => {
    setBusy(true);
    try {
      const s = getSound();
      const { samples, sr } = await segmentOf(s.media.url, s.from, Math.min(s.to, s.from + SCAN_SECONDS));
      const regions = scanNoise(samples, sr, 1, 6);
      setFound(regions.map((r) => ({ ...r, on: true })));
      if (!regions.length) toast('整段的雜音很平均，沒有哪一段特別吵', 'info');
    } catch (error) {
      toast((error as Error).message, 'error');
    }
    setBusy(false);
  };
  const apply = () => {
    const chosen = (found ?? []).filter((r) => r.on);
    const total = Math.max(...(found ?? []).map((r) => r.to), 0);
    const len = Math.min(SCAN_SECONDS, target.out - target.in);
    set({ env: envFromRegions(chosen, target.in, Math.max(len, total)) });
    toast(`只在勾選的 ${chosen.length} 段降噪，其他地方維持原聲`, 'success');
  };
  return (
    <div className="mt-5 border-t border-line pt-4" data-testid="denoise-env">
      <div className={head}>降噪強度曲線與分段掃描</div>
      <div className="mt-2">
        <EnvelopeEditor env={denoise?.env} from={target.in} to={target.out} max={1} label="降噪強度曲線" testId="denoise-env-editor" onSave={(next) => set({ env: next })} />
      </div>
      <p className={hint}>曲線 100% = 完整降噪，0% = 原聲；曲線是在降噪後與原聲之間漸變。</p>
      <Button variant="secondary" size="sm" className="mt-2 w-full" data-testid="noise-scan" disabled={busy} onClick={() => void scan()}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />} {busy ? '掃描中…' : '掃描整段，找出特別吵的地方'}
      </Button>
      {found && found.length > 0 && (
        <div className="mt-2 rounded-xl border border-line p-2">
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {found.map((r, i) => (
              <div key={i} className="flex items-center gap-2 text-[11px] font-bold">
                <input type="checkbox" data-testid={`region-${i}`} checked={r.on} onChange={(e) => setFound(found.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} aria-label={`第 ${i + 1} 段`} />
                <button className="flex-1 text-left" onClick={() => seek(target.start + r.from / target.speed)}>
                  {r.from.toFixed(0)}–{r.to.toFixed(0)} 秒（底噪 {r.floorDb} dB）
                </button>
              </div>
            ))}
          </div>
          <Button size="sm" className="mt-2 w-full" data-testid="region-apply" disabled={!found.some((r) => r.on)} onClick={apply}>
            只在勾選的 {found.filter((r) => r.on).length} 段降噪
          </Button>
        </div>
      )}
      {denoise?.env && (
        <button className="mt-1 text-[11px] font-bold text-brand" data-testid="env-clear" onClick={() => set({ env: undefined })}>
          清除曲線（整段都降噪）
        </button>
      )}
    </div>
  );
}

const load = (): NoiseSample[] => {
  try {
    return parseNoiseSamples(localStorage.getItem(SAMPLE_KEY));
  } catch {
    return [];
  }
};

/** 我的雜音：把取好的雜音樣本存起來，套到同一場景的其他片段 */
export function NoiseLibrary({ denoise, set }: Pick<Props, 'denoise' | 'set'>) {
  const toast = useToast();
  const [list, setList] = useState<NoiseSample[]>(load);
  const [name, setName] = useState('');
  const save = (next: NoiseSample[]) => {
    setList(next);
    try {
      localStorage.setItem(SAMPLE_KEY, JSON.stringify(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
  };
  return (
    <div className="mt-3" data-testid="noise-library">
      <div className={head}>我的雜音</div>
      <div className="mt-2 flex gap-2">
        <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="例如：客廳冷氣" aria-label="我的雜音名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          size="sm"
          data-testid="noise-save"
          disabled={!denoise?.noise}
          onClick={() => {
            const sample = makeNoiseSample(uid(), name || `我的雜音 ${list.length + 1}`, denoise!.noise!);
            save([sample, ...list].slice(0, 20));
            setName('');
            toast(`已存成「${sample.name}」`, 'success');
          }}
        >
          存下目前的
        </Button>
      </div>
      {list.map((s) => (
        <div key={s.id} className="mt-1.5 flex items-center gap-2 rounded-xl border border-line p-1.5 pl-3">
          <button
            className="min-w-0 flex-1 truncate text-left text-xs font-bold"
            data-testid={`noise-use-${s.id}`}
            onClick={() => (set({ noise: structuredClone(s.noise), subtract: denoise?.subtract || 60 }), toast(`已套用「${s.name}」`, 'success'))}
          >
            {s.name}
          </button>
          <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除我的雜音 ${s.name}`} onClick={() => save(list.filter((x) => x.id !== s.id))}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <p className={hint}>同一個房間、同一台冷氣的雜音只要取樣一次。只存在這台裝置。</p>
    </div>
  );
}
