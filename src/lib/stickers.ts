import { waitForReady } from './exportSupport';
/**
 * 原創貼紙庫：全部以 SVG 手繪，無版權疑慮，可用於商業影片。
 * 不使用系統 emoji（Apple 等 emoji 圖像有著作權）。
 * 統一使用 200×200 的畫布、深色描邊，文字使用系統字型（SVG 當圖片時無法載入網路字型）。
 */

export type StickerCategory = 'face' | 'badge' | 'pointer' | 'deco';

export interface StickerDef {
  id: string;
  name: string;
  category: StickerCategory;
  svg: string;
}

export const STICKER_CATEGORIES: { id: StickerCategory; label: string }[] = [
  { id: 'face', label: '表情' },
  { id: 'badge', label: '標籤' },
  { id: 'pointer', label: '指示' },
  { id: 'deco', label: '裝飾' },
];

const INK = '#1f1d2b';
const FONT = `'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif`;
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`;

// ---------- 表情：黃色圓臉 ----------
const face = (fill: string, inner: string) =>
  svg(`<circle cx="100" cy="100" r="84" fill="${fill}" stroke="${INK}" stroke-width="8"/>
  <ellipse cx="72" cy="58" rx="22" ry="12" fill="#fff" opacity=".45" transform="rotate(-25 72 58)"/>${inner}`);
const blush = `<ellipse cx="52" cy="118" rx="14" ry="9" fill="#ff8a7a" opacity=".7"/><ellipse cx="148" cy="118" rx="14" ry="9" fill="#ff8a7a" opacity=".7"/>`;
const Y = '#ffd54a';

const faces: StickerDef[] = [
  {
    id: 'face-smile', name: '微笑', category: 'face',
    svg: face(Y, `${blush}<path d="M62 92q12-14 24 0M114 92q12-14 24 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M66 122q34 30 68 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-laugh', name: '大笑', category: 'face',
    svg: face(Y, `<path d="M58 80l22 12-22 12M142 80l-22 12 22 12" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M58 116h84q-6 48-42 48t-42-48z" fill="${INK}"/><path d="M78 148q22-16 44 0q-8 14-22 14t-22-14z" fill="#ff7a7a"/>`),
  },
  {
    id: 'face-love', name: '愛心眼', category: 'face',
    svg: face(Y, `<path d="M74 104c-26-14-24-34-12-36 6-1 10 3 12 8 2-5 6-9 12-8 12 2 14 22-12 36z" fill="#ff4d6d" stroke="${INK}" stroke-width="5" transform="translate(-6 -12)"/>
      <path d="M74 104c-26-14-24-34-12-36 6-1 10 3 12 8 2-5 6-9 12-8 12 2 14 22-12 36z" fill="#ff4d6d" stroke="${INK}" stroke-width="5" transform="translate(58 -12)"/>
      <path d="M70 126q30 28 60 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-wow', name: '驚訝', category: 'face',
    svg: face(Y, `<circle cx="72" cy="84" r="11" fill="${INK}"/><circle cx="128" cy="84" r="11" fill="${INK}"/>
      <path d="M58 60q14-10 26-4M142 60q-14-10-26-4" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <ellipse cx="100" cy="136" rx="16" ry="20" fill="${INK}"/>`),
  },
  {
    id: 'face-cry', name: '大哭', category: 'face',
    svg: face(Y, `<path d="M58 84q14 8 28 0M114 84q14 8 28 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M62 90v74M138 90v74" stroke="#5cc8ff" stroke-width="14" stroke-linecap="round"/>
      <path d="M78 140q22-22 44 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-cool', name: '酷', category: 'face',
    svg: face(Y, `<path d="M40 80h120v10q-4 26-30 26t-26-24h-8q0 24-26 24t-30-26z" fill="${INK}"/>
      <path d="M58 88l12-6M118 88l12-6" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>
      <path d="M78 138q26 14 48-6" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-wink', name: '眨眼', category: 'face',
    svg: face(Y, `${blush}<circle cx="72" cy="88" r="10" fill="${INK}"/><path d="M114 90q12-10 26 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M66 122q34 30 68 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><path d="M118 138q8 14 18 4" fill="#ff7a7a" stroke="${INK}" stroke-width="5"/>`),
  },
  {
    id: 'face-angry', name: '生氣', category: 'face',
    svg: face('#ff8a5c', `<path d="M56 70l30 14M144 70l-30 14" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
      <circle cx="74" cy="96" r="9" fill="${INK}"/><circle cx="126" cy="96" r="9" fill="${INK}"/>
      <path d="M72 146q28-24 56 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-sweat', name: '尷尬', category: 'face',
    svg: face(Y, `<path d="M60 92q12-10 24 0M116 92q12-10 24 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M66 128h68" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M156 38q14 20 4 30q-10 8-18-2q-6-10 14-28z" fill="#5cc8ff" stroke="${INK}" stroke-width="5"/>`),
  },
  {
    id: 'face-shy', name: '害羞', category: 'face',
    svg: face(Y, `<path d="M56 86q10 10 20 0M124 86q10 10 20 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <ellipse cx="54" cy="116" rx="18" ry="11" fill="#ff8a7a" opacity=".8"/><ellipse cx="146" cy="116" rx="18" ry="11" fill="#ff8a7a" opacity=".8"/>
      <path d="M86 132q14 10 28 0" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    id: 'face-sleepy', name: '想睡', category: 'face',
    svg: face(Y, `<path d="M56 90h28M116 90h28" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <ellipse cx="100" cy="134" rx="14" ry="10" fill="${INK}"/>
      <text x="150" y="50" font-family="${FONT}" font-weight="900" font-size="30" fill="${INK}">z</text>
      <text x="168" y="30" font-family="${FONT}" font-weight="900" font-size="22" fill="${INK}">z</text>`),
  },
  {
    id: 'face-starstruck', name: '星星眼', category: 'face',
    svg: face(Y, `<path d="M72 70l6 16 16 2-12 12 4 16-14-8-14 8 4-16-12-12 16-2z" fill="#ffd54a" stroke="${INK}" stroke-width="4"/>
      <path d="M128 70l6 16 16 2-12 12 4 16-14-8-14 8 4-16-12-12 16-2z" fill="#ffd54a" stroke="${INK}" stroke-width="4"/>
      <path d="M70 130q30 24 60 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-dizzy', name: '暈', category: 'face',
    svg: face(Y, `<path d="M58 76l24 24M82 76l-24 24M118 76l24 24M142 76l-24 24" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M66 134q8-10 16 0t16 0 16 0t16 0" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    id: 'face-kiss', name: '親親', category: 'face',
    svg: face(Y, `${blush}<path d="M58 90q12-10 24 0M118 90q12-10 24 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <ellipse cx="100" cy="128" rx="16" ry="12" fill="#ff4d6d" stroke="${INK}" stroke-width="5"/><path d="M160 60q18 10 10 28" fill="none" stroke="#ff4d6d" stroke-width="6" stroke-linecap="round"/>`),
  },
  {
    id: 'face-nerd', name: '書呆子', category: 'face',
    svg: face(Y, `<rect x="48" y="78" width="38" height="28" rx="6" fill="#fff" stroke="${INK}" stroke-width="7"/><rect x="114" y="78" width="38" height="28" rx="6" fill="#fff" stroke="${INK}" stroke-width="7"/>
      <path d="M86 92h28" stroke="${INK}" stroke-width="6"/><circle cx="67" cy="92" r="7" fill="${INK}"/><circle cx="133" cy="92" r="7" fill="${INK}"/>
      <path d="M78 138q22 10 44 0" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    id: 'face-thinking', name: '思考', category: 'face',
    svg: face(Y, `<path d="M58 90h26M122 92q12-10 24 2" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M78 136q10-14 26-6" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <circle cx="150" cy="44" r="7" fill="${INK}"/><circle cx="166" cy="26" r="5" fill="${INK}"/><circle cx="176" cy="12" r="3" fill="${INK}"/>`),
  },
  {
    id: 'face-sweatsmile', name: '流汗笑', category: 'face',
    svg: face(Y, `<circle cx="72" cy="88" r="9" fill="${INK}"/><circle cx="128" cy="88" r="9" fill="${INK}"/>
      <path d="M66 122q34 28 68 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M158 40q14 20 0 32q-14-12 0-32z" fill="#7ad0ff" stroke="${INK}" stroke-width="5"/>`),
  },
  {
    id: 'face-eyeroll', name: '翻白眼', category: 'face',
    svg: face(Y, `<ellipse cx="68" cy="88" rx="17" ry="20" fill="#fff" stroke="${INK}" stroke-width="6"/><ellipse cx="132" cy="88" rx="17" ry="20" fill="#fff" stroke="${INK}" stroke-width="6"/>
      <circle cx="72" cy="76" r="8" fill="${INK}"/><circle cx="136" cy="76" r="8" fill="${INK}"/>
      <path d="M68 140q32-12 64 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-snicker', name: '偷笑', category: 'face',
    svg: face(Y, `${blush}<path d="M56 92q14-14 28 0M116 92q14-14 28 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M72 126q34 22 62-10" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
  {
    id: 'face-scared', name: '嚇哭', category: 'face',
    svg: face(Y, `<circle cx="70" cy="86" r="16" fill="#fff" stroke="${INK}" stroke-width="6"/><circle cx="130" cy="86" r="16" fill="#fff" stroke="${INK}" stroke-width="6"/>
      <circle cx="70" cy="88" r="5" fill="${INK}"/><circle cx="130" cy="88" r="5" fill="${INK}"/>
      <path d="M52 58l30 8M148 58l-30 8" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M66 142q8-10 17 0t17 0t17 0t17 0" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M46 108q-8 18 0 26q8-8 0-26zM154 108q-8 18 0 26q8-8 0-26z" fill="#7ad0ff" stroke="${INK}" stroke-width="4"/>`),
  },
  {
    id: 'face-laughcry', name: '笑到流淚', category: 'face',
    svg: face(Y, `<path d="M58 80l22 12-22 12M142 80l-22 12 22 12" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M56 106q-16 22-6 40q14-12 6-40zM144 106q16 22 6 40q-14-12-6-40z" fill="#7ad0ff" stroke="${INK}" stroke-width="4"/>
      <path d="M62 120h76q-6 40-38 40t-38-40z" fill="${INK}"/><path d="M80 146q20-12 40 0q-8 10-20 10t-20-10z" fill="#ff7a7a"/>`),
  },
  {
    id: 'face-hearts', name: '愛心圍繞', category: 'face',
    svg: face(Y, `${blush}<path d="M62 92q12-14 24 0M114 92q12-14 24 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M66 122q34 30 68 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <path d="M0 -10c-18-10-16-24-8-26 4 0 7 2 8 6 1-4 4-6 8-6 8 2 10 16-8 26z" fill="#ff4d6d" stroke="${INK}" stroke-width="4" transform="translate(30 38) scale(1.3)"/>
      <path d="M0 -10c-18-10-16-24-8-26 4 0 7 2 8 6 1-4 4-6 8-6 8 2 10 16-8 26z" fill="#ff4d6d" stroke="${INK}" stroke-width="4" transform="translate(172 52) scale(1)"/>`),
  },
  {
    id: 'face-speechless', name: '無言', category: 'face',
    svg: face(Y, `<circle cx="72" cy="92" r="9" fill="${INK}"/><circle cx="128" cy="92" r="9" fill="${INK}"/>
      <path d="M72 138h56" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <circle cx="134" cy="44" r="5" fill="${INK}"/><circle cx="150" cy="44" r="5" fill="${INK}"/><circle cx="166" cy="44" r="5" fill="${INK}"/>`),
  },
  {
    id: 'face-grumpy', name: '臭臉', category: 'face',
    svg: face(Y, `<path d="M52 66l32 16M148 66l-32 16" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <circle cx="72" cy="98" r="9" fill="${INK}"/><circle cx="128" cy="98" r="9" fill="${INK}"/>
      <path d="M68 144q32-26 64 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`),
  },
];

// ---------- 標籤：有字的徽章 ----------
const text = (t: string, size: number, fill = '#fff', y = 112, stroke = INK) =>
  `<text x="100" y="${y}" font-family="${FONT}" font-weight="900" font-size="${size}" text-anchor="middle" fill="${fill}" stroke="${stroke}" stroke-width="6" paint-order="stroke" stroke-linejoin="round">${t}</text>`;
const burst = (fill: string, points = 14, r1 = 92, r2 = 72) => {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? r2 : r1;
    const a = (Math.PI * i) / points - Math.PI / 2;
    pts.push(`${(100 + r * Math.cos(a)).toFixed(1)},${(100 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
};

const badges: StickerDef[] = [
  { id: 'badge-mustsee', name: '必看', category: 'badge', svg: svg(`${burst('#ff4d4d')}${text('必看！', 46, '#fff', 116)}`) },
  {
    id: 'badge-yummy', name: '超好吃', category: 'badge',
    svg: svg(`<rect x="14" y="58" width="172" height="84" rx="42" fill="#ff7a59" stroke="${INK}" stroke-width="8" transform="rotate(-6 100 100)"/>${text('超好吃', 44, '#fff', 116)}`),
  },
  {
    id: 'badge-recommend', name: '推薦', category: 'badge',
    svg: svg(`<rect x="20" y="60" width="160" height="80" rx="40" fill="#5b4cf5" stroke="${INK}" stroke-width="8"/>
      <path d="M50 82l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill="#ffd54a" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>${text('推薦', 42, '#fff', 116).replace('x="100"', 'x="118"')}`),
  },
  { id: 'badge-new', name: 'NEW', category: 'badge', svg: svg(`${burst('#ffd54a', 16, 92, 76)}${text('NEW', 50, '#ff4d4d', 118)}`) },
  {
    id: 'badge-limited', name: '限時', category: 'badge',
    svg: svg(`<path d="M30 60h108l34 40-34 40H30z" fill="#ff4d6d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><circle cx="146" cy="100" r="8" fill="#fff" stroke="${INK}" stroke-width="5"/>${text('限時', 44, '#fff', 116).replace('x="100"', 'x="84"')}`),
  },
  {
    id: 'badge-hot', name: 'HOT', category: 'badge',
    svg: svg(`<path d="M100 18c10 34 54 46 54 100a54 54 0 0 1-108 0c0-28 16-40 22-58 8 18 14 22 20 24-4-26 4-48 12-66z" fill="#ff6b3d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <path d="M100 96c4 16 26 22 26 46a26 26 0 0 1-52 0c0-14 8-20 12-30 4 8 8 10 10 10-2-12 2-20 4-26z" fill="#ffd54a"/>${text('HOT', 40, '#fff', 172)}`),
  },
  {
    id: 'badge-like', name: '讚', category: 'badge',
    svg: svg(`<path d="M24 40h152a16 16 0 0 1 16 16v76a16 16 0 0 1-16 16H86l-34 30v-30H24a16 16 0 0 1-16-16V56a16 16 0 0 1 16-16z" fill="#fff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>${text('讚啦！', 46, '#5b4cf5', 112, '#fff')}`),
  },
  {
    id: 'badge-checkin', name: '打卡', category: 'badge',
    svg: svg(`<path d="M100 186s-62-58-62-104a62 62 0 0 1 124 0c0 46-62 104-62 104z" fill="#19b38a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <circle cx="100" cy="84" r="40" fill="#fff" stroke="${INK}" stroke-width="6"/>${text('打卡', 34, '#19b38a', 96, '#fff')}`),
  },
  {
    id: 'badge-subscribe', name: '記得訂閱', category: 'badge',
    svg: svg(`<rect x="8" y="64" width="184" height="72" rx="36" fill="#ff4d4d" stroke="${INK}" stroke-width="8"/>
      <path d="M24 116h28M30 116v-18a8 8 0 0 1 16 0v18M38 120v4" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>${text('記得訂閱', 30, '#fff', 111, '#ff4d4d').replace('x="100"', 'x="122"')}`),
  },
  { id: 'badge-cp', name: 'CP值高', category: 'badge', svg: svg(`${burst('#7cf0c4', 12, 90, 74)}${text('CP值', 40, INK, 96, '#fff')}${text('超高', 40, '#ff4d4d', 140, '#fff')}`) },
  { id: 'badge-sale', name: '特價', category: 'badge', svg: svg(`${burst('#ff9d2f')}${text('特價', 46, '#fff', 116)}`) },
  {
    id: 'badge-free', name: '免費', category: 'badge',
    svg: svg(`<rect x="18" y="62" width="164" height="76" rx="38" fill="#19b38a" stroke="${INK}" stroke-width="8"/>${text('免費', 44, '#fff', 116)}`),
  },
  {
    id: 'badge-share', name: '分享出去', category: 'badge',
    svg: svg(`<rect x="8" y="64" width="184" height="72" rx="36" fill="#5b4cf5" stroke="${INK}" stroke-width="8"/>
      <path d="M30 100h26M48 88l10 12-10 12" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>${text('分享出去', 28, '#fff', 110, '#5b4cf5').replace('x="100"', 'x="124"')}`),
  },
  { id: 'badge-firstcome', name: '先搶先贏', category: 'badge', svg: svg(`${burst('#ffd54a', 14, 92, 72)}${text('先搶', 38, INK, 92, '#fff')}${text('先贏', 38, '#ff4d4d', 140, '#fff')}`) },
  {
    id: 'badge-bestseller', name: '熱銷冠軍', category: 'badge',
    svg: svg(`<rect x="12" y="62" width="176" height="76" rx="38" fill="#ffb800" stroke="${INK}" stroke-width="8"/>${text('熱銷冠軍', 30, '#fff', 110, '#ff7a3d')}`),
  },
  {
    id: 'badge-vlog', name: 'VLOG', category: 'badge',
    svg: svg(`${burst('#5b4cf5', 12, 90, 72)}${text('VLOG', 36, '#fff', 114)}`),
  },
  {
    id: 'badge-today', name: '今日限定', category: 'badge',
    svg: svg(`<rect x="18" y="58" width="164" height="84" rx="20" fill="#ff7a59" stroke="${INK}" stroke-width="8" transform="rotate(4 100 100)"/>${text('今日限定', 28, '#fff', 112)}`),
  },
];

const pillBadge = (id: string, name: string, fill: string, label: string, size: number): StickerDef => ({
  id, name, category: 'badge',
  svg: svg(`<rect x="14" y="58" width="172" height="84" rx="42" fill="${fill}" stroke="${INK}" stroke-width="8"/>${text(label, size, '#fff', 100 + size * 0.36)}`),
});
badges.push(
  pillBadge('badge-bogo', '買一送一', '#e0338a', '買一送一', 38),
  pillBadge('badge-newarrival', '新品上市', '#2f7bff', '新品上市', 38),
  pillBadge('badge-limitedqty', '限量', '#7a4cf5', '限量', 54),
  pillBadge('badge-no1', '第一名', '#f0a000', '第一名', 44),
  pillBadge('badge-exclusive', '獨家', '#16a085', '獨家', 54),
  pillBadge('badge-mustbuy', '必買', '#e53935', '必買', 54),
  pillBadge('badge-unbox', '開箱', '#0f9d58', '開箱', 54),
  pillBadge('badge-tutorial', '教學', '#3949ab', '教學', 54),
);


// ---------- 指示：箭頭、圈選、底線 ----------
const pointers: StickerDef[] = [
  {
    id: 'arrow-right', name: '箭頭（右）', category: 'pointer',
    svg: svg(`<path d="M24 120c40-60 90-70 130-48" fill="none" stroke="${INK}" stroke-width="22" stroke-linecap="round"/>
      <path d="M24 120c40-60 90-70 130-48" fill="none" stroke="#ff4d4d" stroke-width="12" stroke-linecap="round"/>
      <path d="M128 44l40 32-46 18z" fill="#ff4d4d" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow-down', name: '箭頭（下）', category: 'pointer',
    svg: svg(`<path d="M100 16v110" stroke="${INK}" stroke-width="30" stroke-linecap="round"/><path d="M100 16v110" stroke="#ffd54a" stroke-width="18" stroke-linecap="round"/>
      <path d="M52 110h96l-48 70z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'circle-mark', name: '紅圈', category: 'pointer',
    svg: svg(`<path d="M150 46C114 18 34 34 24 92s54 92 110 76 62-80 18-118c-14-12-34-16-50-14" fill="none" stroke="#ff4d4d" stroke-width="12" stroke-linecap="round"/>`),
  },
  {
    id: 'underline', name: '底線', category: 'pointer',
    svg: svg(`<path d="M14 110c40-14 90-18 172-6M30 136c50-10 96-10 140-2" fill="none" stroke="#ff4d4d" stroke-width="12" stroke-linecap="round"/>`),
  },
  {
    id: 'cursor', name: '點擊', category: 'pointer',
    svg: svg(`<path d="M60 30l90 72-40 6 22 44-18 8-22-44-32 26z" fill="#fff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <path d="M36 30l-14-12M40 56H20M58 14V0" stroke="#ff7a59" stroke-width="8" stroke-linecap="round"/>`),
  },
  { id: 'exclaim', name: '驚嘆號', category: 'pointer', svg: svg(`${burst('#ff4d4d', 10, 90, 66)}<rect x="88" y="44" width="24" height="70" rx="12" fill="#fff" stroke="${INK}" stroke-width="6"/><circle cx="100" cy="140" r="14" fill="#fff" stroke="${INK}" stroke-width="6"/>`) },
  {
    id: 'question', name: '問號', category: 'pointer',
    svg: svg(`<circle cx="100" cy="96" r="80" fill="#5b4cf5" stroke="${INK}" stroke-width="8"/>
      <path d="M72 76a28 28 0 1 1 40 26c-8 4-12 10-12 18v6" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round"/><circle cx="100" cy="150" r="10" fill="#fff"/>`),
  },
  {
    id: 'arrow-left', name: '箭頭（左）', category: 'pointer',
    svg: svg(`<path d="M176 120c-40-60-90-70-130-48" fill="none" stroke="${INK}" stroke-width="22" stroke-linecap="round"/>
      <path d="M176 120c-40-60-90-70-130-48" fill="none" stroke="#ff4d4d" stroke-width="12" stroke-linecap="round"/>
      <path d="M72 44l-40 32 46 18z" fill="#ff4d4d" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow-up', name: '箭頭（上）', category: 'pointer',
    svg: svg(`<path d="M100 184V74" stroke="${INK}" stroke-width="30" stroke-linecap="round"/><path d="M100 184V74" stroke="#ffd54a" stroke-width="18" stroke-linecap="round"/>
      <path d="M52 90h96l-48-70z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'highlight-box', name: '方框圈選', category: 'pointer',
    svg: svg(`<path d="M20 36q80-14 160 2q10 64-4 126q-78 12-156-4Q10 100 20 36z" fill="none" stroke="#ff4d4d" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`),
  },
  {
    id: 'pointer-swipe', name: '滑動提示', category: 'pointer',
    svg: svg(`<path d="M60 150c-10-50 10-90 60-96" fill="none" stroke="${INK}" stroke-width="20" stroke-linecap="round"/>
      <path d="M60 150c-10-50 10-90 60-96" fill="none" stroke="#5b4cf5" stroke-width="10" stroke-linecap="round"/>
      <circle cx="60" cy="150" r="16" fill="#5b4cf5" stroke="${INK}" stroke-width="6"/>`),
  },
  {
    id: 'pointer-tap', name: '輕觸', category: 'pointer',
    svg: svg(`<circle cx="100" cy="100" r="34" fill="#fff" stroke="${INK}" stroke-width="8"/>
      <path d="M100 36v-20M100 164v20M36 100h-20M164 100h20" stroke="#ff4d4d" stroke-width="10" stroke-linecap="round"/>`),
  },
];

const straightArrow = (angle: number) => svg(`<g transform="rotate(${angle} 100 100)"><path d="M24 100h96" stroke="${INK}" stroke-width="30" stroke-linecap="round"/><path d="M24 100h96" stroke="#ff4d4d" stroke-width="18" stroke-linecap="round"/><path d="M112 54l70 46-70 46z" fill="#ff4d4d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/></g>`);
pointers.push(
  { id: 'arrow-upright', name: '箭頭（右上）', category: 'pointer', svg: straightArrow(-45) },
  { id: 'arrow-upleft', name: '箭頭（左上）', category: 'pointer', svg: straightArrow(-135) },
  { id: 'arrow-downright', name: '箭頭（右下）', category: 'pointer', svg: straightArrow(45) },
  { id: 'arrow-downleft', name: '箭頭（左下）', category: 'pointer', svg: straightArrow(135) },
  {
    id: 'arrow-curve', name: '彎箭頭', category: 'pointer',
    svg: svg(`<path d="M30 160c-14-72 36-118 104-100" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round"/><path d="M30 160c-14-72 36-118 104-100" fill="none" stroke="#ff9f1c" stroke-width="14" stroke-linecap="round"/>
      <path d="M124 26l56 30-52 40z" fill="#ff9f1c" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow-double', name: '雙箭頭', category: 'pointer',
    svg: svg(`<path d="M52 100h96" stroke="${INK}" stroke-width="28" stroke-linecap="round"/><path d="M52 100h96" stroke="#2f7bff" stroke-width="16" stroke-linecap="round"/>
      <path d="M62 56L8 100l54 44z" fill="#2f7bff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M138 56l54 44-54 44z" fill="#2f7bff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'mark-magnify', name: '放大鏡圈選', category: 'pointer',
    svg: svg(`<circle cx="84" cy="84" r="54" fill="rgba(255,255,255,.25)" stroke="${INK}" stroke-width="26"/><circle cx="84" cy="84" r="54" fill="none" stroke="#ffd54a" stroke-width="14"/>
      <path d="M124 124l50 50" stroke="${INK}" stroke-width="30" stroke-linecap="round"/><path d="M124 124l50 50" stroke="#ff9f1c" stroke-width="16" stroke-linecap="round"/>`),
  },
  {
    id: 'mark-star', name: '星星標記', category: 'pointer',
    svg: svg(`<path d="M100 14l26 56 62 8-46 42 12 60-54-30-54 30 12-60L12 78l62-8z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <path d="M72 70l-30 6" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".7"/>`),
  },
);


// ---------- 裝飾 ----------
const heartPath = 'M100 172C40 128 16 96 16 66c0-28 22-46 46-46 18 0 30 10 38 24 8-14 20-24 38-24 24 0 46 18 46 46 0 30-24 62-84 106z';
const starPath = (cx: number, cy: number, r1: number, r2: number) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? r2 : r1;
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
};

const decos: StickerDef[] = [
  { id: 'heart', name: '愛心', category: 'deco', svg: svg(`<path d="${heartPath}" fill="#ff4d6d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M48 60q6-16 22-18" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".7"/>`) },
  { id: 'star', name: '星星', category: 'deco', svg: svg(`<polygon points="${starPath(100, 106, 88, 40)}" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`) },
  {
    id: 'sparkles', name: '閃亮', category: 'deco',
    svg: svg(`<path d="M86 20q10 56 62 66-52 10-62 66-10-56-62-66 52-10 62-66z" fill="#ffd54a" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
      <path d="M156 112q5 26 30 31-25 5-30 31-5-26-30-31 25-5 30-31z" fill="#7cd7ff" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M150 18q3 16 18 19-15 3-18 19-3-16-18-19 15-3 18-19z" fill="#ff8ab3" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`),
  },
  {
    id: 'fire', name: '火焰', category: 'deco',
    svg: svg(`<path d="M100 10c14 40 66 56 66 112a66 66 0 0 1-132 0c0-34 20-50 28-72 10 22 18 28 24 30-4-32 4-50 14-70z" fill="#ff6b3d" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <path d="M100 92c6 20 34 28 34 58a34 34 0 0 1-68 0c0-18 10-26 14-38 6 10 10 14 12 14-2-16 2-24 8-34z" fill="#ffd54a"/>`),
  },
  {
    id: 'crown', name: '皇冠', category: 'deco',
    svg: svg(`<path d="M24 150l-8-92 50 40 34-62 34 62 50-40-8 92z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <rect x="24" y="150" width="152" height="24" rx="6" fill="#ffb800" stroke="${INK}" stroke-width="8"/><circle cx="100" cy="122" r="12" fill="#ff4d6d" stroke="${INK}" stroke-width="5"/>`),
  },
  {
    id: 'music', name: '音符', category: 'deco',
    svg: svg(`<path d="M74 140V44l96-22v96" fill="none" stroke="${INK}" stroke-width="12" stroke-linejoin="round"/><path d="M74 64l96-22" stroke="${INK}" stroke-width="22"/>
      <ellipse cx="54" cy="142" rx="28" ry="22" fill="#5b4cf5" stroke="${INK}" stroke-width="8"/><ellipse cx="150" cy="120" rx="28" ry="22" fill="#ff7a59" stroke="${INK}" stroke-width="8"/>`),
  },
  {
    id: 'thumbs-up', name: '比讚', category: 'deco',
    svg: svg(`<path d="M66 86l34-60c18 0 24 16 20 32l-6 24h46a16 16 0 0 1 16 18l-12 64a18 18 0 0 1-18 14H66z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <rect x="22" y="84" width="40" height="96" rx="8" fill="#5b4cf5" stroke="${INK}" stroke-width="8"/>`),
  },
  { id: 'lightning', name: '閃電', category: 'deco', svg: svg(`<path d="M118 10L40 112h50l-18 78 88-112h-52z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`) },
  {
    id: 'bubble', name: '對話框', category: 'deco',
    svg: svg(`<path d="M30 30h140a20 20 0 0 1 20 20v76a20 20 0 0 1-20 20h-74l-44 36 8-36H30a20 20 0 0 1-20-20V50a20 20 0 0 1 20-20z" fill="#fff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <circle cx="62" cy="88" r="11" fill="${INK}"/><circle cx="100" cy="88" r="11" fill="${INK}"/><circle cx="138" cy="88" r="11" fill="${INK}"/>`),
  },
  {
    id: 'balloon', name: '氣球', category: 'deco',
    svg: svg(`<ellipse cx="100" cy="84" rx="56" ry="64" fill="#ff7aa8" stroke="${INK}" stroke-width="8"/>
      <path d="M86 146q14 8 28 0l-6 14h-16z" fill="${INK}"/>
      <path d="M100 160q-10 20 6 34" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="78" cy="56" rx="14" ry="20" fill="#fff" opacity=".4" transform="rotate(-20 78 56)"/>`),
  },
  {
    id: 'gift', name: '禮物', category: 'deco',
    svg: svg(`<rect x="30" y="90" width="140" height="92" rx="8" fill="#ff4d6d" stroke="${INK}" stroke-width="8"/>
      <rect x="30" y="90" width="140" height="28" fill="#ffd54a" stroke="${INK}" stroke-width="8"/>
      <rect x="90" y="90" width="20" height="92" fill="#ffd54a"/>
      <path d="M100 90c-30-50-70-16-40 0zM100 90c30-50 70-16 40 0z" fill="#ffd54a" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`),
  },
  {
    id: 'camera', name: '相機', category: 'deco',
    svg: svg(`<rect x="22" y="58" width="156" height="108" rx="16" fill="#1f1d2b" stroke="${INK}" stroke-width="6"/>
      <rect x="70" y="36" width="60" height="26" rx="8" fill="#1f1d2b"/>
      <circle cx="100" cy="112" r="38" fill="#fff" stroke="#5b4cf5" stroke-width="10"/><circle cx="100" cy="112" r="16" fill="#5b4cf5"/>
      <circle cx="150" cy="80" r="6" fill="#ff4d4d"/>`),
  },
  {
    id: 'confetti', name: '彩紙', category: 'deco',
    svg: svg(`<rect x="30" y="24" width="20" height="20" rx="4" fill="#ff4d6d" stroke="${INK}" stroke-width="4" transform="rotate(20 40 34)"/>
      <circle cx="150" cy="40" r="12" fill="#5b4cf5" stroke="${INK}" stroke-width="4"/>
      <rect x="140" y="130" width="20" height="20" rx="4" fill="#19b38a" stroke="${INK}" stroke-width="4" transform="rotate(-15 150 140)"/>
      <polygon points="${starPath(60, 150, 20, 9)}" fill="#ffd54a" stroke="${INK}" stroke-width="4"/>
      <circle cx="100" cy="90" r="9" fill="#ff9d2f" stroke="${INK}" stroke-width="3"/>
      <rect x="80" y="20" width="14" height="14" rx="3" fill="#7cd7ff" stroke="${INK}" stroke-width="3" transform="rotate(35 87 27)"/>`),
  },
  {
    id: 'rainbow', name: '彩虹', category: 'deco',
    svg: svg(`<path d="M20 150a80 80 0 0 1 160 0" fill="none" stroke="#ff4d6d" stroke-width="14"/>
      <path d="M34 150a66 66 0 0 1 132 0" fill="none" stroke="#ffb800" stroke-width="14"/>
      <path d="M48 150a52 52 0 0 1 104 0" fill="none" stroke="#19b38a" stroke-width="14"/>
      <path d="M62 150a38 38 0 0 1 76 0" fill="none" stroke="#5b4cf5" stroke-width="14"/>`),
  },
  {
    id: 'trophy', name: '獎盃', category: 'deco',
    svg: svg(`<path d="M70 40h60v50a30 30 0 0 1-60 0z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
      <path d="M70 50H44a16 16 0 0 0 0 32h12M130 50h26a16 16 0 0 1 0 32h-12" fill="none" stroke="${INK}" stroke-width="7"/>
      <rect x="86" y="120" width="28" height="22" fill="#ffb800" stroke="${INK}" stroke-width="6"/>
      <rect x="64" y="142" width="72" height="18" rx="6" fill="#ff7a3d" stroke="${INK}" stroke-width="7"/>`),
  },
];

decos.push(
  {
    id: 'snowflake', name: '雪花', category: 'deco',
    svg: svg([0, 60, 120].map((a) => `<g transform="rotate(${a} 100 100)"><path d="M100 22v156M100 52l-18-16M100 52l18-16M100 148l-18 16M100 148l18 16" fill="none" stroke="${INK}" stroke-width="22" stroke-linecap="round"/><path d="M100 22v156M100 52l-18-16M100 52l18-16M100 148l-18 16M100 148l18 16" fill="none" stroke="#8fe0ff" stroke-width="10" stroke-linecap="round"/></g>`).join('')),
  },
  {
    id: 'flower', name: '花朵', category: 'deco',
    svg: svg(`${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="100" cy="50" rx="24" ry="38" fill="#ff8fb8" stroke="${INK}" stroke-width="7" transform="rotate(${a} 100 100)"/>`).join('')}<circle cx="100" cy="100" r="26" fill="#ffd54a" stroke="${INK}" stroke-width="7"/>`),
  },
  {
    id: 'moon', name: '月亮', category: 'deco',
    svg: svg(`<path d="M128 22a80 80 0 1 0 50 130A64 64 0 0 1 128 22z" fill="#ffd54a" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><circle cx="62" cy="108" r="9" fill="#f0b82a"/><circle cx="84" cy="146" r="6" fill="#f0b82a"/>`),
  },
  {
    id: 'sun', name: '太陽', category: 'deco',
    svg: svg(`${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M100 14v26" stroke="${INK}" stroke-width="20" stroke-linecap="round" transform="rotate(${a} 100 100)"/><path d="M100 14v26" stroke="#ff9f1c" stroke-width="9" stroke-linecap="round" transform="rotate(${a} 100 100)"/>`).join('')}<circle cx="100" cy="100" r="46" fill="#ffd54a" stroke="${INK}" stroke-width="8"/>`),
  },
  {
    id: 'cloud', name: '雲朵', category: 'deco',
    svg: svg(`<path d="M56 148a32 32 0 0 1 2-62a44 44 0 0 1 84-6a36 36 0 0 1 4 68z" fill="#fff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M70 120q10-12 24-8" fill="none" stroke="#cfe8ff" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    id: 'banknote', name: '鈔票', category: 'deco',
    svg: svg(`<rect x="16" y="56" width="168" height="90" rx="10" fill="#7ed37e" stroke="${INK}" stroke-width="8" transform="rotate(-6 100 100)"/><circle cx="100" cy="101" r="26" fill="#c8f2c8" stroke="${INK}" stroke-width="6" transform="rotate(-6 100 100)"/>${text('$', 40, '#1f7a3a', 116, '#fff').replace('x="100"', 'x="99"')}`),
  },
  {
    id: 'diamond', name: '鑽石', category: 'deco',
    svg: svg(`<path d="M52 40h96l36 44-84 98L16 84z" fill="#5ad1ff" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M16 84h168M72 40l-20 44 48 98M128 40l20 44-48 98" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M60 58l14-10" stroke="#fff" stroke-width="7" stroke-linecap="round"/>`),
  },
  {
    id: 'heart-bubble', name: '愛心氣泡', category: 'deco',
    svg: svg(`<circle cx="100" cy="100" r="82" fill="rgba(255,255,255,.55)" stroke="${INK}" stroke-width="8"/><ellipse cx="68" cy="62" rx="16" ry="9" fill="#fff" transform="rotate(-35 68 62)"/>
      <path d="M100 150c-44-26-40-62-18-64 8-1 14 4 18 12 4-8 10-13 18-12 22 2 26 38-18 64z" fill="#ff4d6d" stroke="${INK}" stroke-width="6"/>`),
  },
);


export const STICKERS: StickerDef[] = [...faces, ...badges, ...pointers, ...decos];
const byId = new Map(STICKERS.map((s) => [s.id, s]));
export const stickerDef = (id: string) => byId.get(id);

export const stickerUrl = (s: StickerDef) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.svg)}`;

/** 貼紙圖片快取（canvas 繪製用），載入完成後呼叫 onLoad 重畫 */
const images = new Map<string, HTMLImageElement>();
function stickerAsset(id: string) {
  let img = images.get(id);
  if (!img) {
    const def = byId.get(id);
    if (!def) return null;
    img = new Image();
    img.src = stickerUrl(def);
    images.set(id, img);
  }
  return img;
}

export function stickerImage(id: string, onLoad?: () => void) {
  const img = stickerAsset(id);
  if (!img) return null;
  if (!img.complete && onLoad && !img.onload) img.onload = onLoad;
  return img.complete && img.naturalWidth ? img : null;
}

/** 自己上傳的貼紙：依素材網址快取 */
const custom = new Map<string, HTMLImageElement>();
function customAsset(url: string) {
  let img = custom.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    custom.set(url, img);
  }
  return img;
}
export function customImage(url: string, onLoad?: () => void) {
  const img = customAsset(url);
  if (!img.complete && onLoad && !img.onload) img.onload = onLoad;
  return img.complete && img.naturalWidth ? img : null;
}
export async function prepareCustomStickers(urls: string[], signal?: AbortSignal) {
  await Promise.all([...new Set(urls)].map((url) => {
    const img = customAsset(url);
    return waitForReady(img, ['load'], () => img.complete && img.naturalWidth > 0, () => img.complete && !img.naturalWidth, '貼紙', signal);
  }));
}

export async function prepareStickers(ids: string[], signal?: AbortSignal) {
  await Promise.all([...new Set(ids)].map((id) => {
    const img = stickerAsset(id);
    if (!img) throw new Error('專案中有無法使用的貼紙，請移除後再試。');
    return waitForReady(img, ['load'], () => img.complete && img.naturalWidth > 0,
      () => img.complete && !img.naturalWidth, '貼紙', signal);
  }));
}
