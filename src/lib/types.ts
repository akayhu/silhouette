import type { ClipFilter } from './filters';

export type Plan = 'free' | 'pro';
export type PlanSource = 'paid' | 'admin' | 'promo' | 'trial' | null;

export interface User {
  id: string;
  email: string;
  name: string;
  plan: Plan;
  role: 'user' | 'admin';
  planSource: PlanSource;
  planRenewsAt: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  usage: { projectsThisMonth: number; projectLimit: number | null };
}

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string | null;
  current: boolean;
}

export type AdminAuditAction = 'grant' | 'revoke' | 'reset-password' | 'delete-user' | 'create-promo-code' | 'disable-promo-code' | 'enable-promo-code' | 'resend-verification' | 'export-csv';

export interface AdminAuditEntry {
  id: string;
  adminEmail: string;
  action: AdminAuditAction;
  targetUserId: string | null;
  targetEmail: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface PromoCode {
  /** 停用時間；沒有 = 可以使用 */
  disabledAt?: string | null;
  code: string;
  kind: 'months' | 'discount';
  months: number;
  discountAmount: number | null;
  createdAt: string;
  redemptions: number;
}

export type Aspect = '9:16' | '16:9' | '1:1';
export type MediaKind = 'video' | 'image' | 'audio';

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  url: string;
  duration: number;
  width?: number;
  height?: number;
  /** 朗讀產生的音訊會標記來源，素材庫用來分組 */
  origin?: 'upload' | 'tts' | 'library' | 'record' | 'stem';
  /** 影片／圖片的小縮圖（data URL），時間軸和素材庫使用 */
  thumb?: string;
  /** 去浮水印區域（套用在這個素材的所有片段） */
  erase?: EraseRegion[];
  /** 音訊波形（0–1），音樂面板顯示用 */
  peaks?: number[];
  /** 配樂庫曲目標示的速度 */
  bpm?: number;
  /** 整首的響度（LUFS），加入配樂時用來決定音量 */
  lufs?: number;
  /** 我的音樂：加入音軌時只用這一段（起點、終點秒數）；沒設定 = 整首 */
  useRange?: [number, number];
  /** 偵測到的節拍：速度和第一拍的位置（秒） */
  beat?: { bpm: number; offset: number };
  /** 本機素材：檔案只存在使用者的裝置，帳戶裡只記檔名與大小（換裝置時用來配對重新提供的檔案） */
  local?: { fileName: string; size: number; type: string };
  /** 預覽用的小尺寸代理檔（只在這次開啟有效的本機網址，不存進專案；匯出一律用原檔） */
  proxy?: string;
  /** 自己下的標籤，素材庫搜尋和篩選用 */
  tags?: string[];
  /** 音訊倒放檔：原本的素材 id（再倒放一次就換回去） */
  reverseOf?: string;
  /** 音訊歸類（配樂／音效／人聲）；沒有設定時依來源判斷。倒放檔沿用原本的歸類 */
  cat?: 'music' | 'voice' | 'sfx';
  /** 自己上傳的貼紙用的圖片：不列在素材庫 */
  sticker?: boolean;
  /** 收藏：固定排在素材庫最前面 */
  fav?: boolean;
  /** 素材庫的資料夾名稱 */
  folder?: string;
  /** 素材庫：之後插入時預設用這一段（入點～出點，秒） */
  defaultRange?: { in: number; out: number };
  /** 常用圖片：這張圖的疊加預設與分組 */
  picPreset?: { pos: 'tl' | 'tr' | 'bl' | 'br' | 'center' | 'top' | 'bottom'; scale: number; opacity: number; span: 'whole' | 'secs'; secs: number };
  picGroup?: 'logo' | 'watermark' | 'card' | 'bg';
  /** 匯入時讀到的音軌與幀率資訊（素材體檢用） */
  health?: { audio?: boolean; vfr?: boolean; fps?: number };
  /** 加入素材庫的時間（毫秒），「最新加入」排序用 */
  added?: number;
  /** 程式產生的內建素材（沒有版權問題）：種類名稱 */
  builtin?: string;
  /** 拍攝（檔案修改）時間，毫秒；混剪依時間排序和分日用 */
  taken?: number;
  /** 顏色標籤（跟標記點同一組顏色）與備註，素材庫整理用 */
  color?: string;
  note?: string;
}

export type EraseMode = 'fill' | 'blur' | 'mosaic' | 'color';

/** 座標是相對於原始畫面的比例（0–1） */
export interface EraseRegion {
  id: string;
  /** 自動偵測時判斷的類型，面板上用來標示 */
  kind?: 'logo' | 'subtitle';
  x: number;
  y: number;
  w: number;
  h: number;
  mode: EraseMode;
  /** 模糊程度／馬賽克格子大小的倍率，沒有就是 1 */
  strength?: number;
  /** 邊緣柔化 0–1（往框外漸淡，框內維持完全蓋住） */
  feather?: number;
  /** 色塊模式的顏色 */
  color?: string;
  /** 只在這段素材時間（秒）蓋住，沒有就是整支 */
  from?: number;
  to?: number;
  /** 跟著物體移動：各素材時間的框左上角位置 */
  track?: { t: number; x: number; y: number }[];
  /** 形狀：預設矩形；橢圓比較貼臉和圓形 Logo */
  shape?: 'rect' | 'ellipse';
  /** 暫時關閉：預覽和匯出都不蓋，框還留著 */
  off?: boolean;
  /** 自己取的名字，框多的時候好找 */
  label?: string;
  /** 出現和消失時漸變的秒數（0～2），沒有就是直接出現 */
  fade?: number;
  /** 追蹤時跟丟的素材時間（秒），給匯出前檢查和重新對準用 */
  lost?: number[];
  /** 這一刻的處理強度 0～1（只在計算時帶上，不存檔） */
  alpha?: number;
}

/** 主軌（影片／圖片）採磁吸排列，start 由前面片段的長度推算 */
/** 畫面在預覽中的擺放方式；x、y 為相對畫布中心的位移（畫布寬高的比例） */
export interface ClipCrop {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** 某個素材時間（秒）的畫面位置、大小、角度、不透明度 */
/** 關鍵影格到下一個關鍵影格之間的變化方式 */
export type KeyframeEase = 'inOut' | 'linear' | 'in' | 'out' | 'back' | 'hold';

export interface Keyframe {
  t: number;
  /** 從這個關鍵影格到下一個之間怎麼變化；沒設定 = 平順（慢入慢出） */
  ease?: KeyframeEase;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  /** 寬、高另外拉伸（1 = 不變，乘在大小上）；沒設定 = 不拉伸 */
  sx?: number;
  sy?: number;
}

export interface ClipChroma {
  color: string;
  similarity: number;
  smooth: number;
}

export interface ClipTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  fit: 'contain' | 'cover';
  /** 左右／上下翻轉 */
  flipX?: boolean;
  flipY?: boolean;
  /** 裁掉原始畫面四邊的比例 */
  crop?: ClipCrop;
  /** 分割畫面版型用：把這個片段的畫面限制在畫布的這個矩形內（0–1 比例），避免「填滿畫面」時蓋到別的區域 */
  clipRegion?: { x: number; y: number; w: number; h: number };
}

/** 轉場種類清單（唯一來源）：型別和首頁數字帶都從這裡算數量，不用手動對帳 */
export const TRANSITION_TYPES = [
  'fade', 'flash', 'dip', 'slideLeft', 'slideRight', 'slideUp', 'zoom', 'blur', 'wipe', 'circle',
  'slideDown', 'wipeUp', 'shutter', 'spin',
  'diagonal', 'iris', 'pixelate', 'mirrorSplit', 'flipCard', 'ripple', 'glitch', 'stretch', 'bounceUp', 'doubleWipe', 'rotate3d',
  'softWipe', 'doors', 'mosaic',
] as const;

export type TransitionType = (typeof TRANSITION_TYPES)[number];

/** 從前一個片段轉到這個片段的轉場；兩段會重疊 duration 秒 */
export interface Transition {
  type: TransitionType;
  duration: number;
  /** 速度曲線；沒有設定 = 平順 */
  ease?: import('./transitionTools').TransitionEase;
}

/** 美肌：0–100，0 代表不處理 */
export interface ClipBeauty {
  smooth: number;
  whiten: number;
  rosy: number;
  /** 磨皮後加回的細紋理 */
  texture?: number;
  /** 膚色冷暖（-50～50） */
  warm?: number;
  /** 偏黃（負）↔ 偏粉（正），-50～50 */
  blush?: number;
  /** 古銅 */
  tan?: number;
  /** 臉部補光：只提亮暗部 */
  fill?: number;
  /** 去油光 */
  matte?: number;
  /** 勻膚色：把局部偏紅、偏黃的色塊拉向周圍的平均色 */
  even?: number;
  /** 只修人像（用人物分割，背景不動） */
  person?: boolean;
  /** 只處理臉部範圍（用瀏覽器臉部偵測的取樣），faceNeck 一併處理脖子 */
  faceOnly?: boolean;
  faceNeck?: boolean;
  /** 臉部偵測的取樣（素材秒數＋臉框 0～1），只對這段素材有效 */
  faces?: import('./beautyExtra').FaceSample[];
  /** 強度曲線：素材秒數 → 倍數 0～1，乘在所有美肌數值上 */
  env?: import('./beautyExtra').EnvPoint[];
  /** 點畫面取到的膚色色度（0～1 的 Cb、Cr） */
  skinAt?: [number, number];
  spots?: BeautySpot[];
}

/** 要修掉的痘痘：u、v 是原始畫面上的位置（0～1），r 是半徑（相對畫面寬） */
export interface BeautySpot {
  id: string;
  u: number;
  v: number;
  r: number;
  /** 點下去那一刻的素材秒數（追蹤從這裡開始） */
  at: number;
  /** 追蹤結果：t 是素材秒數 */
  points?: { t: number; u: number; v: number }[];
}

/** 降噪：0–100，0 代表不處理（見 lib/denoise.ts） */
export interface ClipDenoise {
  strength: number;
  /** 一併壓低齒音頻段（人聲清理用） */
  deEss?: boolean;
  /** 雜訊閘門檻 0～100、壓多少 0～100、放開速度（毫秒）；沒填就跟著 strength */
  threshold?: number;
  reduce?: number;
  release?: number;
  /** 消除電流哼聲的基頻（Hz） */
  hum?: 50 | 60;
  /** 壓高頻嘶聲 0～100 */
  hiss?: number;
  /** 取樣到的雜音頻譜（sr 是取樣當時的取樣率），subtract 是扣掉的力道 0～100 */
  noise?: { sr: number; mag: number[] };
  subtract?: number;
  /** 去回音 0～100：壓掉講完話後拖長的殘響 */
  reverb?: number;
  /** 低頻切除（Hz），0 或沒填 = 不切；切掉冷氣、風、碰麥克風的隆隆聲 */
  lowCut?: number;
  /** 降噪強度曲線：素材秒數 → 0～1，乘在整個降噪的效果上（0 = 原聲） */
  env?: import('./noiseExtra').EnvPoint[];
}

/** 片段播放時的動態效果（運鏡） */
export type ClipMotion = 'none' | 'zoomIn' | 'zoomOut' | 'punch' | 'shake';

export interface VideoClip {
  /** 防手震的補償結果 */
  stab?: import('./stabilizeCore').ClipStab;
  /** 遮罩：只露出畫面的一塊 */
  mask?: import('./clipMask').ClipMask;
  id: string;
  mediaId: string;
  in: number;
  out: number;
  speed: number;
  volume: number;
  transform?: ClipTransform;
  transition?: Transition;
  filter?: ClipFilter;
  motion?: ClipMotion;
  beauty?: ClipBeauty;
  /** 去掉背景音樂後的人聲（涵蓋素材 [from, to] 秒）；off 表示暫時改回原聲 */
  vocals?: { mediaId: string; from: number; to: number; off?: boolean; /** AI 降噪產生的；before 是處理前原本用的聲音 */ ai?: boolean; before?: { mediaId: string; from: number; to: number; off?: boolean } };
  denoise?: ClipDenoise;
  keyframes?: Keyframe[];
  /** 綠幕摳像 */
  chroma?: ClipChroma;
  /** AI 人物去背 */
  cutout?: boolean;
  /** 去背邊緣修飾的筆劃 */
  cutoutFix?: import('./cutoutFix').CutoutFix;
  /** 人像背景虛化 0～100：去背時，背景改成同一畫面模糊（只有主軌片段） */
  cutoutBlur?: number;
  /** 曲線變速：同一組的幾小段，speed 是套用前的倍速 */
  curve?: { id: string; speed: number; preset: string };
  /** 倒放中：原本的素材和範圍 */
  reversed?: { mediaId: string; from: number; to: number; vocals?: { mediaId: string; from: number; to: number; off?: boolean } };
  /** 進場、出場、循環動畫 */
  anim?: ElementAnim;
  /** 變聲效果 */
  voice?: VoiceEffect;
  /** 音量關鍵影格（時間是素材秒數） */
  volEnv?: import('./volumeEnv').VolPoint[];
  /** 套用縮時前的音量，還原時用 */
  timelapse?: { volume: number };
  /** 等化器（低音、中音、高音） */
  eq?: import('./eq').Eq;
  /** 人聲壓縮器強度 0～100 */
  comp?: number;
  /** 變調與聲像 */
  tone?: import('./tone').Tone;
  /** 複合片段：相鄰、group 相同的主軌片段視為一組 */
  group?: string;
}

/** 音訊軌可自由擺放 */
export interface AudioClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  /** 淡入／淡出秒數 */
  fadeIn?: number;
  fadeOut?: number;
  /** 淡入淡出的曲線；沒有設定 = 直線 */
  fadeShape?: import('./fade').FadeShape;
  /** 播放快慢，1 為原速 */
  speed?: number;
  /** 人聲清理的降噪設定；volumeBefore 是清理前的音量，取消時還原 */
  denoise?: ClipDenoise & { volumeBefore?: number };
  /** 字幕配音：是哪一句、用什麼聲音念的、當時那句字幕的開始時間 */
  dub?: { captionId: string; key: string; at: number };
  /** 手動替某個轉場接點配的音效（值是後一段片段的 id） */
  junction?: string;
  /** 用了 AI 降噪的檔：處理前的素材和這個檔的起點秒數 */
  ai?: { mediaId: string; from: number };
  /** 在時間軸上標出節拍，裁剪時吸附（卡點） */
  beats?: boolean;
  /** 智能剪輯模板加的配樂／音效（重新套用模板時會先移除） */
  role?: 'template' | 'auto';
  /** 一鍵配音效加的這一個：配在哪種時刻、當初的位置與音量（之後被改過就視為手動調過，重配時保留）、是否釘住 */
  auto?: { kind: 'transition' | 'sticker' | 'caption' | 'highlight'; label: string; start0: number; vol0: number; pin?: boolean };
  /** 變聲效果 */
  voice?: VoiceEffect;
  /** 音量關鍵影格（時間是素材秒數） */
  volEnv?: import('./volumeEnv').VolPoint[];
  /** 等化器（低音、中音、高音） */
  eq?: import('./eq').Eq;
  /** 人聲壓縮器強度 0～100 */
  comp?: number;
  /** 變調與聲像 */
  tone?: import('./tone').Tone;
}

export type CaptionAnimation = 'none' | 'fade' | 'pop' | 'typewriter' | 'slide' | 'karaoke';

/** 文字陰影：blur、distance 是相對字級的百分比，angle 0° = 往右、90° = 往下 */
export interface CaptionShadow {
  color: string;
  opacity: number;
  blur: number;
  distance: number;
  angle: number;
}

export interface CaptionStyle {
  font: string;
  size: number;
  color: string;
  stroke: string;
  background: string | null;
  bold: boolean;
  /** 0 = 頂端、1 = 底端 */
  y: number;
  /** 水平中心位置，0 = 最左、1 = 最右；沒有設定 = 置中 */
  x?: number;
  animation: CaptionAnimation;
  /** 出場動畫（結束前 0.28 秒）；沒有設定 = 不做出場 */
  animationOut?: 'none' | 'fade' | 'pop' | 'slide';
  /** 卡拉 OK 動畫：唸到的字換成這個顏色；沒有設定 = 黃色 */
  highlight?: string;
  /** 沒有設定 = 無陰影 */
  shadow?: CaptionShadow | null;
  /** 自動偵測數字、「最」「超」「限時」等重點字詞變色；沒有設定 = 不強調 */
  emphasisColor?: string;
  /** 多行字幕的行高，字級的倍數；沒有設定 = 1.28（預設行距） */
  lineHeight?: number;
}

/** 字幕裡每個字（或詞）在時間軸上的位置，語音辨識產生；用來「改文字就剪影片」 */
export interface CaptionWord {
  text: string;
  start: number;
  end: number;
}

export interface Caption {
  id: string;
  start: number;
  end: number;
  text: string;
  /** 部分文字的樣式（變色、加粗）；位置是字數 */
  spans?: import('./captionSpans').CaptionSpan[];
  style: CaptionStyle;
  /** 逐字時間（時間軸秒數）。文字或位置被改到對不上時視為失效，改用整句時間 */
  words?: CaptionWord[];
  /** 文字剪輯裡手動標的說話者（A～D），只用來分色、選取與匯出 */
  speaker?: string;
  /** 雙語字幕：第二行的翻譯（顯示在原文下方、字小一點） */
  translation?: string;
  /** 翻譯當下的原文；之後原文改了就提醒翻譯可能過期 */
  translationOf?: string;
  /** 目前顯示的翻譯是哪種語言（en、zh…） */
  translationLang?: string;
  /** 翻過、但目前沒顯示的其他語言 */
  translationStash?: Record<string, { text: string; of: string }>;
  /** 翻譯行字級的縮放（0.6～1），翻得太長時縮小用 */
  translationScale?: number;
  /** 你在清單裡手動改過文字、翻譯或時間 */
  edited?: boolean;
  /** 第一次手動改字之前的文字（拿來學習校正字典） */
  origText?: string;
  /** 在字幕清單裡標記為「已校對」 */
  reviewed?: boolean;
  /** 智能剪輯加上的花字（重新套用模板時會先移除） */
  role?: 'flower' | 'card';
  /** 圖卡種類（role 是 card 時） */
  cardKind?: 'banner' | 'section' | 'lower' | 'end' | 'handle' | 'quote' | 'step' | 'price';
  /** 進場、出場、循環動畫 */
  anim?: ElementAnim;
}

export type StickerAnimation = 'none' | 'pop' | 'bounce' | 'wobble' | 'pulse' | 'spin' | 'float';

/** 畫面上的貼紙：x、y 是中心點位置（畫布寬高的比例），scale 1 = 短邊的 30% */
/** 疊加在主軌上方的影片／圖片（畫中畫）。lane 越大越上層 */
export interface OverlayClip {
  id: string;
  denoise?: ClipDenoise;
  /** 防手震的補償結果 */
  stab?: import('./stabilizeCore').ClipStab;
  /** 混合模式；沒有 = 正常 */
  blend?: import('./blend').BlendMode;
  /** 遮罩：只露出畫面的一塊 */
  mask?: import('./clipMask').ClipMask;
  /** 邊框、圓角、陰影 */
  frame?: import('./overlayFrame').OverlayFrame;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  speed: number;
  volume: number;
  lane: number;
  opacity: number;
  transform?: ClipTransform;
  filter?: ClipFilter;
  beauty?: ClipBeauty;
  /** 自動 B-roll 加的空鏡（重新套用時會先移除；使用者自己疊的不動） */
  role?: 'broll';
  keyframes?: Keyframe[];
  chroma?: ClipChroma;
  cutout?: boolean;
  /** 去背邊緣修飾的筆劃 */
  cutoutFix?: import('./cutoutFix').CutoutFix;
  /** 進場、出場、循環動畫 */
  anim?: ElementAnim;
}

export type VoiceEffect = 'chipmunk' | 'deep' | 'robot' | 'telephone' | 'echo' | 'room' | 'hall';

export type ScreenEffectKind = 'shake' | 'flash' | 'pulse' | 'vhs' | 'glitch' | 'leak' | 'oldfilm' | 'flare' | 'mirror' | 'kaleido' | 'blur' | 'duotone' | 'strobe' | 'flicker' | 'rgbflash' | 'spotlight' | 'magnify' | 'chroma' | 'pixelate' | 'vignette' | 'scanlines' | 'zoompulse' | 'invert' | 'motionblur' | 'handheld' | 'look';

export interface ScreenEffect {
  kind: ScreenEffectKind;
  /** 0～100 */
  strength: number;
  /** 淡入、淡出秒數 */
  fadeIn?: number;
  fadeOut?: number;
  /** 聚光燈與局部放大：中心位置與半徑（畫面比例） */
  x?: number;
  y?: number;
  size?: number;
  /** 時間範圍濾鏡（kind 是 look 時）：套哪一款濾鏡 */
  preset?: import('./filters').FilterId;
  /** 「跟著節拍」自動加的，重做時會先移除 */
  auto?: 'beat';
}

export interface ElementAnim {
  in?: 'fade' | 'pop' | 'zoom' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'spin';
  out?: ElementAnim['in'];
  loop?: 'breathe' | 'float' | 'swing' | 'shake' | 'blink';
}

export type ShapeKind = 'arrow' | 'circle' | 'rect' | 'block' | 'underline' | 'star' | 'heart' | 'triangle' | 'dashed' | 'double' | 'roundrect' | 'cross' | 'diamond' | 'hexagon' | 'bracket' | 'bubble';

export interface StickerShape {
  kind: ShapeKind;
  color: string;
  /** 線條粗細（寬度的百分比） */
  thickness: number;
  /** 高／寬 */
  ratio: number;
  /** 填滿；沒設定時圓圈、方框是只有外框，星形、愛心、三角形是填滿 */
  filled?: boolean;
  /** 第二個顏色：有的話顏色從 color 漸變到 color2 */
  color2?: string;
  /** 漸層方向（度，90 = 由上到下） */
  angle?: number;
  /** 陰影 */
  shadow?: boolean;
}

export interface StickerItem {
  id: string;
  stickerId: string;
  /** 有值就是自己上傳的貼紙：圖片存成專案素材（只在這台裝置） */
  mediaId?: string;
  /** 有值就是圖形，不是貼紙圖片 */
  shape?: StickerShape;
  /** 有值就是畫面特效：和貼紙放同一軌，作用在整個畫面 */
  effect?: ScreenEffect;
  /** 有值就是音樂波形：跟著聲音跳動的長條 */
  viz?: import('./visualizer').Viz;
  /** 有值就是進度條或倒數計時 */
  meter?: import('./meter').Meter;
  /** 物體追蹤的結果：貼紙會跟著畫面裡的物體移動（x、y 變成微調的偏移） */
  /** 「貼紙特效 → 自動」加的：keyword＝說到關鍵字、emotion＝語氣建議 */
  auto?: 'keyword' | 'emotion';
  track?: import('./tracking').Track;
  start: number;
  end: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  /** 水平翻轉 */
  flipX?: boolean;
  /** 色相旋轉 -180～180 度（內建貼紙換色） */
  hue?: number;
  /** 投影 */
  shadow?: boolean;
  /** 白色外框粗細 0～8 */
  outline?: number;
  animation: StickerAnimation;
  /** 進場、出場、循環動畫 */
  anim?: ElementAnim;
}

/** 時間軸的軌道：音訊依類型（背景音樂／人聲／音效）分成各自獨立的軌道，可各自鎖定、靜音 */
export type BaseTrackKey = 'caption' | 'sticker' | 'overlay' | 'main' | 'audio-music' | 'audio-voice' | 'audio-sfx';
/** 字幕依重疊自動分列（見 captionLanes），第 0 列沿用 'caption'，之後每列各自可以單獨鎖定 */
export type TrackKey = BaseTrackKey | `caption-${number}`;

/** 時間軸標記：不屬於任何軌道，單純標出某個時間點（節拍、轉場點…），方便之後點擊跳轉 */
export interface Marker {
  id: string;
  time: number;
  label?: string;
  /** 當作章節（匯出章節時間戳用） */
  chapter?: boolean;
  /** 標記的顏色（時間軸上顯示用） */
  color?: string;
  /** 一行備註，例如「這裡要補鏡頭」 */
  note?: string;
}

/** 影片封面：從影片挑一格畫面（或用一張圖片），再加上封面標題 */
export interface VideoCover {
  source: 'frame' | 'image';
  /** source 為 frame 時，取時間軸上第幾秒的畫面 */
  time: number;
  /** source 為 image 時，素材庫裡的圖片 */
  mediaId?: string;
  title: string;
  style: CaptionStyle;
  /** 匯出影片時，開頭 0.1 秒顯示封面（讓平台抓到封面） */
  inVideo: boolean;
  /** 小縮圖（我的專案列表使用） */
  thumb?: string;
}

/** 畫面背景（影片沒佔滿畫布時露出的部分） */
export interface Backdrop {
  style: 'solid' | 'gradient' | 'dots' | 'stripes' | 'grid' | 'stars' | 'flow' | 'image' | 'video';
  color: string;
  color2?: string;
  /** image／video：用素材庫的哪一個素材當背景（影片會循環播放、沒有聲音） */
  mediaId?: string;
  /** image／video：壓暗多少（0～0.8），避免背景搶走前景 */
  dim?: number;
}

/** 文字剪輯剪掉的一段：保留素材位置與字幕，之後可以單獨救回 */
export interface CutEntry {
  id: string;
  at: number;
  text: string;
  duration: number;
  /** 剪掉處前面、後面那一格在素材裡的位置，救回時用來找原處 */
  before: { mediaId: string; t: number } | null;
  after: { mediaId: string; t: number } | null;
  clips: VideoClip[];
  /** 字幕時間是相對於剪掉範圍的開頭 */
  captions: { whole: boolean; words?: CaptionWord[]; caption: Caption }[];
}

export interface ProjectData {
  /** 文字剪輯剪掉的紀錄（新的在前） */
  cutLog?: CutEntry[];
  /** 長素材自動分段出來的片段（列在素材庫裡的來源素材底下，點一下加到時間軸） */
  scenes?: import('./sceneDetect').SceneClip[];
  /** 隱藏的軌道：預覽和匯出都不畫（只有字幕、貼紙、疊加能隱藏） */
  hidden?: Partial<Record<'caption' | 'sticker' | 'overlay', boolean>>;
  /** 複合片段的名稱（key 是 group id） */
  groupNames?: Record<string, string>;
  /** 配樂閃避設定；沒設定 = 開啟，壓到原音量的 35% */
  duck?: { off?: boolean; amount?: number; /** 有旁白（朗讀／錄音）時影片原聲剩下的比例；沒有設定 = 不壓低 */ original?: number };
  /** 軌道靜音前各片段原本的音量（片段 id → 音量）；取消靜音時還原，重新整理也還在 */
  muteMemory?: Record<string, number>;
  /** 文字朗讀的稿子草稿與最近幾版 */
  voiceDraft?: { text: string; history: { text: string; at: number }[] };
  /** 分句重錄保留的多次錄音：字幕 id → 素材 id */
  voiceTakes?: Record<string, string[]>;
  /** 整支影片的片頭淡入、片尾淡出 */
  edgeFade?: import('./transitionTools').EdgeFade;
  /** 剪接點音訊淡化秒數（0.01～0.3）；沒有設定 = 不處理 */
  seam?: number;
  /** 沒有設定 = 同一畫面模糊放大 */
  backdrop?: Backdrop;
  /** 影片封面 */
  cover?: VideoCover;
  /** 專案預設濾鏡：新加入、之前沒用過的素材會自動套用 */
  defaultFilter?: import('./filters').ClipFilter;
  /** 專案內的人名、品牌與常見辨識錯字校正表 */
  captionDictionary?: { from: string; to: string }[];
  /** 鎖定的軌道：不能選取、編輯，也不會被其他軌的波紋刪除移動 */
  locks?: Partial<Record<TrackKey, boolean>>;
  aspect: Aspect;
  media: MediaItem[];
  clips: VideoClip[];
  audio: AudioClip[];
  captions: Caption[];
  stickers: StickerItem[];
  overlays: OverlayClip[];
  markers: Marker[];
  duration: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  thumbnail: string | null;
  aspect: Aspect;
  duration: number;
  createdAt: string;
  updatedAt: string;
}

export interface Project extends Omit<ProjectSummary, 'aspect' | 'duration'> {
  data: ProjectData;
}

export interface AdminStats {
  members: { total: number; paid: number; trial: number; free: number; adminGranted: number; newToday: number };
  revenue: { total: number; today: number; payments: number; inRange: number };
  daily: { date: string; amount: number; payments: number; signups: number; cumulative: number }[];
}

export interface AdminMember {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  plan: Plan;
  planSource: PlanSource;
  planRenewsAt: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  projects: number;
  totalPaid: number;
  lastPaymentAt: string | null;
  verified: boolean;
}

export interface AdminOrder {
  tradeNo: string;
  amount: number;
  /** renew-failed：定期定額的某一期扣款失敗 */
  status: 'pending' | 'paid' | 'failed' | 'renew-failed';
  createdAt: string;
  promoCode: string | null;
  message?: string | null;
  email?: string | null;
  name?: string | null;
  userId?: string;
  recurringCancelledAt?: string | null;
}

export interface AdminMemberDetail {
  user: AdminMember;
  lastProjectAt: string | null;
  devices: number;
  payments: { id: string; amount: number; cardLast4: string | null; createdAt: string }[];
  orders: AdminOrder[];
  failures: { tradeNo: string; amount: number; message: string | null; createdAt: string }[];
  redemptions: { code: string; redeemedAt: string }[];
}

export interface AdminSystem {
  lastBackupAt: string | null;
  backupCount: number;
  backupBytes: number;
  databaseBytes: number;
  uploadBytes: number;
  paymentEnv: 'test' | 'production';
  mailConfigured: boolean;
}

export interface Voice {
  id: string;
  locale: string;
  engine: 'system' | 'breezy';
  sample?: string;
  name?: string;
  desc?: string;
  custom?: boolean;
}

export interface LibraryTrack {
  id: string;
  title: string;
  category: 'music' | 'sfx';
  mood: string;
  bpm: number | null;
  desc: string;
  duration: number;
  url: string;
  peaks: number[];
  /** 封面圖（沒有的話面板會改用依 id 固定雜湊出的漸層色塊） */
  cover?: string;
}
