/** 說話者標記與配色：把偵測到的說話段落對應回每句字幕，再依說話者上色或加前綴 */
export interface SpeakerTurn { start: number; end: number; speaker: number }
export const SPEAKER_COLORS = ['#ffffff', '#ffe14a', '#7ee0ff', '#ff9ec4'];
export const SPEAKER_NAMES = ['A', 'B', 'C', 'D'];

/** 每句字幕取重疊最久的那段說話者；沒有重疊的沿用前一句 */
export function speakerOf(captions: { id: string; start: number; end: number; role?: string }[], turns: SpeakerTurn[]): Map<string, number> {
  const out = new Map<string, number>();
  let prev = 0;
  for (const c of [...captions].filter((x) => !x.role).sort((a, b) => a.start - b.start)) {
    let best = -1, who = prev;
    for (const t of turns) {
      const o = Math.min(c.end, t.end) - Math.max(c.start, t.start);
      if (o > best) { best = o; who = t.speaker; }
    }
    prev = best > 0 ? who : prev;
    out.set(c.id, best > 0 ? who : prev);
  }
  return out;
}

export interface SpeakerCap { id: string; text: string; style: { color: string } }

const PREFIX_RE = /^[A-D][：:]\s?/;
export function applySpeakers<T extends SpeakerCap>(captions: T[], who: Map<string, number>, opts: { color?: boolean; prefix?: boolean; colors?: string[] }): { captions: T[]; changed: number } {
  const colors = opts.colors ?? SPEAKER_COLORS;
  let changed = 0;
  const next = captions.map((c) => {
    const s = who.get(c.id);
    if (s === undefined) return c;
    let text = c.text.replace(PREFIX_RE, '');
    if (opts.prefix) text = `${SPEAKER_NAMES[s % SPEAKER_NAMES.length]}：${text}`;
    const color = opts.color ? colors[s % colors.length] : c.style.color;
    if (text === c.text && color === c.style.color) return c;
    changed++;
    return { ...c, text, style: { ...c.style, color } };
  });
  return { captions: next, changed };
}

/** 沒有音訊可偵測時的備案：停頓超過 gap 秒就換人（對話常見，但只是猜測） */
export function turnsFromGaps(captions: { start: number; end: number; role?: string }[], gap = 0.9): SpeakerTurn[] {
  const list = captions.filter((c) => !c.role).sort((a, b) => a.start - b.start);
  const out: SpeakerTurn[] = [];
  let sp = 0;
  list.forEach((c, i) => {
    if (i && c.start - list[i - 1].end >= gap) sp = sp ? 0 : 1;
    out.push({ start: c.start, end: c.end, speaker: sp });
  });
  return out;
}
