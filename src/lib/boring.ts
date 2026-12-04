/** 畫面太平的段落：長時間畫面幾乎沒變，容易讓人滑掉。只看畫面變化量，不是看得懂內容 */

export interface MotionWindow {
  start: number;
  end: number;
  /** 畫面變化量（越大動越多） */
  motion: number;
  /** 這段有人在說話 */
  speaking: boolean;
}

export type BoringFix = 'zoom' | 'broll' | 'speed';

export interface BoringRange {
  start: number;
  end: number;
  fix: BoringFix;
  /** 跟全片平常的變化量比，剩幾成 */
  ratio: number;
}

export const FIX_LABELS: Record<BoringFix, string> = { zoom: '加慢慢放大', broll: '插入空鏡', speed: '加快一點' };

const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : 0);

/** 連續偏靜的視窗合成一段，長度要夠；有人說話的建議加運鏡，沒人說話的建議插空鏡或加速 */
export function findBoring(windows: MotionWindow[], opts: { ratio?: number; minSec?: number } = {}): BoringRange[] {
  const ratio = opts.ratio ?? 0.4;
  const minSec = opts.minSec ?? 5;
  if (windows.length < 3) return [];
  const mid = median(windows.map((w) => w.motion));
  if (mid <= 0) return [];
  const out: BoringRange[] = [];
  let run: MotionWindow[] = [];
  const flush = () => {
    if (run.length) {
      const start = run[0].start;
      const end = run[run.length - 1].end;
      if (end - start >= minSec) {
        const speaking = run.filter((w) => w.speaking).length / run.length >= 0.5;
        const avg = run.reduce((n, w) => n + w.motion, 0) / run.length;
        out.push({ start, end, fix: speaking ? 'zoom' : end - start >= 8 ? 'speed' : 'broll', ratio: avg / mid });
      }
    }
    run = [];
  };
  for (const w of windows) {
    if (w.motion <= mid * ratio) run.push(w);
    else flush();
  }
  flush();
  return out;
}
