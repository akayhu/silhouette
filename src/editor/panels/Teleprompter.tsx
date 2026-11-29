import { useEffect, useRef, useState } from 'react';
import { Chips } from '../Inspector';
import { useEditor } from '../store';

/** 捲動速度（像素／秒） */
const SPEEDS = [
  { id: 12, label: '慢' },
  { id: 22, label: '中' },
  { id: 36, label: '快' },
];

/** 提詞機：平常是貼講稿的欄位，錄音時（active）換成大字並自動往上捲 */
export function Teleprompter({ active, scrolling, take }: { active: boolean; scrolling: boolean; take: number }) {
  const [script, setScript] = useState('');
  const [speed, setSpeed] = useState(22);
  const box = useRef<HTMLDivElement>(null);
  const captions = useEditor((s) => s.data.captions);
  const hasSpeech = captions.some((c) => !c.role);

  // 每次重錄從頭開始
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [take, active]);

  useEffect(() => {
    const el = box.current;
    if (!scrolling || !el) return;
    let frame = 0;
    let position = el.scrollTop;
    let last = performance.now();
    const step = (now: number) => {
      // 使用者自己捲動過就從新的位置接著走
      if (Math.abs(el.scrollTop - position) > 2) position = el.scrollTop;
      position += (speed * (now - last)) / 1000;
      last = now;
      el.scrollTop = position;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [scrolling, speed, take]);

  const fill = () =>
    setScript(
      captions
        .filter((c) => !c.role)
        .sort((a, b) => a.start - b.start)
        .map((c) => c.text)
        .join('\n'),
    );

  if (active) {
    if (!script.trim()) return null;
    return (
      <div ref={box} className="mt-3 h-44 overflow-y-auto rounded-xl bg-[#16171b] px-3 py-4 text-xl leading-relaxed font-bold text-white" aria-label="提詞機">
        {/* 只在句尾和換行分段，不照字幕長度硬切，讀起來比較順 */}
        {script.split(/(?<=[。！？!?])|\n+/).filter((line) => line.trim()).map((line, i) => (
          <p key={i} className="mb-2">{line.trim()}</p>
        ))}
        <div className="h-32" aria-hidden />
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-soft">提詞稿（選填）</span>
        {hasSpeech && (
          <button className="text-[11px] font-bold text-brand hover:underline" onClick={fill}>
            帶入目前字幕
          </button>
        )}
      </div>
      <textarea
        value={script}
        onChange={(e) => setScript(e.target.value)}
        placeholder="貼上要唸的稿子，錄音時會放大並自動往上捲"
        aria-label="提詞稿"
        className="h-20 w-full resize-none rounded-xl border border-line bg-surface p-2.5 text-sm outline-none focus:border-brand"
      />
      {script.trim() && (
        <div className="mt-1.5">
          <Chips options={SPEEDS} value={speed} onChange={setSpeed} />
        </div>
      )}
    </div>
  );
}
