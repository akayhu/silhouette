/** 貼文文案：依字幕產生標題、描述與 hashtag（純統計，不是 AI 寫作，產生後請自己改） */
export interface CopyCaption {
  start: number;
  end: number;
  text: string;
  role?: string;
}

export interface CopyLimits {
  title: number;
  description: number;
  tags: number;
}

/** 常見建議長度（以平台公告為準） */
export const COPY_LIMITS: Record<string, CopyLimits> = {
  tiktok: { title: 30, description: 150, tags: 5 },
  reels: { title: 30, description: 220, tags: 8 },
  shorts: { title: 40, description: 200, tags: 3 },
  xhs: { title: 20, description: 300, tags: 8 },
  youtube: { title: 45, description: 500, tags: 5 },
};
const DEFAULT_LIMITS: CopyLimits = { title: 30, description: 200, tags: 5 };

const STOP = new Set('我們你們他們這個那個什麼怎麼因為所以但是然後就是可以一個沒有不是還是如果已經現在今天真的非常其實覺得知道時候的了是在有和也都就要會對上下來去說到很'.split(''));
const emphasis = /最|超|必|一定|千萬|驚|竟然|太|限時|免費|秘密|技巧|重點|關鍵|\d/;

const clean = (s: string) => s.replace(/[，。！？、；：,.!?\s]+/g, '');
const sentences = (caps: CopyCaption[]) => caps.filter((c) => !c.role && c.text.trim()).map((c) => c.text.trim());

/** 詞頻：2～4 字的連續片段，兩端不能是虛詞，出現至少 2 次；包含較長的詞會吃掉被它包住、次數相同的短詞 */
export function keywords(caps: CopyCaption[], max = 8): { word: string; count: number }[] {
  const text = sentences(caps).map(clean);
  const count = new Map<string, number>();
  for (const s of text) {
    for (let n = 2; n <= 4; n++) {
      for (let i = 0; i + n <= s.length; i++) {
        const w = s.slice(i, i + n);
        if ([...w].some((ch) => STOP.has(ch)) || /^\d+$/.test(w) || /[a-z]/i.test(w[0]) !== /[a-z]/i.test(w[n - 1])) continue;
        count.set(w, (count.get(w) ?? 0) + 1);
      }
    }
  }
  const all = [...count].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  const out: { word: string; count: number }[] = [];
  for (const [word, c] of all) {
    if (out.some((o) => o.word.includes(word) && o.count >= c)) continue;
    if (out.some((o) => word.includes(o.word) && c >= o.count)) {
      const i = out.findIndex((o) => word.includes(o.word) && c >= o.count);
      out.splice(i, 1);
    }
    out.push({ word, count: c });
    if (out.length >= max * 2) break;
  }
  return out.sort((a, b) => b.count - a.count).slice(0, max);
}

const cut = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '…');

export interface Copy {
  titles: string[];
  description: string;
  hashtags: string[];
}

export function makeCopy(caps: CopyCaption[], platform: string | null): Copy {
  const lim = (platform && COPY_LIMITS[platform]) || DEFAULT_LIMITS;
  const sents = sentences(caps);
  const kw = keywords(caps, 8);
  const titles: string[] = [];
  const strong = [...sents].filter((s) => emphasis.test(s) && s.length >= 6).sort((a, b) => Number(/[！!]/.test(b)) - Number(/[！!]/.test(a)) || a.length - b.length)[0];
  if (strong) titles.push(cut(strong.replace(/[，。]+$/, ''), lim.title));
  if (kw[0]) titles.push(cut(`關於${kw[0].word}，你一定要知道的事`, lim.title));
  if (kw[0] && kw[1]) titles.push(cut(`${kw[0].word}和${kw[1].word}，一次講清楚`, lim.title));
  const first = sents.find((s) => s.length >= 6);
  if (first) titles.push(cut(first.replace(/[，。！？]+$/, ''), lim.title));
  const hashtags = kw.slice(0, lim.tags).map((k) => `#${k.word}`);
  const body = sents.slice(0, 3).join('，').replace(/[，。]+$/, '');
  const tagLine = hashtags.join(' ');
  const room = Math.max(0, lim.description - (tagLine ? tagLine.length + 2 : 0));
  const description = [cut(body, room), tagLine].filter(Boolean).join('\n\n');
  return { titles: [...new Set(titles)].slice(0, 4), description, hashtags };
}
