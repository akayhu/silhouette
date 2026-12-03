import { useEffect, useState } from 'react';
import { Modal } from '../components/ui';
import { ACTIONS, comboFromEvent, comboKeys, comboOf, findConflict, type ActionId } from '../lib/shortcuts';
import { useShortcuts } from './shortcutStore';
import { trackOf } from '../lib/timeline';
import { notify } from '../components/ui';
import { ensureUnlocked } from './locks';
import { useEditor } from './store';

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const SHORTCUTS: { group: string; items: [string[], string][] }[] = [
  {
    group: '播放',
    items: [
      [['←', '→'], '前後移動一格（按住 Shift 移動 1 秒）'],
      [['↑', '↓'], '跳到上一個／下一個剪接點'],
      [['Alt', '←↑↓→'], '把選取的字幕、貼紙、疊加在畫面上微調位置（加 Shift 一次移多一點）'],
      [['Home'], '跳到開頭'],
      [['End'], '跳到結尾'],
    ],
  },
  {
    group: '字幕對時',
    items: [
      [['['], '把目前字幕的開始時間設成播放頭位置'],
      [[']'], '把目前字幕的結束時間設成播放頭位置'],
    ],
  },
  {
    group: '編輯',
    items: [
      [['Delete'], '刪除選取的項目'],
      [[mod, 'C'], '複製選取的項目'],
      [[mod, 'V'], '貼在播放頭位置（影片片段插在目前這段後面）'],
      [[mod, 'A'], '全選'],
      [['Esc'], '取消選取'],
      [[mod, 'Z'], '復原'],
      [['Shift', mod, 'Z'], '重做'],
    ],
  },
  {
    group: '字幕校對與文字剪輯',
    items: [
      [['Enter'], '字幕清單：跳到下一句'],
      [['Shift', 'Enter'], '字幕清單：換行'],
      [[mod, 'Enter'], '字幕清單：依文字游標拆句'],
      [['Delete'], '文字剪輯：剪掉選取的字'],
    ],
  },
  { group: '其他', items: [[['?'], '打開這份快捷鍵說明']] },
];

/**
 * 「目前字幕」：選取中的字幕；沒有選取就用播放頭所在的那句；
 * 播放頭剛好在兩句之間時，設開始找下一句、設結束找上一句。
 */
function currentCaption(edge: 'start' | 'end') {
  const { selection, data, time } = useEditor.getState();
  if (selection?.type === 'caption') return data.captions.find((c) => c.id === selection.id);
  const plain = data.captions.filter((c) => !c.role);
  const under = plain.find((c) => time >= c.start && time < c.end);
  if (under) return under;
  return edge === 'start'
    ? plain.filter((c) => c.start >= time).sort((a, b) => a.start - b.start)[0]
    : plain.filter((c) => c.end <= time).sort((a, b) => b.end - a.end)[0];
}

/** [ 與 ]：把目前字幕的開始或結束時間設成播放頭位置 */
export function setCaptionEdge(edge: 'start' | 'end') {
  const { data, time, commit, select } = useEditor.getState();
  const c = currentCaption(edge);
  if (!c) return notify('播放頭附近沒有字幕', 'info');
  if (!ensureUnlocked(trackOf({ type: 'caption', id: c.id }, data))) return;
  const t = Math.round(time * 1000) / 1000;
  if (edge === 'start' && t > c.end - 0.1) return notify('開始時間要比結束早至少 0.1 秒', 'error');
  if (edge === 'end' && t < c.start + 0.1) return notify('結束時間要比開始晚至少 0.1 秒', 'error');
  commit((d) => ({ ...d, captions: d.captions.map((x) => (x.id === c.id ? { ...x, [edge]: t } : x)) }));
  select({ type: 'caption', id: c.id });
}

function Key({ k }: { k: string }) {
  return <kbd className="inline-grid min-w-6 place-items-center rounded-md border border-line bg-sunken px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink">{k}</kbd>;
}

const modLabel = mod;

/** 一個可以改的快捷鍵：按「改」後按想要的鍵，Esc 取消 */
function EditableRow({ id }: { id: ActionId }) {
  const overrides = useShortcuts((s) => s.overrides);
  const { set, reset } = useShortcuts.getState();
  const def = ACTIONS.find((a) => a.id === id)!;
  const combo = comboOf(id, overrides);
  const changed = !!overrides[id];
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') return setListening(false);
      const next = comboFromEvent(e);
      if (!next) return; // 只按了 Shift／⌘ 之類，繼續等
      const conflict = findConflict(id, next, useShortcuts.getState().overrides);
      if (conflict) return setMessage(conflict);
      set(id, next);
      setMessage('');
      setListening(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, id, set]);

  return (
    <li className="py-1.5 text-sm" data-testid={`shortcut-${id}`}>
      <div className="flex items-center justify-between gap-3">
        <span>
          {def.label}
          {def.note && <span className="ml-1.5 text-[11px] text-ink-mute">{def.note}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {listening ? (
            <span className="rounded-md border border-brand bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">請按下想要的按鍵（Esc 取消）</span>
          ) : (
            comboKeys(combo, modLabel).map((k, j) => <Key key={j} k={k} />)
          )}
          <button type="button" onClick={() => (setMessage(''), setListening((v) => !v))} className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-brand hover:bg-brand-soft" aria-label={`修改「${def.label}」的快捷鍵`}>
            改
          </button>
          {changed && !listening && (
            <button type="button" onClick={() => (reset(id), setMessage(''))} className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-ink-mute hover:bg-sunken" aria-label={`還原「${def.label}」的預設快捷鍵`}>
              還原
            </button>
          )}
        </span>
      </div>
      {message && <p role="alert" className="mt-1 text-[11px] font-semibold text-red-600">{message}</p>}
    </li>
  );
}

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const anyChanged = useShortcuts((s) => Object.keys(s.overrides).length > 0);
  return (
    <Modal open={open} onClose={onClose} width="max-w-lg">
      <h2 className="text-xl font-extrabold">快捷鍵</h2>
      <p className="mt-1 text-sm text-ink-soft">在文字輸入框以外的地方使用；隨時按 ? 打開這份說明。可以自己改的按鍵旁邊有「改」，設定只存在這台電腦的瀏覽器。</p>
      <div className="mt-4 max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        <section>
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-ink-mute">可以自訂</h3>
            {anyChanged && (
              <button type="button" onClick={() => useShortcuts.getState().resetAll()} className="text-[11px] font-bold text-brand hover:underline">
                全部還原預設
              </button>
            )}
          </div>
          <ul className="mt-1.5 divide-y divide-line">
            {ACTIONS.map((a) => (
              <EditableRow key={a.id} id={a.id} />
            ))}
          </ul>
        </section>
        {SHORTCUTS.map((g) => (
          <section key={g.group}>
            <h3 className="text-xs font-bold text-ink-mute">{g.group}（固定）</h3>
            <ul className="mt-1.5 divide-y divide-line">
              {g.items.map(([keys, label], i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                  <span>{label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {keys.map((k, j) => (
                      <Key key={j} k={k} />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
