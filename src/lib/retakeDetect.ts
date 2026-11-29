import type { Segment } from './asr';

/**
 * 重複口白（NG 重錄）偵測：講錯一句話通常會停頓一下、重講一次意思很接近的句子。
 * 比對字幕文字的編輯距離（純文字演算法，不用額外的語意模型），抓到時只留後面那次（通常是講對的版本）。
 */

/** 超過這個間隔（秒）就不當成同一次重錄，避免把後面無關但剛好用詞相似的句子也算進去 */
const RETAKE_WINDOW = 20;
/** 相似度（1 − 編輯距離 ÷ 較長字串長度）達到這個比例才算「講了兩次」 */
const SIMILAR_THRESHOLD = 0.6;
/** 太短的句子（「嗯」「對」之類）很容易誤判相似，不列入比對 */
const MIN_CHARS = 3;
/**
 * 問句要幾乎一樣才算重講：訪談、快問快答常用同一個句型問不同的事
 * （「那這樣子需要先花錢嗎」「那這樣子要存貨嗎」），用一般門檻會把正常提問剪掉。
 */
const QUESTION_THRESHOLD = 0.85;
/** 不帶內容的起頭語；比對前先拿掉，才不會只因為開場白一樣就判定相似 */
const OPENERS = /^(?:那麼|那這樣子?|那樣子?|這樣子?|然後|所以|就是|那個|那|欸|嗯|啊)+/;
export const isQuestion = (s: string) => /(?:[嗎呢嘛]|[?？])[。！!」\s]*$/.test(s.trim()) || /[嗎呢][?？]/.test(s);

function levenshtein(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (!n) return m;
  if (!m) return n;
  let prev = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1);
    cur[0] = i;
    for (let j = 1; j <= m; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[m];
}

const normalize = (s: string) => s.replace(/[\s，,。.！!？?、；;：:]/g, '');

/** 拿掉起頭語後比內容；剩下的內容太短就不算相似 */
function compare(a: string, b: string) {
  const x = a.replace(OPENERS, '');
  const y = b.replace(OPENERS, '');
  if (x.length < MIN_CHARS || y.length < MIN_CHARS) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

export interface RetakePair {
  /** 前一次（NG，建議剪掉）在 segments 裡的索引 */
  earlierIndex: number;
  /** 後一次（建議保留）在 segments 裡的索引 */
  laterIndex: number;
  similarity: number;
}

/** segments 需按時間排序（analyzeRange 的辨識結果本來就是排序好的） */
export function findRetakes(segments: Segment[]): RetakePair[] {
  const pairs: RetakePair[] = [];
  for (let i = 0; i < segments.length; i++) {
    const a = normalize(segments[i].text);
    if (a.length < MIN_CHARS) continue;
    for (let j = i + 1; j < segments.length; j++) {
      if (segments[j].start - segments[i].end > RETAKE_WINDOW) break;
      const b = normalize(segments[j].text);
      if (b.length < MIN_CHARS) continue;
      const similarity = a === b ? 1 : compare(a, b);
      const need = isQuestion(segments[i].text) || isQuestion(segments[j].text) ? QUESTION_THRESHOLD : SIMILAR_THRESHOLD;
      if (similarity >= need) {
        pairs.push({ earlierIndex: i, laterIndex: j, similarity });
        break; // 找到一次重錄就好，不用再跟更後面的句子比
      }
    }
  }
  return pairs;
}
