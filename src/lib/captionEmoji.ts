/** 依關鍵字替字幕加表情符號（離線字典）。預設加在句尾，每句最多一個，同一個符號不連續出現 */
export const EMOJI_WORDS: [string[], string][] = [
  [['咖啡', '拿鐵', '手沖'], '☕'], [['好吃', '美味', '餐廳', '料理', '吃飯'], '😋'], [['蛋糕', '甜點', '甜'], '🍰'], [['啤酒', '乾杯'], '🍻'],
  [['錢', '價格', '優惠', '折扣', '便宜', '省錢', '特價'], '💰'], [['愛', '喜歡', '心動', '浪漫'], '❤️'], [['開心', '快樂', '哈哈', '好玩', '太棒'], '😆'],
  [['驚人', '驚喜', '哇', '不敢相信', '天啊'], '😱'], [['注意', '小心', '千萬', '警告', '不要'], '⚠️'], [['重點', '關鍵', '記住', '重要'], '📌'],
  [['火', '熱門', '爆紅', '超夯', '爆'], '🔥'], [['讚', '推薦', '好用', '必買', '必看'], '👍'], [['新', '全新', '首發', '上市'], '✨'],
  [['音樂', '歌', '唱'], '🎵'], [['旅行', '旅遊', '出國', '飛機', '機票'], '✈️'], [['海', '海邊', '沙灘', '夏天'], '🏖️'], [['山', '爬山', '健行'], '⛰️'],
  [['運動', '健身', '跑步', '減肥'], '💪'], [['睡', '晚安', '累'], '😴'], [['學', '教學', '課程', '筆記'], '📚'], [['問題', '為什麼', '怎麼辦', '疑問'], '❓'],
  [['答案', '解法', '成功', '完成'], '✅'], [['失敗', '錯誤', '踩雷'], '❌'], [['時間', '分鐘', '小時'], '⏰'], [['拍', '攝影', '相機', '鏡頭'], '📷'],
  [['手機', 'iPhone', 'app', 'APP'], '📱'], [['電腦', '剪輯', '軟體'], '💻'], [['貓'], '🐱'], [['狗'], '🐶'], [['生日', '慶祝', '恭喜'], '🎉'], [['謝謝', '感謝'], '🙏'],
];
const EMOJI_RE = /[\p{Extended_Pictographic}‍️]/gu;

export const stripEmoji = (text: string) => text.replace(EMOJI_RE, '').replace(/[ \t]+$/gm, '').replace(/ {2,}/g, ' ');
export const hasEmoji = (text: string) => /\p{Extended_Pictographic}/u.test(text);

/** 找出這句最適合的表情符號；已經有表情的、花字不加。回傳 null = 沒有合適的 */
export function pickEmoji(text: string): string | null {
  if (hasEmoji(text)) return null;
  let best: { e: string; at: number } | null = null;
  for (const [words, e] of EMOJI_WORDS) {
    for (const w of words) {
      const at = text.indexOf(w);
      // 兩個字以上的詞比單字準；同分取先出現的
      if (at >= 0 && (!best || (w.length > 1 && at < best.at))) best = { e, at };
      if (at >= 0 && !best) best = { e, at };
    }
  }
  return best?.e ?? null;
}

export interface EmojiCap { id: string; text: string; role?: string }

export function addEmojis<T extends EmojiCap>(captions: T[], opts: { ids?: Set<string>; position?: 'end' | 'start' } = {}): { captions: T[]; added: number } {
  let added = 0;
  let last = '';
  const next = captions.map((c) => {
    if (c.role || (opts.ids && !opts.ids.has(c.id))) return c;
    const e = pickEmoji(c.text);
    if (!e || e === last) return c;
    last = e;
    added++;
    return { ...c, text: opts.position === 'start' ? `${e} ${c.text}` : `${c.text}${e}` };
  });
  return { captions: next, added };
}

export function removeEmojis<T extends EmojiCap>(captions: T[]): { captions: T[]; removed: number } {
  let removed = 0;
  const next = captions.map((c) => {
    if (c.role || !hasEmoji(c.text)) return c;
    removed++;
    return { ...c, text: stripEmoji(c.text) };
  });
  return { captions: next, removed };
}
