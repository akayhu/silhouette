import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Repeat, SpellCheck, X } from 'lucide-react';
import { formatTime } from '../../lib/format';
import { Button } from '../../components/ui';
import { ensureUnlocked } from '../locks';
import { useEditor } from '../store';

/**
 * 校對模式：一句一句看。循環播放目前這句，直接改字，Enter 存檔並跳下一句，Alt＋↑／↓ 換句。
 * 適合辨識完之後逐句聽、逐句修。
 */
export function CaptionReview({ seek }: { seek: (t: number) => void }) {
  const captions = useEditor((s) => s.data.captions);
  const list = useMemo(() => captions.filter((c) => !c.role).sort((a, b) => a.start - b.start), [captions]);
  const [on, setOn] = useState(false);
  const [index, setIndex] = useState(0);
  const [loop, setLoop] = useState(true);
  const cur = list[Math.min(index, Math.max(0, list.length - 1))];
  const [draft, setDraft] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const curId = cur?.id;

  // 換句時帶入文字
  useEffect(() => {
    if (on && cur) setDraft(cur.text);
  }, [on, curId]);

  // 換句就跳到那句開頭並播放
  useEffect(() => {
    if (!on || !cur) return;
    seek(cur.start);
    useEditor.getState().setPlaying(true);
    useEditor.getState().select({ type: 'caption', id: cur.id });
  }, [on, curId]);

  // 循環：播到這句結尾就回到開頭；不循環就停在結尾
  useEffect(() => {
    if (!on || !cur) return;
    const { start, end } = cur;
    return useEditor.subscribe((s, prev) => {
      if (s.time === prev.time || !s.playing) return;
      if (s.time >= end - 0.03) {
        if (loop) seek(start);
        else useEditor.getState().setPlaying(false);
      }
    });
  }, [on, curId, loop]);

  // 離開校對模式就停播
  useEffect(() => () => void useEditor.getState().setPlaying(false), []);

  const save = () => {
    if (!cur || draft === cur.text) return true;
    if (!ensureUnlocked('caption')) return false;
    const id = cur.id;
    const text = draft;
    useEditor.getState().commit((d) => ({ ...d, captions: d.captions.map((c) => (c.id === id ? { ...c, text } : c)) }));
    return true;
  };
  const go = (to: number) => {
    if (!save()) return;
    setIndex(Math.max(0, Math.min(list.length - 1, to)));
  };

  if (!on) {
    return (
      <Button variant="secondary" size="sm" className="mt-2" disabled={!list.length} data-testid="review-start" onClick={() => { setIndex(0); setOn(true); }}>
        <SpellCheck className="size-3.5" /> 校對模式（逐句聽、逐句改）
      </Button>
    );
  }
  if (!cur) return null;
  return (
    <div className="mt-2 rounded-2xl border border-brand/30 bg-brand-soft/30 p-3" data-testid="review">
      <div className="flex items-center gap-2">
        <span className="text-xs font-extrabold" data-testid="review-pos">第 {index + 1}／{list.length} 句</span>
        <span className="text-[11px] tabular-nums text-ink-mute">{formatTime(cur.start, true)}–{formatTime(cur.end, true)}</span>
        <button type="button" className="ml-auto rounded p-1 text-ink-mute hover:bg-surface" aria-label="結束校對" data-testid="review-stop" onClick={() => { save(); useEditor.getState().setPlaying(false); setOn(false); }}><X className="size-4" /></button>
      </div>
      <textarea
        ref={field}
        aria-label="校對這句字幕"
        data-testid="review-text"
        rows={2}
        className="mt-2 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm outline-none focus:border-brand"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            go(index + 1);
          } else if (e.altKey && e.key === 'ArrowDown') {
            e.preventDefault();
            go(index + 1);
          } else if (e.altKey && e.key === 'ArrowUp') {
            e.preventDefault();
            go(index - 1);
          }
        }}
      />
      <div className="mt-2 flex items-center gap-1.5">
        <button type="button" className="rounded-lg bg-surface px-2 py-1.5 text-xs font-bold disabled:opacity-40" disabled={index === 0} data-testid="review-prev" onClick={() => go(index - 1)}><ChevronLeft className="inline size-3.5" /> 上一句</button>
        <button type="button" className="rounded-lg bg-brand px-2 py-1.5 text-xs font-bold text-white disabled:opacity-40" disabled={index >= list.length - 1} data-testid="review-next" onClick={() => go(index + 1)}>下一句 <ChevronRight className="inline size-3.5" /></button>
        <button type="button" aria-pressed={loop} data-testid="review-loop" className={`ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold ${loop ? 'bg-brand-soft text-brand' : 'bg-surface text-ink-soft'}`} onClick={() => setLoop(!loop)}><Repeat className="size-3.5" /> 循環這句</button>
      </div>
      <p className="mt-1.5 text-[11px] text-ink-mute">Enter 存檔並跳下一句，Shift＋Enter 換行，Alt＋↑／↓ 換句。</p>
    </div>
  );
}
