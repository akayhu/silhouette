import { useState } from 'react';
import { allHave, applySpan, type CaptionSpan } from '../lib/captionSpans';
import type { Caption } from '../lib/types';
import { useEditor } from './store';

/** 部分文字樣式：在上面的字幕文字框選幾個字，再按這裡的按鈕變色或加粗 */
export function SpanTools({ caption }: { caption: Caption }) {
  const [color, setColor] = useState('#ff3b30');
  const [hint, setHint] = useState('');
  const length = [...caption.text].length;

  // 文字框的選取位置是 UTF-16 的位置，換成「第幾個字」；找不到文字框或沒選字就回 null
  const selection = (): [number, number] | null => {
    const box = document.querySelector<HTMLTextAreaElement>('[data-testid="caption-text"]');
    if (!box) return null;
    const a = [...box.value.slice(0, box.selectionStart ?? 0)].length;
    const b = [...box.value.slice(0, box.selectionEnd ?? 0)].length;
    return b > a ? [a, b] : null;
  };
  const apply = (make: (sel: [number, number], spans: CaptionSpan[] | undefined) => CaptionSpan[] | undefined) => {
    const sel = selection();
    if (!sel) return setHint('先在上面的文字框選取要變化的字');
    setHint('');
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((x) => (x.id === caption.id ? { ...x, spans: make(sel, x.spans) } : x)) }));
  };

  const btn = 'rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:border-brand';
  return (
    <div className="mt-2" data-testid="span-tools">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-ink-soft">選取的字</span>
        <input type="color" aria-label="選取文字的顏色" value={color} onChange={(e) => setColor(e.target.value)} className="h-7 w-8 cursor-pointer rounded border border-line" />
        <button type="button" className={btn} data-testid="span-color" onMouseDown={(e) => e.preventDefault()} onClick={() => apply(([a, b], spans) => applySpan(spans, length, a, b, { color }))}>
          變色
        </button>
        <button type="button" className={`${btn} font-black`} data-testid="span-bold" onMouseDown={(e) => e.preventDefault()} onClick={() => apply(([a, b], spans) => applySpan(spans, length, a, b, { bold: !allHave(spans, length, a, b, 'bold') }))}>
          B 加粗
        </button>
        <button type="button" className={btn} data-testid="span-clear" onMouseDown={(e) => e.preventDefault()} onClick={() => apply(([a, b], spans) => applySpan(spans, length, a, b, { color: null, bold: null }))}>
          清除
        </button>
        {caption.spans?.length ? <span className="text-[11px] text-ink-mute">已設定 {caption.spans.length} 段</span> : null}
      </div>
      {hint && <p className="mt-1 text-[11px] text-sun">{hint}</p>}
    </div>
  );
}
