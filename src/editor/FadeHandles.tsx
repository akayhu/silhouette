import type { PointerEvent as RPointerEvent } from 'react';
import { beatTimes, type Beat } from '../lib/beats';
import type { AudioClip } from '../lib/types';

/** 音訊片段上的淡入淡出斜線和可拖曳的圓點；圓點在滑過或選取片段時比較明顯 */
export function FadeHandles({ clip, zoom, selected, onDown }: { clip: AudioClip; zoom: number; selected: boolean; onDown: (e: RPointerEvent, side: 'fadeIn' | 'fadeOut') => void }) {
  const length = (clip.out - clip.in) / (clip.speed ?? 1);
  const width = length * zoom;
  // 太窄的片段放不下兩個圓點，用右側面板調整就好
  if (width < 48) return null;
  return (
    <>
      {(['fadeIn', 'fadeOut'] as const).map((side) => {
        const value = clip[side] ?? 0;
        const px = Math.min(width / 2, value * zoom);
        const label = side === 'fadeIn' ? '淡入' : '淡出';
        // 沒有淡化時圓點稍微往內縮，才不會和左右裁剪的把手疊在一起
        const offset = Math.max(12, px) - 5;
        return (
          <div key={side}>
            {value > 0 && (
              <svg className={`pointer-events-none absolute inset-y-0 z-[5] h-full ${side === 'fadeIn' ? 'left-0' : 'right-0'}`} width={px} viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden>
                <path d={side === 'fadeIn' ? 'M0 0H10L0 10Z' : 'M10 0H0L10 10Z'} fill="rgba(0,0,0,0.28)" />
              </svg>
            )}
            <span
              role="slider"
              aria-label={`拖曳調整${label}`}
              aria-valuenow={value}
              title={`${label} ${value.toFixed(1)} 秒（拖曳調整）`}
              data-testid={`fade-${side}`}
              className={`absolute top-0 z-20 size-2.5 cursor-ew-resize rounded-full border border-white bg-[#0d6b52] ${value > 0 || selected ? '' : 'opacity-0 group-hover:opacity-100'}`}
              style={side === 'fadeIn' ? { left: offset } : { right: offset }}
              onPointerDown={(e) => onDown(e, side)}
            />
          </div>
        );
      })}
    </>
  );
}

/** 音訊片段上的拍點短線；縮太小時線會黏在一起，就不畫 */
export function BeatTicks({ clip, beat, zoom }: { clip: AudioClip; beat: Beat; zoom: number }) {
  if ((60 / beat.bpm / (clip.speed ?? 1)) * zoom < 6) return null;
  return (
    <>
      {beatTimes(clip, beat).map((t) => (
        <span key={t} className="pointer-events-none absolute bottom-0 z-[6] h-2.5 w-px bg-[#7a3d00]" style={{ left: (t - clip.start) * zoom }} data-testid="beat-tick" aria-hidden />
      ))}
    </>
  );
}
