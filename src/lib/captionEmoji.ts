/** 清掉字幕裡的表情符號。系統表情的圖像有著作權，片刻剪趣不主動加；之前加過或自己打的可以在這裡一次移除 */
const EMOJI_RE = /[\p{Extended_Pictographic}‍️]/gu;
export const stripEmoji = (text: string) => text.replace(EMOJI_RE, '').replace(/[ \t]+$/gm, '').replace(/ {2,}/g, ' ');
export const hasEmoji = (text: string) => /\p{Extended_Pictographic}/u.test(text);

export interface EmojiCap { id: string; text: string; role?: string }

export function removeEmojis<T extends EmojiCap>(captions: T[]): { captions: T[]; removed: number } {
  let removed = 0;
  const next = captions.map((c) => {
    if (c.role || !hasEmoji(c.text)) return c;
    removed++;
    return { ...c, text: stripEmoji(c.text) };
  });
  return { captions: next, removed };
}
