/** 剪輯節奏報告：每個時段的語速與跳接密度，找出太拖或太趕的區段 */
export interface PaceCaption {
  start: number;
  end: number;
  text: string;
  role?: string;
}

export interface PaceBucket {
  start: number;
  end: number;
  /** 每秒幾個字 */
  cps: number;
  /** 這段裡有幾次剪接點 */
  cuts: number;
}

export interface PaceIssue {
  start: number;
  end: number;
  kind: 'slow' | 'fast' | 'dense' | 'static';
  text: string;
}

export interface PaceReport {
  buckets: PaceBucket[];
  issues: PaceIssue[];
  avgCps: number;
  avgShot: number;
}

export function paceReport(captions: PaceCaption[], cutTimes: number[], duration: number, win = 10): PaceReport {
  const buckets: PaceBucket[] = [];
  if (duration <= 0) return { buckets, issues: [], avgCps: 0, avgShot: 0 };
  const caps = captions.filter((c) => !c.role);
  for (let s = 0; s < duration - 0.001; s += win) {
    const e = Math.min(duration, s + win);
    let chars = 0;
    for (const c of caps) {
      const o = Math.min(e, c.end) - Math.max(s, c.start);
      if (o > 0 && c.end > c.start) chars += c.text.replace(/\s/g, '').length * (o / (c.end - c.start));
    }
    buckets.push({ start: s, end: e, cps: chars / (e - s), cuts: cutTimes.filter((t) => t >= s && t < e).length });
  }
  const full = buckets.filter((b) => b.end - b.start >= win * 0.6);
  const avgCps = full.length ? full.reduce((n, b) => n + b.cps, 0) / full.length : 0;
  const shots = cutTimes.length + 1;
  const issues: PaceIssue[] = [];
  const push = (b: PaceBucket, kind: PaceIssue['kind'], text: string) => {
    const last = issues[issues.length - 1];
    if (last && last.kind === kind && Math.abs(last.end - b.start) < 0.01) last.end = b.end;
    else issues.push({ start: b.start, end: b.end, kind, text });
  };
  for (const b of full) {
    const talking = b.cps > 0.3;
    if (b.cuts === 0 && avgCps >= 0.8 && b.cps < Math.max(0.6, avgCps * 0.4)) push(b, 'slow', '講話很少又沒有換畫面，容易讓人滑走');
    else if (b.cps > 8) push(b, 'fast', '字幕太密，每秒超過 8 個字，來不及讀');
    if (b.cuts >= Math.max(7, (win * 0.8) | 0)) push(b, 'dense', '剪接太密，畫面一直跳');
    if (talking && b.cuts === 0 && b.end - b.start >= win && duration > win * 3 && avgCps > 0) {
      /* 長時間同一鏡頭的提醒交給「畫面太平」，這裡只算語速與剪接 */
    }
  }
  return { buckets, issues, avgCps, avgShot: duration / shots };
}
