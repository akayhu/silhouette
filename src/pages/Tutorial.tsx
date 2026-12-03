import { useState, type ComponentType } from 'react';
import {
  ArrowRightLeft,
  AudioLines,
  Download,
  Film,
  Keyboard,
  Layers,
  LayoutTemplate,
  Lock,
  Moon,
  Palette,
  Play,
  Redo2,
  Scissors,
  Sparkles,
  Type,
  Undo2,
  Upload,
  Volume2,
} from 'lucide-react';
import { AppLayout } from '../components/Layout';
import { ProBadge } from '../components/ui';
import { SMART_TEMPLATES } from '../lib/templates';
import TUTORIAL from '../lib/tutorialSteps.json';

type Group = {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  intro: string;
  steps: string[];
  /** 'workspace'：用整體版面示意圖；其他則用左側工具列＋面板的示意圖 */
  tool: string;
  toolIcon: ComponentType<{ className?: string }>;
  rows: { label: string; tag?: string; pro?: boolean }[];
};

const GROUPS: Group[] = [
  {
    id: 'workspace',
    title: '編輯器介面',
    icon: LayoutTemplate,
    intro: '打開一個專案後，先認識畫面的三大區塊：頂部工具列、預覽畫面、時間軸與軌道，之後學其他功能會更順。',
    steps: [
      '頂部工具列：左邊是專案名稱（可以直接點了改）和自動儲存狀態；中間是復原／重做；右邊可以切換深色介面、預覽位置（上方或右側），還有畫面比例和「匯出」按鈕',
      '預覽畫面：下方圓形按鈕播放／暫停，可以開「參考線」顯示短影音安全框，避免重要內容被平台介面（按讚、留言）擋住；按住 ⌘／Ctrl 滾動可以縮放預覽',
      '時間軸分成 5 條軌道：字幕、貼紙、疊加、主軌（影片畫面）、音訊（音樂、人聲、音效各自獨立），每條軌道前面都有鎖定和靜音兩個按鈕',
      '點一下軌道上的片段就能選取、拖曳可以移動位置；右上角的「引導」可以切成四步驟精簡模式，熟悉後再關掉看全部工具',
      '不想一直用滑鼠的話，按 ? 打開完整快捷鍵列表，分割、裁剪、復原都有對應按鍵',
      '選取字幕、貼紙或疊加後，按 Alt＋方向鍵可以在畫面上微調位置，加 Shift 移得比較多',
      '想看整支影片的全貌：時間軸工具列的放大框圖示（或 Shift+Z）一鍵縮放；字幕、貼紙、疊加軌名稱旁的眼睛圖示可以隱藏整條軌，預覽和匯出都不會出現',
      '覺得預設按鍵不順手：在快捷鍵列表按常用功能旁的「改」，再按想要的鍵就換好了；和固定按鍵或其他功能衝突會提醒，「還原」回預設',
      '電腦跑得比較慢、預覽卡卡的：預覽工具列的「畫質」切到「中」或「低」，拖曳和播放會更順；匯出不受影響',
    ],
    tool: 'workspace',
    toolIcon: LayoutTemplate,
    rows: [],
  },
  {
    id: 'basics',
    title: '剪輯基礎',
    icon: Scissors,
    intro: '先把素材放進時間軸，再用分割、裁剪、拖曳排好順序，這是每支影片都會用到的第一步。',
    steps: [
      '點左側工具列的「素材」，上傳影片、圖片或音訊，也可以直接從音樂庫選一首配樂或音效',
      '素材庫放很多素材時：點一張卡片選取，Shift 選一段、Ctrl／⌘ 加減、Ctrl／⌘+A 全選，上方工具列一次加入時間軸或刪除',
      '素材很多找不到：素材庫上方搜尋名稱或標籤，用類型按鈕篩選，或按「沒用到的」；卡片上的標籤圖示可以幫素材加標籤',
      '想把素材放在指定位置：從素材庫把卡片直接拖到時間軸，丟在主軌會插在丟下的位置、丟在疊加軌會疊上去；複製的圖片也能直接 Ctrl／⌘+V 貼進來',
      '只想用素材的一小段：素材庫卡片上的眼睛圖示打開預覽，播放時按「設入點」「設出點」，再按「插入主軌最後」或「疊加」',
      '要錄教學或對鏡頭講話：上傳分頁按「錄螢幕或鏡頭」，選螢幕或鏡頭、決定要不要錄麥克風，倒數 3 秒後開始，按「停止並存檔」就會加進素材庫',
      '想用動態 GIF：直接上傳 .gif，會先在你的電腦轉成影片再加入；透明的地方會變黑色，疊加時把混合模式改成「濾色」就會消失',
      '背景想用自己的圖片或影片：「濾鏡」→ 左側「背景」下方的「用素材當背景」選素材庫的素材，影片會循環播放，可以調「背景變暗」',
      '手機拍的 4K 影片加進來後，素材庫會顯示「預覽加速中」，背景轉成小檔讓拖曳更順；轉好前照常能剪，匯出用的是原檔',
      '把素材拖到下方時間軸對應的軌道：主軌放影片畫面，疊加軌放子母畫面，音訊軌放配樂、人聲或音效',
      '點選片段後，用上方工具或快捷鍵 ⌘/Ctrl+B 在播放頭分割、Q／W 裁掉左右多餘的部分、Delete 刪除',
      '在片段上按右鍵可以直接分割、複製、刪除；按 ↑／↓ 在剪接點之間跳',
      '想把一個片段調好的樣子套到別的片段：右鍵「複製屬性」，選好其他片段再右鍵「貼上屬性」，濾鏡、美肌、去背、遮罩、動畫一次套上',
      '要圈重點：「貼紙特效」分頁左側「圖形」選箭頭、圓圈或框，拖到位置上再調顏色大小',
      '想讓貼紙跟著人或商品走：把貼紙放在物體上，播放頭移到貼紙的時間範圍內，右側「跟著物體移動（追蹤）」按「開始追蹤」，選追蹤框大小（物體小選小、大選大）；跟丟的話會告訴你在哪一秒，可以調整後重新追蹤',
      '要讓東西有進出場：點片段、貼紙或字幕，右側「進出場動畫」（影片片段在「動畫」分頁）挑進場、出場、循環',
      '想用品牌字型：點一句字幕，字型選單下方「匯入字型」',
      '想要星形、愛心、三角形這類裝飾：同一頁「圖形」選好後，右側可以改成填滿、加漸層色和陰影',
      '做音樂短片或 Podcast 影片：「貼紙特效 → 特效」下方的「音樂波形」選長條、上下對稱或圓點，會跟著音樂跳動，右側可調數量和顏色',
      '要放進度條或倒數：同一頁「進度條與倒數計時」點進度條（從開頭走到影片結尾）或倒數計時（預設 5 秒），在時間軸拖曳貼紙長短就是走完的時間',
      '想加畫面特效：「貼紙特效」分頁左側「特效」點震動、閃光、老電影、萬花筒等 15 種特效，在時間軸上拖到要的位置',
      '想要不同聲音：點影片或聲音片段，「變聲效果」挑一種',
      '想要有空間感的聲音：「變聲效果」除了花栗鼠、機器人，還有「空間：小房間」「空間：大廳」混響，大廳的殘響比較長',
      '音樂太悶或太尖：點音樂片段，「等化器」調低音、中音、高音，或直接點「人聲清晰」「柔和不刺耳」這類預設',
      '說話忽大忽小：點人聲或影片片段，「人聲壓縮」滑桿往右拉，聽起來會比較平均',
      '固定拍同一系列：做好一支後到「智能剪輯 → 我的」按「存目前樣式」，下一支直接套用',
      '要多一份一樣的：⌘/Ctrl+D 重複，或 ⌘/Ctrl+C 複製後把播放頭移到要的位置按 ⌘/Ctrl+V 貼上',
      '工具列雪花圖示把目前畫面定格 2 秒；相機圖示把這一格存成圖片',
      '怕改壞：右上角時鐘圖示的「版本歷史」會在匯出前、AI 剪輯前、每 10 分鐘自動存一份，也能自己存並取名，之後一鍵還原（也能復原）',
      '點影片片段，右側「畫面」分頁可以水平或垂直翻轉，「聲音」分頁能「聲音分離到音訊軌」單獨處理原聲',
      '畫面要修邊：右側「畫面」分頁的「裁切」選比例或拉四邊滑桿',
      '做動態效果：右側「動畫」分頁的「關鍵影格」，播放頭移到開頭按「在這裡加關鍵影格」，再移到後面調大小或位置；點到某個關鍵影格，可以選「到下一個關鍵影格的變化」，例如彈性、先快後慢',
      '要壓扁或拉長的 Q 彈效果：關鍵影格的「寬度拉伸」「高度拉伸」可以分開調',
      '節奏變化：右側「變速」分頁選曲線變速（匯出需即時播放一次），或按「倒放」讓片段倒過來',
      '想快轉縮時：「變速」分頁的「縮時」點 4、8 或 16 倍，片段變短並靜音，按「還原」回到原速；曲線變速選「自訂」可以拖 8 個點自己畫速度曲線',
      '素材拍壞了想換一段：選片段，在屬性面板按「從素材庫選」，裁切、濾鏡、特效、轉場都會保留',
      '想拿掉背景：右側「去背」分頁的「人物去背」勾「只留下人」；勾好後按下方「挑背景顏色」換底色。有殘影可以用「裁切」修掉',
      '去背後頭髮或手邊緣沒處理乾淨：「去背」分頁按「修飾邊緣（畫筆）」，選「保留」或「擦掉」在預覽上塗，不滿意按「收掉一筆」',
      '只想露出畫面的一塊（圓形、矩形、漸層）：右側「畫面」分頁的「遮罩」，選形狀後，直接拖預覽畫面上的圓點調位置和大小（漸層拖圓點轉方向），或用滑桿調邊緣柔化',
      '遮罩想隨時間移動：勾「讓遮罩移動到另一個位置（動態遮罩）」，設定終點的位置和大小，片段播放時遮罩會平順移過去',
      '光暈、火花、紙張紋理這類素材疊上去想融進畫面：選疊加片段，右側「畫面」分頁的「混合模式」挑「濾色」或「正片疊底」',
      '綠幕、藍幕拍的素材：右側「去背」分頁的「綠幕摳像」勾「去掉背景色」，調「範圍」到背景消失',
      '在右上角切換畫面比例：9:16 直式、16:9 橫式、1:1 方形',
      '新增專案時選「從範本開始」：音樂短片、Podcast 影片、橫式音樂 MV 會先放好背景和音樂波形',
      '拖曳片段調整順序，主軌片段會自動磁吸相接，不留空隙',
      '拖曳主軌片段換順序時，落在這個片段上的字幕、貼紙、疊加會跟著搬；搬錯了按 ⌘/Ctrl+Z 復原',
      '只想看、只想輸出其中一段：播放頭移到開頭按 I（入點）、移到結尾按 O（出點），標出範圍後可以按「循環」反覆看、按「剪掉範圍」刪掉，或匯出時勾「只匯出標出的範圍」',
      '想把幾段綁在一起：選相鄰的主軌片段，右鍵「組成複合片段」（⌘/Ctrl+G），點一下選整組、拖曳整組一起換位置，也能整組變速、套同一個濾鏡；⌘/Ctrl+Shift+G 解散',
      '想做上下、三等分或四宮格畫面：先把素材疊加到播放頭位置，選主軌片段，「畫面」分頁的「分割畫面版型」一鍵排好（三分要疊 2 個、四宮格要疊 3 個）',
      '要在 YouTube 加章節：按 M 加標記，選取標記勾「當作章節」並取名，複製面板裡的章節時間戳貼到說明欄（至少 3 個、每段 10 秒以上）',
    ],
    tool: '素材',
    toolIcon: Film,
    rows: [
      { label: '上傳影片、圖片、音訊' },
      { label: '原創無版權配樂', tag: '50 首' },
      { label: '原創音效', tag: '50 個' },
      { label: '複製貼上、定格、擷取畫面' },
      { label: '翻轉畫面、聲音分離' },
      { label: '裁切、關鍵影格、綠幕摳像' },
      { label: '複製貼上屬性、複合片段、分割畫面' },
      { label: 'AI 人物去背' },
      { label: '曲線變速、倒放' },
      { label: '縮時、自訂速度曲線、替換素材' },
      { label: '圖形、進出場動畫、自訂字型' },
      { label: '畫面特效、變聲、我的模板' },
      { label: '音樂波形、空間混響、動態 GIF' },
      { label: '三向色輪、背景素材、等化器' },
      { label: '自動調色、直方圖、人聲壓縮' },
      { label: '進度條、倒數、人像背景虛化' },
      { label: '畫面比例 9:16／16:9／1:1' },
    ],
  },
  {
    id: 'captions',
    title: '字幕與文字',
    icon: Type,
    intro: 'AI 自動聽寫字幕，省下逐句打字和對時間的功夫；想精修的話，手動調整也很直覺。',
    steps: [
      '點工具列「字幕」，按「AI 自動字幕」讓 AI 聽寫產生繁體中文字幕（辨識在瀏覽器裡執行，影片不會外傳）',
      '選一款字幕樣式範本，或自己調字型、大小、顏色、描邊、底色、陰影',
      '字幕要給別的軟體用：「字幕 → 匯出」除了 SRT、VTT，還能匯出 ASS（保留字型顏色位置，不含動畫）和純文字逐字稿',
      '直接在預覽畫面拖曳字幕位置；選進場動畫，像是卡拉 OK 逐字亮起、打字機效果',
      '想用專業調色檔：「濾鏡」→ 左側「調色預設」匯入 .cube 檔，點一下套用到片段，用滑桿調強度',
      '想精準調明暗和偏色：「濾鏡」→ 左側「曲線」，在亮度、紅、綠、藍曲線上加點拖曳，也有「增加對比」等快速套用',
      '人像想要背景虛化：先到「去背」勾「只留下人」，再拉「背景虛化（人像模式）」',
      '不想自己拉曲線：曲線頁上方的「自動調色」按「自動對比」或「自動色彩」；想讓兩個片段色調一致，選「配合另一個片段的色調」；調色時打開預覽工具列的「分析」看直方圖和波形有沒有過曝、死黑',
      '只想調某一個顏色：「濾鏡」→ 左側「選色」挑紅、綠、藍等色帶，調色相、飽和度、明度，例如讓草地更鮮；畫面偏糊可以到「調整」把「銳化」拉一點',
      '想調電影感的色調：「濾鏡」→ 左側「色輪」，把陰影的點往青色拖、亮部的點往橘色拖，離圓心越遠越明顯，雙擊圓回到中間',
      '想讓濾鏡慢慢變濃：套好濾鏡後，濾鏡強度下方的「強度變化」曲線點空白處加點、拖圓點，例如開頭 0%、結尾 100%',
      '想換掉影片周圍的背景：「濾鏡」面板切到「背景」，挑純色、漸層或圓點（預設是模糊放大），再用「影片大小」縮小影片露出背景',
      '想加標題或結尾呼籲：「字幕」面板切到「圖卡」，點標題橫幅、段落標籤、下方名牌、帳號浮水印或結尾卡，再到右邊屬性面板改成你的文字',
      '選取一句字幕，切到「花字」分頁挑一款現成花字樣式，直接套用到選取的那句字幕',
      '要精修對時：選取字幕，按 [ 把開始設到播放頭，按 ] 設結束',
      '切到「文字剪輯」分頁，在逐字稿上刪掉字或句子，影片就同步剪掉那一段；選好之後可以先按「試聽」聽選取的段落，確認再按「剪掉」，面板頂端會顯示這次剪掉了多少秒',
      '拍攝時有講錯重來：「文字剪輯」上方的「可能要剪的段落」會列出重講和「再一次」這類指導語，逐段按「試聽」，確定要剪再按「選取」和「剪掉」（不會自動剪，也可能有漏掉的）',
      '上方「品質檢查」會自動抓出讀不完、重疊、太短、太長或字級太大放不下的字幕，可以一鍵修正；數字和「最」「超」「限時」等重點字詞也能一鍵自動變色強調',
    ],
    tool: '字幕',
    toolIcon: Type,
    rows: [
      { label: 'AI 自動字幕', pro: true },
      { label: '字幕樣式範本', tag: '9 款' },
      { label: '進場動畫', tag: '5 種' },
      { label: '花字庫' },
      { label: '圖卡範本', tag: '5 種' },
      { label: '畫面背景：純色、漸層、圓點' },
      { label: '雙語字幕', pro: true },
      { label: '字幕品質檢查、關鍵字變色' },
    ],
  },
  {
    id: 'audio',
    title: '聲音與配音',
    icon: AudioLines,
    intro: '配樂、音效、AI 朗讀配音，或是錄一段自己的聲音，都在同一個地方處理。',
    steps: [
      '工具列「音樂」選一首無版權配樂或音效，拖進音訊軌，也可以上傳自己的音樂，長度會自動配合影片',
      '工具列「配音」輸入文字，選台灣腔 AI 人聲或系統語音，產生配音並自動加上對齊的字幕',
      '錄一段約 10 秒的聲音，就能建立自己的 AI 聲音',
      '自己配音：「配音」分頁切到「錄音」，可先貼上提詞稿，按「開始錄音」倒數後畫面跟著播放；看音量表確認有收到聲音，講錯按「重錄」',
      '調整每段音訊的音量；點選片段後，直接拖上緣的圓點做淡入淡出。片段轉場的地方聲音會自動交叉淡化',
      '想讓配樂在某段壓低、之後拉回：選音訊片段或影片的「聲音」分頁，音量曲線上點空白處加點、拖圓點調音量，連點兩下刪除',
      '影片本身帶著背景音樂想拿掉：點選主軌片段，右側「聲音」分頁的「背景音樂」按「去掉背景音樂」，等分離完播放聽聽看，不滿意取消勾選就回到原聲',
      '人聲聽起來雜或忽大忽小：點選那段聲音，右側按「一鍵人聲清理」',
      '想卡點：點選音樂片段勾「節拍標記」，再拖曳裁剪影片，靠近拍點會吸附上去；或按「每一拍切」直接依拍點分割',
      '配樂在有人說話或朗讀時會自動變小聲（「音樂 → 聲音大小」可關閉或調整）；多段配音大小不一致時，按「朗讀音量自動拉齊」一鍵拉到同一個音量',
    ],
    tool: '配音',
    toolIcon: AudioLines,
    rows: [
      { label: '台灣腔 AI 人聲與系統語音', pro: true },
      { label: '錄 10 秒建立專屬 AI 聲音', pro: true },
      { label: '錄音上字幕（提詞機、音量表）', pro: true },
      { label: '音量、淡入淡出、交叉淡化' },
      { label: '音量關鍵影格（配樂壓低再拉回）' },
      { label: '配樂自動閃避、音量自動拉齊' },
      { label: '人聲清理、節拍標記' },
      { label: '去掉背景音樂（AI 分離人聲）' },
    ],
  },
  {
    id: 'visuals',
    title: '畫面效果',
    icon: Palette,
    intro: '濾鏡、美肌、轉場、貼紙和片段動態，讓畫面更有風格、銜接更順。',
    steps: [
      '工具列「濾鏡」選一種套用，拖曳調整強度，或微調亮度、對比、飽和度、色溫、暗角、顆粒',
      '工具列「美肌」套用磨皮、美白、紅潤等預設，也可以個別微調強度',
      '工具列「轉場」在兩個片段交界處選一種轉場效果，像是淡入淡出、滑動、縮放',
      '在右側「動畫」分頁設定片段動態：慢慢放大、縮小、特寫推近、震動',
      '工具列「貼紙特效」把原創手繪貼紙拖到畫面上，設定出場動畫，像是彈出、搖晃、飄浮',
      '裁成「填滿畫面」模式時，在右側「畫面」分頁按「智能取景」會自動分析畫面動態、抓住重點來裁切，不用自己猜位置',
    ],
    tool: '濾鏡',
    toolIcon: Palette,
    rows: [
      { label: '濾鏡，可調強度', tag: '30 種' },
      { label: '調色檔（LUT）、色彩曲線' },
      { label: '選色調整、銳化、強度變化' },
      { label: '轉場效果', tag: '28 種' },
      { label: '原創手繪貼紙', tag: '60 款' },
      { label: '片段動態', tag: '4 種' },
      { label: '智能取景自動抓重點' },
    ],
  },
  {
    id: 'ai',
    title: 'AI 自動處理',
    icon: Sparkles,
    intro: '最花時間的剪空拍、挑片段、上字幕，交給 AI 先做一版，你再微調就好。',
    steps: [
      '最快的做法：工具列「智能剪輯」最上方按「一鍵自動剪輯」，不用選模板，自動剪空拍和幾乎一樣的整句重講、辨識字幕，依內容挑模板，花字、配樂和音效一次配好，不滿意可以一鍵復原',
      '想自己挑風格：在同一個面板選一個模板，一鍵剪掉空拍、上字幕、加花字、配樂和音效',
      '工具列「智能混剪」一次選多支素材，AI 自動幫每支挑一段接起來：有講話的留講話段，沒講話的留動態最多的畫面',
      '工具列「AI 工具」裡的智能口播，一鍵剪掉說話的停頓和「嗯、啊」之類的口誤',
      '剪之前想先確認：「AI 工具 → 口播」按「分析停頓」會列出每一段，取消不想剪的、按「試聽剪後」聽接縫自不自然，再按「剪掉勾選的」',
      '工具列「智能全消」自動偵測畫面上的 Logo、浮水印或燒錄字幕，用模糊或馬賽克處理（請只用在你有權使用的影片）',
      '用照片做短影音：先把照片上傳到素材，到「智能剪輯」→「照片」按「排成照片快閃」，每張照片停一下、慢慢放大、換張閃白，並自動配樂（只用在全部都是照片的專案，不滿意可以復原）',
      '長影片想剪成好幾支短片：「智能剪輯」→「智慧建議」按「找精彩片段」，勾選要的片段，再按「轉成新專案」各自開成獨立專案，或按「匯出成檔案」直接匯出短片',
      '上傳影片時會先跳出「要自動剪輯嗎？」，選「自動剪輯」就先剪空拍、上字幕；選「不用，直接加入」保持原片',
      '剪完後，「智能剪輯」面板會提醒開場畫面太靜、或相鄰片段銜接太像的地方，可以一鍵套用建議或自己調整；「上傳後自動剪輯」也會把幾乎一樣的整句重講只留後面那次，換了說法的請到「文字剪輯」確認',
    ],
    tool: '智能剪輯',
    toolIcon: Sparkles,
    rows: [
      { label: '一鍵自動剪輯', pro: true },
      { label: '智能剪輯模板', tag: `${SMART_TEMPLATES.length} 個`, pro: true },
      { label: '智能混剪', pro: true },
      { label: '智能口播：剪掉停頓', pro: true },
      { label: '停頓逐段勾選、試聽剪後', pro: true },
      { label: '智能全消：去水印、去字幕', pro: true },
      { label: '照片快閃：照片做的短影音' },
      { label: '精彩片段轉新專案／匯出' },
      { label: '開場強度、鏡頭相似度檢查' },
    ],
  },
  {
    id: 'export',
    title: '匯出與帳戶',
    icon: Upload,
    intro: '剪完設定封面、選畫質就能匯出；專案會自動存進帳戶，換裝置也能接著剪。',
    steps: [
      '手持拍的影片很晃：選片段，右側「畫面」分頁的「防手震」選弱、中或強，等分析完成（畫面會放大一點蓋住邊緣）',
      '點右上角「匯出」，確認畫質：免費版 720p（含浮水印）、專業版 1080p 或 4K（無浮水印）；想要更小的檔案可以選 H.265 或 AV1，不確定對方能不能播就用 H.264',
      '匯出做到一半不小心關掉分頁：再開同一個專案的匯出視窗，會出現「接續匯出」，從已完成的位置繼續（專案和設定沒改才能接）',
      '同一支影片要發不同平台：匯出視窗的「同時匯出其他比例」勾 16:9 或 1:1，會依序多匯出，各自下載；字幕位置依比例重排，先切過去看過再匯出',
      '設定影片封面：從時間軸挑一格畫面，或上傳一張圖片，再加上封面標題',
      '口白、配樂、音效疊在一起後整體音量太小聲或太吵時，會跳出提示，可以一鍵調整整體音量',
      '匯出完成後，下載按鈕上方會自動檢查成品：抽幾格畫面跟預覽比對，並檢查聲音有沒有整段靜音或爆音，有問題會提醒你',
      '匯出完成會存進帳戶的「匯出紀錄」，之後可以隨時回來下載',
      '剪輯內容、字幕和設定會自動同步到帳戶；換裝置時重新選回原本的素材檔，就能接著剪（影片本身不會上傳到伺服器）',
      '想備份或換電腦不必重選素材：「我的專案」卡片右下角「⋯」→「匯出專案檔」，到另一台按「匯入專案檔」',
    ],
    tool: '匯出',
    toolIcon: Upload,
    rows: [
      { label: '720p，含浮水印' },
      { label: '1080p／4K，無浮水印', pro: true },
      { label: '只匯出聲音、匯出 GIF' },
      { label: '封面：挑一格畫面或上傳圖片' },
      { label: '整體混音量檢查，一鍵調整' },
      { label: '匯出後自動檢查畫面與聲音' },
      { label: '匯出中斷可接續、章節時間戳' },
      { label: '入點出點範圍匯出、同時匯出多比例' },
      { label: '錄螢幕、拖放素材、素材預覽' },
      { label: '專案自動存檔同步帳戶' },
    ],
  },
];

type Feature = (typeof TUTORIAL.items)[number] & { locationOnly?: boolean };

/** 一個功能的教學：在哪裡、怎麼用、用了之後，配一張位置圖和一段操作影片（scripts/capture-tutorial.mjs 產生） */
function FeatureCard({ item }: { item: Feature }) {
  const image = `${import.meta.env.BASE_URL}tutorial/${item.id}.webp`;
  return (
    <article id={`how-${item.id}`} className="scroll-mt-20 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <h3 className="text-lg font-black">{item.title}</h3>
      <dl className="mt-2 grid gap-1.5 text-sm leading-relaxed">
        {(
          [
            ['在哪裡', item.where],
            ['怎麼用', item.how],
            ['用了之後', item.result],
          ] as const
        ).map(([label, text]) => (
          <div key={label} className="flex gap-2.5">
            <dt className="w-16 shrink-0 font-bold text-brand">{label}</dt>
            <dd className="min-w-0 text-ink-soft">{text}</dd>
          </div>
        ))}
      </dl>
      <div className={`mt-4 grid gap-3 ${item.locationOnly ? '' : 'md:grid-cols-2'}`}>
        <figure className={item.locationOnly ? 'md:max-w-[50%]' : ''}>
          <a href={image} target="_blank" rel="noreferrer" aria-label={`放大看「${item.title}」的工具位置`}>
            <img src={image} alt={`${item.title}的工具位置：${item.where}`} width={1280} height={900} loading="lazy" className="aspect-[64/45] w-full rounded-xl border border-line object-cover" />
          </a>
          <figcaption className="mt-1.5 text-xs text-ink-mute">位置：紅框數字是點按順序（點圖放大）</figcaption>
        </figure>
        {!item.locationOnly && (
          <figure>
            <video
              src={`${import.meta.env.BASE_URL}tutorial/${item.id}.mp4`}
              poster={image}
              width={960}
              height={676}
              controls
              muted
              loop
              playsInline
              preload="none"
              aria-label={`${item.title}的操作影片`}
              className="aspect-[64/45] w-full rounded-xl border border-line bg-ink/5"
            />
            <figcaption className="mt-1.5 text-xs text-ink-mute">操作示範（無聲）：按播放看怎麼點、結果長什麼樣</figcaption>
          </figure>
        )}
      </div>
    </article>
  );
}

export default function Tutorial() {
  const [active, setActive] = useState(GROUPS[0].id);
  return (
    <AppLayout>
      <div className="mb-8">
        <h1 className="text-3xl font-black tracking-tight">使用教學</h1>
        <p className="mt-2 text-ink-soft">每個功能都告訴你工具在哪裡、怎麼按、按了之後會怎樣，附位置圖和操作影片。示範畫面用的是插圖素材。</p>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-2xl bg-sunken p-1.5">
        {GROUPS.map((g) => (
          <a
            key={g.id}
            href={`#${g.id}`}
            onClick={() => setActive(g.id)}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-bold transition ${
              active === g.id ? 'bg-surface text-brand shadow-card' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <g.icon className="size-4" /> {g.title}
          </a>
        ))}
      </div>

      <div className="mt-8 space-y-10">
        {GROUPS.map((g) => {
          const features: Feature[] = TUTORIAL.items.filter((i) => i.group === g.id);
          const steps = (
            <ol className="mt-4 space-y-3">
              {g.steps.map((s, i) => (
                <li key={i} className="flex gap-3 text-sm leading-relaxed">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ink/5 text-xs font-bold text-ink-soft">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          );
          return (
            <section key={g.id} id={g.id} className="scroll-mt-20">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand">
                  <g.icon className="size-5" />
                </span>
                <h2 className="text-xl font-black">{g.title}</h2>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{g.intro}</p>

              {g.tool === 'workspace' ? (
                <div className="mt-4 grid gap-8 rounded-2xl border border-line bg-surface p-5 lg:grid-cols-[1.1fr_1fr]">
                  <div>{steps}</div>
                  <WorkspaceMock />
                </div>
              ) : (
                <>
                  <nav aria-label={`${g.title}的功能`} className="mt-3 flex flex-wrap gap-1.5">
                    {features.map((f) => (
                      <a key={f.id} href={`#how-${f.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-bold text-ink-soft hover:border-brand/40 hover:text-brand">
                        {f.title}
                      </a>
                    ))}
                  </nav>
                  <div className="mt-4 space-y-4">
                    {features.map((f) => (
                      <FeatureCard key={f.id} item={f} />
                    ))}
                  </div>
                  <details className="mt-4 rounded-2xl border border-line bg-surface p-5">
                    <summary className="cursor-pointer text-sm font-bold">更多{g.title}操作說明（文字版）</summary>
                    {steps}
                    <ul className="mt-4 flex flex-wrap gap-2">
                      {g.rows.map((r) => (
                        <li key={r.label} className="flex items-center gap-1.5 rounded-xl bg-sunken px-3 py-1.5 text-xs font-semibold">
                          {r.label}
                          {r.tag && <span className="text-ink-mute">{r.tag}</span>}
                          {r.pro && <ProBadge />}
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              )}
            </section>
          );
        })}
      </div>
    </AppLayout>
  );
}

/** 示範圖：整體版面示意（頂部工具列、預覽畫面、時間軸軌道），對應「編輯器介面」這個單元 */
function WorkspaceMock() {
  const tracks = [
    { label: '字幕', icon: Type },
    { label: '貼紙', icon: Sparkles },
    { label: '疊加', icon: Layers },
    { label: '主軌', icon: Film },
    { label: '音訊', icon: Volume2 },
  ];
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-ink/[0.03]">
      <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <span className="rounded-lg bg-sunken px-2 py-1 text-[11px] font-bold text-ink">未命名專案</span>
        <Undo2 className="size-3.5 text-ink-mute" />
        <Redo2 className="size-3.5 text-ink-mute" />
        <span className="ml-auto flex items-center gap-2 text-ink-mute">
          <Moon className="size-3.5" />
          <Keyboard className="size-3.5" />
          <span className="rounded-lg bg-sunken px-2 py-1 text-[11px] font-bold text-ink">9:16</span>
          <span className="flex items-center gap-1 rounded-lg bg-brand px-2 py-1 text-[11px] font-bold text-white">
            <Download className="size-3" /> 匯出
          </span>
        </span>
      </div>
      <div className="flex flex-col items-center gap-2 border-b border-line bg-surface px-4 py-5">
        <div className="relative flex h-24 w-14 items-center justify-center rounded-lg bg-ink/10">
          <span className="grid size-7 place-items-center rounded-full bg-brand text-white">
            <Play className="size-3" fill="currentColor" />
          </span>
        </div>
        <span className="text-[10px] text-ink-mute">預覽畫面・參考線／縮放</span>
      </div>
      <div className="space-y-1.5 p-3">
        {tracks.map((t) => (
          <div key={t.label} className="flex items-center gap-2 rounded-lg bg-surface px-2 py-1.5 shadow-card">
            <t.icon className="size-3 shrink-0 text-ink-mute" />
            <span className="w-9 shrink-0 text-[10px] font-semibold text-ink-soft">{t.label}</span>
            <span className="h-3.5 flex-1 rounded bg-brand/15" />
            <Lock className="size-3 shrink-0 text-ink-mute" />
            <Volume2 className="size-3 shrink-0 text-ink-mute" />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 border-t border-line px-3 py-2 text-[10px] text-ink-mute">
        <ArrowRightLeft className="size-3" /> 時間軸與軌道示意
      </div>
    </div>
  );
}
