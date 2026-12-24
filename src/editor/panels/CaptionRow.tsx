import { useEffect, useRef, useState, type RefCallback } from 'react';
import type { Caption } from '../../lib/types';
import { formatCaptionTime, parseEditTime } from '../../lib/captions';

function TimeField({ value, label, disabled, save, error }: { value: number; label: string; disabled: boolean; save: (time: number) => void; error: (message: string) => void }) {
  const [text, setText] = useState(formatCaptionTime(value));
  const cancel = useRef(false);
  useEffect(() => setText(formatCaptionTime(value)), [value]);
  return <input aria-label={label} title="秒數或 00:00:01.250" value={text} disabled={disabled}
    className="min-w-0 w-full rounded border border-line bg-surface px-1 py-1 font-mono text-[10px] outline-none focus:border-brand disabled:opacity-50"
    onChange={(e) => setText(e.target.value)} onFocus={() => { cancel.current = false; }}
    onBlur={() => {
      if (cancel.current) return;
      try { const next = parseEditTime(text); if (next !== value) save(next); setText(formatCaptionTime(next)); }
      catch (e) { error(e instanceof Error ? e.message : '時間無效'); setText(formatCaptionTime(value)); }
    }}
    onKeyDown={(e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      if (e.key === 'Escape') { cancel.current = true; setText(formatCaptionTime(value)); e.currentTarget.blur(); }
    }} />;
}

export interface RowOps {
  del: () => void;
  dup: () => void;
  mergePrev?: () => void;
  mergeNext?: () => void;
  nudge: (delta: number) => void;
  play: () => void;
  playing: boolean;
  toggleReviewed: () => void;
}

export function CaptionRow({ caption: c, number, checked, active, locked, inputRef, toggle, focus, change, changeTranslation, split, next, retime, error, blur, tags = [], current = false, cps, ops }: {
  tags?: string[]; current?: boolean; cps?: number; ops?: RowOps;
  caption: Caption; number: number; checked: boolean; active: boolean; locked: boolean;
  inputRef: RefCallback<HTMLTextAreaElement>; toggle: () => void; focus: () => void; change: (text: string) => void; changeTranslation: (text: string) => void;
  split: () => void; next: () => void; blur: () => void; retime: (start: number, end: number) => void; error: (text: string) => void;
}) {
  return <li data-caption-id={c.id} data-testid={`cap-row-${number}`} className={`rounded-xl border p-2 ${active || checked ? 'border-brand bg-brand-soft/30' : current ? 'border-brand/40 bg-sunken/60' : 'border-line'} ${c.reviewed ? 'opacity-70' : ''}`}>
    <div className="mb-1.5 flex items-center gap-2 text-[11px] text-ink-soft">
      <input type="checkbox" checked={checked} disabled={locked} onChange={toggle} aria-label={`勾選第 ${number} 句`} className="accent-brand" />
      <button className="font-bold text-brand" onClick={focus}>第 {number} 句{c.role === 'flower' ? '・花字' : c.role === 'card' ? '・圖卡' : ''}</button>
      <button disabled={locked} className="ml-auto rounded px-2 py-1 font-bold hover:bg-sunken disabled:opacity-40" onMouseDown={(e) => e.preventDefault()} onClick={split}>依游標拆句</button>
    </div>
    {(tags.length > 0 || cps !== undefined) && (
      <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px]" data-testid={`cap-tags-${number}`}>
        {tags.map((t) => <span key={t} className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">{t}</span>)}
        {cps !== undefined && <span className="text-ink-mute">{cps} 字/秒</span>}
        {c.reviewed && <span className="rounded bg-mint/20 px-1.5 py-0.5 font-bold text-mint">已校對</span>}
      </div>
    )}
    <textarea ref={inputRef} aria-label={`第 ${number} 句字幕文字`} value={c.text} rows={2} disabled={locked}
      className="w-full resize-y rounded-md bg-transparent px-1 py-1 text-sm leading-relaxed outline-none focus:bg-surface disabled:opacity-50"
      onFocus={focus} onBlur={blur} onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.key !== 'Enter') return;
        if (e.metaKey || e.ctrlKey) { e.preventDefault(); split(); }
        else if (!e.shiftKey) { e.preventDefault(); next(); }
      }} />
    {c.translation !== undefined && (
      <div className="mt-1 flex items-start gap-1.5 border-t border-dashed border-line pt-1">
        <span className="mt-1 shrink-0 rounded bg-sunken px-1 text-[10px] font-bold text-ink-soft">英文</span>
        <textarea aria-label={`第 ${number} 句英文翻譯`} value={c.translation} disabled={locked} rows={1} placeholder="英文翻譯（留空就不顯示）"
          className="min-w-0 flex-1 resize-y rounded-md bg-transparent px-1 py-0.5 text-xs leading-relaxed text-ink-soft outline-none focus:bg-surface focus:text-ink disabled:opacity-50"
          onFocus={focus} onBlur={blur} onChange={(e) => changeTranslation(e.target.value)} />
      </div>
    )}
    {ops && (
      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] font-bold text-ink-soft" data-testid={`cap-ops-${number}`}>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand" data-testid={`cap-play-${number}`} onClick={ops.play}>{ops.playing ? '停止' : '播放這句'}</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked} data-testid={`cap-reviewed-${number}`} aria-pressed={!!c.reviewed} onClick={ops.toggleReviewed}>{c.reviewed ? '取消已校對' : '標為已校對'}</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked} data-testid={`cap-dup-${number}`} onClick={ops.dup}>複製</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-coral disabled:opacity-40" disabled={locked} data-testid={`cap-del-${number}`} onClick={ops.del}>刪除</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked || !ops.mergePrev} data-testid={`cap-mprev-${number}`} onClick={ops.mergePrev}>併上一句</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked || !ops.mergeNext} data-testid={`cap-mnext-${number}`} onClick={ops.mergeNext}>併下一句</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked} aria-label="提早 0.1 秒" data-testid={`cap-early-${number}`} onClick={() => ops.nudge(-0.1)}>◀ 0.1</button>
        <button type="button" className="rounded bg-sunken px-1.5 py-1 hover:text-brand disabled:opacity-40" disabled={locked} aria-label="延後 0.1 秒" data-testid={`cap-late-${number}`} onClick={() => ops.nudge(0.1)}>0.1 ▶</button>
      </div>
    )}
    <div className="mt-1 grid grid-cols-[auto_1fr_auto_1fr] items-center gap-1.5">
      <span className="text-[10px] text-ink-mute">始</span><TimeField value={c.start} label={`第 ${number} 句開始時間`} disabled={locked} save={(start) => retime(start, c.end)} error={error} />
      <span className="text-[10px] text-ink-mute">終</span><TimeField value={c.end} label={`第 ${number} 句結束時間`} disabled={locked} save={(end) => retime(c.start, end)} error={error} />
    </div>
  </li>;
}
