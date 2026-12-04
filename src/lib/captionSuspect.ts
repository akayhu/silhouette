/**
 * 字幕疑點檢查。語音辨識沒有留下信心分數，所以這裡只能用規則猜：
 * 連續重複的句子、疊字（的的）、常見同音錯字（在／再、的／得）、一句話字數太少卻佔很久（可能漏字）、夾雜怪字。
 * 命中的是「可能有問題」，不是確定有錯。
 */
export type SuspectKind = 'dup' | 'stutter' | 'homophone' | 'sparse' | 'garbage';
export const SUSPECT_LABELS: Record<SuspectKind, string> = { dup: '跟上一句重複', stutter: '疊字', homophone: '可能是同音錯字', sparse: '字太少、時間卻很長（可能漏字）', garbage: '含奇怪符號' };

export interface Suspect { id: string; kind: SuspectKind; note: string; fix?: { from: string; to: string } }
interface SC { id: string; start: number; end: number; text: string; role?: string }

const norm = (t: string) => t.replace(/[\s\p{P}\p{S}]/gu, '');
// [錯的模式, 修正, 說明]：只收上下文很明確的組合
const HOMOPHONES: [RegExp, string, string][] = [
  [/(?<=(跑|走|說|講|玩|吃|睡|唱|看|寫|長|變|弄|做))的(?=(很|太|不|好|快|慢|真|超))/, '得', '動詞後面接補語用「得」'],
  [/(?<=(快樂|開心|認真|努力|安靜|慢慢|輕輕|大聲|用力))得(?=(說|跑|走|看|做|笑|唱|玩))/, '地', '形容詞後面接動詞用「地」'],
  [/以經/, '已經', '「以經」應為「已經」'],
  [/必需(?=(要|得))/, '必須', '「必需要」多半是「必須」'],
  [/在(?=(見|度|一次|說一次))/, '再', '「在見」「在一次」多半是「再」'],
];

export function findSuspects(captions: SC[]): Suspect[] {
  const list = captions.filter((c) => !c.role && c.text.trim()).sort((a, b) => a.start - b.start);
  const out: Suspect[] = [];
  list.forEach((c, i) => {
    const t = norm(c.text);
    const prev = list[i - 1];
    if (prev && t.length >= 2 && norm(prev.text) === t) out.push({ id: c.id, kind: 'dup', note: '和上一句完全一樣，可能是辨識重複' });
    const st = c.text.match(/([一-鿿])\1{2,}|(的的|了了|是是|在在|我我|你你|他他|就就|也也|都都)/);
    if (st) out.push({ id: c.id, kind: 'stutter', note: `「${st[0]}」`, fix: { from: st[0], to: st[0][0] } });
    for (const [re, to, note] of HOMOPHONES) {
      const m = c.text.match(re);
      if (m && note && m[0] !== to) out.push({ id: c.id, kind: 'homophone', note, fix: { from: m[0], to } });
    }
    const d = c.end - c.start;
    if (d >= 4 && t.length <= Math.max(2, d * 0.8)) out.push({ id: c.id, kind: 'sparse', note: `${d.toFixed(1)} 秒只有 ${t.length} 字` });
    if (/[�□]|[\u0000-\u0008]/.test(c.text)) out.push({ id: c.id, kind: 'garbage', note: '有無法顯示的字元' });
  });
  return out;
}

/** 套用建議修正（只改 fix 有給的、而且字幕裡還找得到原文字的） */
export function applySuspectFixes<T extends { id: string; text: string }>(captions: T[], suspects: Suspect[]): { captions: T[]; fixed: number } {
  const by = new Map<string, Suspect[]>();
  for (const s of suspects) if (s.fix) by.set(s.id, [...(by.get(s.id) ?? []), s]);
  let fixed = 0;
  const next = captions.map((c) => {
    const list = by.get(c.id);
    if (!list) return c;
    let text = c.text;
    for (const s of list) if (text.includes(s.fix!.from)) { text = text.replace(s.fix!.from, s.fix!.to); fixed++; }
    return text === c.text ? c : { ...c, text };
  });
  return { captions: next, fixed };
}
