// 貼紙推薦：規則式比對字幕文字，挑出跟內容相關的貼紙，不呼叫任何 AI API
import { STICKERS, type StickerDef } from './stickers';
import type { Caption } from './types';

// 貼紙 id → 會觸發推薦的關鍵字；大多數標籤貼紙的名字本身就是關鍵字，表情類另外列情緒詞
export const STICKER_KEYWORDS: Record<string, string[]> = {
  'face-laugh': ['哈哈', '笑死', '太好笑', '爆笑'],
  'face-smile': ['很開心', '心情很好', '微笑'],
  'face-love': ['好喜歡', '愛死', '最愛的'],
  'face-cry': ['哭', '難過', '感動到哭'],
  'face-wow': ['太驚訝', '嚇到', '太誇張', '沒想到'],
  'face-angry': ['生氣', '氣死', '超火大'],
  'face-cool': ['好酷', '帥'],
  'face-wink': ['你懂的', '偷偷告訴你', '懂我意思'],
  'face-sweat': ['不好意思', '尷尬', '糟糕', '完蛋'],
  'face-shy': ['害羞', '不好意思啦', '臉紅'],
  'face-sleepy': ['好睏', '想睡', '睡覺', '熬夜'],
  'face-starstruck': ['太讚了', '超期待', '好興奮', '偶像'],
  'face-dizzy': ['頭暈', '暈了', '轉暈', '搞不懂'],
  'face-kiss': ['親親', '么么', '愛你喔', '飛吻'],
  'face-nerd': ['你知道嗎', '冷知識', '其實是', '我研究'],
  'face-thinking': ['想一想', '不知道', '怎麼辦', '該選哪'],
  'face-sweatsmile': ['還好啦', '勉強', '有點緊張', '尷尬笑'],
  'face-eyeroll': ['無言', '翻白眼', '真的假的', '受不了'],
  'face-snicker': ['偷笑', '嘿嘿', '偷偷', '小秘密'],
  'face-scared': ['好可怕', '嚇死', '怕怕', '不要啊'],
  'face-laughcry': ['笑到哭', '笑哭', '笑到不行', '肚子痛'],
  'face-hearts': ['好幸福', '甜蜜', '愛了', '心動'],
  'face-speechless': ['沉默', '不知道說什麼', '傻眼', '一片安靜'],
  'face-grumpy': ['不爽', '不高興', '很煩', '臭臉'],
  'badge-yummy': ['好吃', '美味', '必吃'],
  'badge-recommend': ['推薦', '大推'],
  'badge-new': ['新上市', '新推出', '新品'],
  'badge-hot': ['熱門', '爆紅', '超紅'],
  'badge-limited': ['限時', '快搶', '手刀'],
  'badge-free': ['免費', '不用錢'],
  'badge-sale': ['特價', '便宜', '折扣'],
  'arrow-right': ['看右邊', '右邊', '往右'],
  'arrow-left': ['看左邊', '左邊', '往左'],
  'arrow-up': ['看上面', '往上', '上方'],
  'arrow-down': ['看下面', '往下', '下方'],
  'arrow-upright': ['右上角', '右上方'],
  'arrow-upleft': ['左上角', '左上方'],
  'arrow-downright': ['右下角', '右下方'],
  'arrow-downleft': ['左下角', '左下方'],
  'arrow-curve': ['接著看', '繞過去', '轉過來'],
  'arrow-double': ['對比', '來回', '互相'],
  'circle-mark': ['重點', '圈起來', '注意看這裡'],
  underline: ['劃重點', '底線', '特別注意'],
  'highlight-box': ['框起來', '這個部分', '這一塊'],
  cursor: ['點進去', '按一下', '點擊'],
  exclaim: ['千萬不要', '小心', '注意喔', '警告'],
  question: ['為什麼', '怎麼會', '有疑問', '真的嗎'],
  'pointer-swipe': ['滑一下', '往旁邊滑', '滑動'],
  'pointer-tap': ['輕觸', '點一下', '點這裡'],
  'mark-magnify': ['放大看', '仔細看', '細節'],
  'mark-star': ['重點來了', '最重要', '記起來'],
  'badge-like': ['按讚', '點讚', '給個讚'],
  'badge-firstcome': ['先搶先贏', '手快有', '搶完為止'],
  'badge-bogo': ['買一送一', '買一送', '加一元多一件'],
  'badge-newarrival': ['新品上市', '剛上市', '最新款'],
  'badge-limitedqty': ['限量', '數量有限', '只剩'],
  'badge-no1': ['第一名', '排名第一', '銷量第一'],
  'badge-exclusive': ['獨家', '只有這裡'],
  'badge-mustbuy': ['必買', '一定要買', '買爆'],
  'badge-unbox': ['開箱', '拆箱', '拆開'],
  'badge-tutorial': ['教學', '教你', '怎麼做', '步驟'],
  'badge-checkin': ['打卡', '景點'],
  'badge-share': ['分享出去', '分享給你'],
  'badge-mustsee': ['必看', '一定要看'],
  'badge-cp': ['cp值', 'CP值', '划算'],
  'badge-bestseller': ['熱銷', '銷售冠軍'],
  'badge-today': ['今日限定', '今天限定'],
  'badge-vlog': ['vlog', 'Vlog', '日常紀錄'],
  'badge-subscribe': ['記得訂閱', '按讚訂閱'],
  heart: ['愛心', '超愛', '我愛'],
  star: ['五星', '好評', '星星'],
  sparkles: ['閃亮', '亮晶晶', '超美', '質感'],
  crown: ['王者', '大王', '女王', '最強王'],
  music: ['音樂', '好聽', '唱歌', '這首歌'],
  lightning: ['超快', '快速', '秒殺', '閃電'],
  bubble: ['你說', '留言', '怎麼說', '對話'],
  balloon: ['生日', '派對', '慶生', '氣球'],
  gift: ['禮物', '送你', '抽獎', '贈品'],
  camera: ['拍照', '相機', '拍下來', '合照'],
  confetti: ['慶祝', '恭喜', '成功', '撒花'],
  rainbow: ['彩虹', '雨後', '夢幻'],
  snowflake: ['下雪', '冬天', '好冷', '雪花'],
  flower: ['花朵', '春天', '賞花', '開花'],
  moon: ['晚安', '月亮', '深夜', '夜晚'],
  sun: ['太陽', '晴天', '好天氣', '夏天'],
  cloud: ['雲朵', '陰天', '多雲'],
  banknote: ['賺錢', '現金', '鈔票', '薪水'],
  diamond: ['鑽石', '珍貴', '高級', '奢華'],
  'heart-bubble': ['告白', '愛情', '情侶'],
  fire: ['超強', '猛', '太厲害', '超燙', '火熱'],
  trophy: ['第一名', '冠軍', '最強'],
  'thumbs-up': ['讚啦', '太棒了'],
};

export interface StickerRecommendation {
  sticker: StickerDef;
  reason: string;
}

/** 依字幕文字猜跟內容相關的貼紙；只在真的比對到關鍵字時推薦，不會硬湊數量 */
export function recommendStickers(captions: Pick<Caption, 'text' | 'role'>[], count = 6): StickerRecommendation[] {
  const text = captions
    .filter((c) => !c.role)
    .map((c) => c.text)
    .join('');
  if (!text.trim()) return [];

  const matched: StickerRecommendation[] = [];
  for (const sticker of STICKERS) {
    const words = STICKER_KEYWORDS[sticker.id];
    if (!words) continue;
    const hit = words.find((w) => text.includes(w));
    if (hit) matched.push({ sticker, reason: `內容提到「${hit}」` });
  }
  return matched.slice(0, count);
}
