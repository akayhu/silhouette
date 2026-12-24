import { useRef } from 'react';
import type { CaptionStyle } from '../lib/types';
import { userCaptionStyle } from '../lib/timeline';

export type FrameBg = 'dark' | 'light' | 'image';
const BG: Record<Exclude<FrameBg, 'image'>, string> = { dark: 'linear-gradient(150deg,#4a5578,#a78b7d)', light: 'linear-gradient(150deg,#f3efe6,#d9d3c4)' };

/** 用真實比例、真實文字畫出樣式（近似：字型、大小、描邊、陰影、位置）；滑過時播一下進場動畫 */
export function StyleFrame({ style, text, ratio, bg = 'dark', image, hoverAnim = false }: { style: Partial<CaptionStyle>; text: string; ratio: string; bg?: FrameBg; image?: string | null; hoverAnim?: boolean }) {
  const full = { ...userCaptionStyle(), ...style };
  const sh = full.shadow;
  const cq = (n: number) => `${n / 10.8}cqh`;
  const ref = useRef<HTMLSpanElement>(null);
  const play = () => {
    const el = ref.current;
    if (!hoverAnim || !el || typeof el.animate !== 'function') return;
    const base = 'translate(-50%,-50%)';
    const frames: Record<string, Keyframe[]> = {
      pop: [{ transform: `${base} scale(0.4)`, opacity: 0 }, { transform: `${base} scale(1.12)`, opacity: 1, offset: 0.7 }, { transform: `${base} scale(1)` }],
      fade: [{ opacity: 0, transform: base }, { opacity: 1, transform: base }],
      slide: [{ transform: `${base} translateY(60%)`, opacity: 0 }, { transform: base, opacity: 1 }],
      typewriter: [{ clipPath: 'inset(0 100% 0 0)', transform: base }, { clipPath: 'inset(0 0 0 0)', transform: base }],
    };
    const k = frames[full.animation];
    if (k) el.animate(k, { duration: 550, easing: 'ease-out' });
  };
  return (
    <div onMouseEnter={play} className="relative w-full overflow-hidden rounded-lg" style={{ aspectRatio: ratio, containerType: 'size', background: bg === 'image' && image ? `center / cover url(${image})` : BG[bg === 'image' ? 'dark' : bg] }} aria-hidden>
      <span ref={ref} className="absolute leading-tight" style={{ whiteSpace: 'pre', textAlign: 'center',
        left: `${(full.x ?? 0.5) * 100}%`, top: `${full.y * 100}%`, transform: 'translate(-50%,-50%)',
        fontFamily: `"${full.font}", "Noto Sans TC", sans-serif`, fontWeight: full.bold ? 900 : 500, fontSize: cq(full.size), color: full.color,
        background: full.background ?? undefined, padding: full.background ? `0 ${cq(full.size * 0.25)}` : undefined, borderRadius: full.background ? cq(full.size * 0.15) : undefined,
        WebkitTextStroke: full.background ? undefined : `${cq(Math.max(3, full.size / 8))} ${full.stroke}`, paintOrder: 'stroke',
        textShadow: sh ? `${cq(Math.cos((sh.angle * Math.PI) / 180) * sh.distance * 0.3)} ${cq(Math.sin((sh.angle * Math.PI) / 180) * sh.distance * 0.3)} ${cq(sh.blur * 0.3)} ${sh.color}` : undefined,
      }}>{text}</span>
    </div>
  );
}
