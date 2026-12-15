import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { junctionRows, makePreset, parsePresets, type Placed, type TransitionPreset } from '../../lib/transitionExtra';
import { EASE_LABELS } from '../../lib/transitionTools';
import { TRANSITION_TYPES, type LibraryTrack, type Transition } from '../../lib/types';
import { Button, useToast } from '../../components/ui';
import { uid } from '../../lib/format';

const PRESET_KEY = 'silhouette.transitionPresets';
const head = 'text-xs font-extrabold text-ink-soft';
const hint = 'mt-1 text-[11px] leading-relaxed text-ink-mute';

/** 每個接點的效果、長度與警告：被縮短、和前一個同款。點一下跳到那個接點 */
export function JunctionOverview({ placed, labels, select }: { placed: Placed[]; labels: Record<string, string>; select: (id: string) => void }) {
  const rows = junctionRows(placed);
  if (!rows.length) return null;
  const warn = rows.filter((r) => r.trimmed || r.repeat).length;
  return (
    <div className="mt-5 border-t border-line pt-4" data-testid="junction-overview">
      <div className={head}>轉場總覽{warn ? `（${warn} 個要看一下）` : ''}</div>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.id}>
            <button className="flex w-full items-center gap-2 rounded-lg border border-line px-2 py-1 text-left text-[11px] hover:border-ink-mute/40" data-testid={`ov-${r.n}`} onClick={() => select(r.id)}>
              <span className="w-6 shrink-0 font-bold text-ink-mute">{r.n}</span>
              <span className="min-w-0 flex-1 truncate font-bold">{r.type ? labels[r.type] ?? r.type : '直接切'}</span>
              {r.type && <span className="shrink-0 text-ink-mute">{(r.got ?? r.want ?? 0).toFixed(2)} 秒</span>}
              {r.trimmed && <span className="shrink-0 font-bold text-amber-700">縮短（原 {r.want?.toFixed(2)}）</span>}
              {r.repeat && <span className="shrink-0 font-bold text-amber-700">同上一個</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className={hint}>「縮短」是前後片段太短，轉場最多佔片段的一半；「同上一個」是連續兩個接點用了同一款。</p>
    </div>
  );
}

const loadPresets = (): TransitionPreset[] => {
  try {
    return parsePresets(localStorage.getItem(PRESET_KEY), TRANSITION_TYPES);
  } catch {
    return [];
  }
};

/** 我的轉場：效果＋長度＋速度＋音效存成名字，一鍵套到這個接點或全部接點 */
export function MyTransitions({
  current,
  soundId,
  labels,
  onApply,
}: {
  current?: Transition;
  soundId: string;
  labels: Record<string, string>;
  onApply: (p: TransitionPreset, scope: 'one' | 'all') => void;
}) {
  const toast = useToast();
  const [list, setList] = useState<TransitionPreset[]>(loadPresets);
  const [name, setName] = useState('');
  const save = (next: TransitionPreset[]) => {
    setList(next);
    try {
      localStorage.setItem(PRESET_KEY, JSON.stringify(next));
    } catch {
      /* 存不了就只在這次有效 */
    }
  };
  return (
    <div className="mt-5 border-t border-line pt-4" data-testid="my-transitions">
      <div className={head}>我的轉場</div>
      <div className="mt-2 flex gap-2">
        <input className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs" placeholder="取個名字" aria-label="我的轉場名稱" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          size="sm"
          data-testid="preset-save"
          disabled={!current}
          onClick={() => {
            const p = makePreset(uid(), name || `我的轉場 ${list.length + 1}`, current!, soundId || undefined);
            save([p, ...list].slice(0, 30));
            setName('');
            toast(`已存成「${p.name}」`, 'success');
          }}
        >
          存下這個接點的
        </Button>
      </div>
      {!current && <p className={hint}>先選一個有轉場的接點，才能存下它的設定。</p>}
      {list.map((p) => (
        <div key={p.id} className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-line p-1.5 pl-3 text-xs">
          <span className="min-w-0 flex-1 truncate font-bold">
            {p.name}
            <span className="ml-1 font-normal text-ink-mute">
              {labels[p.type] ?? p.type}・{p.duration.toFixed(2)} 秒{p.ease ? `・${EASE_LABELS[p.ease]}` : ''}{p.soundId ? '・有音效' : ''}
            </span>
          </span>
          <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-brand" data-testid={`preset-one-${p.id}`} onClick={() => onApply(p, 'one')}>
            這個
          </button>
          <button className="rounded px-1.5 py-0.5 text-[11px] font-bold text-brand" data-testid={`preset-all-${p.id}`} onClick={() => onApply(p, 'all')}>
            全部
          </button>
          <button className="rounded-lg p-1.5 text-ink-mute hover:bg-red-50 hover:text-red-600" aria-label={`刪除我的轉場 ${p.name}`} onClick={() => save(list.filter((x) => x.id !== p.id))}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <p className={hint}>只存在這台裝置。「這個」套到目前選的接點，「全部」套到全部接點。</p>
    </div>
  );
}

/** 全部接點用同一個音效 */
export function SoundForAll({ sounds, onApply }: { sounds: LibraryTrack[]; onApply: (id: string, onlyWithTransition: boolean) => void }) {
  const [id, setId] = useState('');
  const [only, setOnly] = useState(true);
  return (
    <div className="mt-3" data-testid="sound-all">
      <div className="text-xs font-bold">全部接點加同一個音效</div>
      <div className="mt-1 flex gap-2">
        <select className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 py-1.5 text-xs text-ink" aria-label="全部接點的音效" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">不加（拿掉全部接點音效）</option>
          {sounds.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <Button variant="secondary" size="sm" data-testid="sound-all-apply" onClick={() => onApply(id, only)}>
          套用
        </Button>
      </div>
      <label className="mt-1.5 flex items-center gap-2 text-[11px] font-bold">
        <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
        只加在有轉場的接點
      </label>
    </div>
  );
}
