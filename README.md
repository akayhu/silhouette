# 片刻剪趣 — 瀏覽器裡的繁體中文短影音剪輯

打開瀏覽器就能剪短影音：把手機拍的影片拖進來，自動剪掉空拍、上好繁體中文字幕，再依內容加上特寫、轉場和動畫，挑版本、微調後就能匯出 MP4。

- **本機優先**：影片、圖片、音樂只存在使用者電腦的瀏覽器裡，不上傳到伺服器；帳戶只存專案（剪輯內容、字幕、設定）。
- **在瀏覽器裡跑 AI**：語音辨識（Whisper）、翻譯、逐格匯出都在瀏覽器完成。
- **會員與訂閱**：免費版（每月 3 個專案、720p、浮水印）／專業版 NT$399／月（不限專案、1080p、無浮水印、AI 功能）。新會員註冊送 7 天專業版，正式金流用台灣的綠界 ECPay 信用卡定期定額。
- **帳號安全**：註冊要完成 Email 驗證才能登入；也支援 Google 登入、忘記密碼自助重設，管理者可以直接幫使用者重設密碼。

## 快速開始

需要 **Node.js 24** 以上（後端使用內建的 `node:sqlite`，測試使用 Node 的 TypeScript 型別剝除）。建議使用最新版 Chrome 或 Edge。

```bash
npm install
npm run dev
```

打開 http://localhost:5173 。`npm run dev` 會同時啟動前端（Vite，5173）和後端 API（Node，8787），前端的 `/api` 會轉送到後端。

第一次使用請到 `/register` 註冊帳號；本機開發沒設定 `RESEND_API_KEY` 時，驗證信連結會直接印在後端 log，複製貼到瀏覽器就能完成驗證，不需要真的收信。要測試管理後台，見下方「管理後台」建立管理者。

登入後 Header 有「功能介紹」（每個功能是什麼、能幫你做到什麼）和「使用教學」（怎麼操作，含示範圖）兩個頁籤，給還不熟悉介面的使用者看。

## 會員帳戶

| 功能 | 說明 |
|---|---|
| Email 註冊＋信箱驗證 | 註冊後不會馬上登入，要點驗證信裡的連結才開通帳號（含 7 天試用），避免隨便註冊；不管這個 Email 之前有沒有註冊過，回應都一樣（不洩漏帳號是否存在），已有帳號的話改寄信通知本人 |
| Google 登入／註冊 | 標準 OAuth2 授權碼流程，見下方「Google 登入」設定；Google 已驗證的 Email 視為已驗證，直接開通 |
| 忘記密碼 | 寄重設信（1 小時內有效），回應訊息不透漏帳號是否存在；重設後會登出這個帳號其他裝置 |
| 登入裝置 | 帳戶設定可以看到目前有效登入的裝置（瀏覽器、登入時間、IP），能登出不是自己的裝置 |
| 管理者重設密碼 | 管理後台「會員管理」可以直接幫使用者設一組新密碼（不需要使用者自己操作） |
| 優惠碼 | 管理後台「優惠碼」可以產生兩種：免費升級 1～12 個月（不經過金流），或折抵 NT$1～300 的綠界實際扣款金額；同一組碼每人限用一次 |

## 功能

### 剪輯
| 功能 | 說明 |
|---|---|
| 貼紙進階 | `stickerExtra.ts`（疊放順序、拖曳吸附、對齊等距、同樣長度、對齊字幕、貼到臉旁、外觀濾鏡）、`gifFrames.ts`（GIF 逐格，ImageDecoder） |
| 表情貼紙進階 | `stickerFace.ts`（加入前設定轉貼紙欄位、一排表情、用量提醒、批次換款與刪除、預覽寬度，純計算）；`FaceTools.tsx` 設定與清單；`stickers.ts` 新增 8 款表情；`stickerRecommend.ts` 補齊表情關鍵字 |
| 標籤貼紙進階 | `stickerBadge.ts`（自訂文字標籤的 SVG 產生、字寬估算、形狀與配色）；`LabelMaker.tsx` 自訂標籤；`FaceTools.tsx` 設定與清單改成表情與標籤共用（`stickerFace.ts` 加前綴參數）；`stickers.ts` 新增 8 款標籤 |
| 指示貼紙進階 | `stickerPointer.ts`（點畫面指向的箭頭方向選擇，純計算）；`PointerAim.tsx` 點畫面指向；`stickerFace.ts` 清單判斷改成可傳函式；`stickers.ts` 新增 8 款指示；`stickerRecommend.ts` 補齊指示關鍵字 |
| 裝飾貼紙進階 | `stickerScatter.ts`（撒滿畫面：固定種子亂數、範圍、大小角度與依序出現，純計算）；`DecoScatter.tsx` 撒滿畫面；`stickers.ts` 新增 8 款裝飾；`stickerRecommend.ts` 補齊裝飾關鍵字 |
| 圖形進階 | `shapeKit.ts`（加入前設定、配色組合、橫排／直排／環狀排法、我的圖形樣式、清單提醒與批次換形狀換色，純計算）；`ShapeStudio.tsx` 圖形分頁；`shapes.ts` 新增 8 種圖形的畫法 |
| 畫面特效進階 | `fxKit.ts`（加入前設定、特效組合、套用範圍、閃光安全提醒、清單批次修改，純計算）；`FxStudio.tsx` 特效分頁；`screenFx.ts` 新增 8 種特效的畫法 |
| 節拍與波形進階 | `liveKit.ts`（節拍挑選與輪播、波形與進度條加入前設定、清單提醒與批次，純計算）；`LiveStudio.tsx`；`visualizer.ts`／`meter.ts` 新增樣式的畫法 |
| 我的貼紙進階 | `ownKit.ts`（搜尋排序資料夾、上傳處理算法、加入前設定、組合管理、備份打包與匯入、專案用量，純計算）；`MineStudio.tsx`；`stickerLibrary.ts` 的處理、改名、匯出入 |
| 自動貼紙進階 | `autoKit.ts`（關鍵字規則與同義詞、挑選限制、智慧擺放、語氣建議、版面檢查與修正、自動結果管理，純計算）；`AutoStudio.tsx` |
| 多軌時間軸 | 字幕、貼紙、疊加、主軌、音訊五種軌道；拖曳修剪、排序、框選批次編輯、鎖定軌道 |
| 分割與裁剪 | 分割（⌘B）、向左裁剪（Q）、向右裁剪（W）；主軌裁剪會自動補上空隙 |
| 時間軸標記 | 在播放頭加標記（M），不屬於任何軌道；點擊跳轉、滑鼠移上去刪除，剪輯片段會自動吸附到標記 |
| 疊加軌（子母畫面） | 影片或圖片可多層堆疊，可調位置、大小、旋轉、透明度、濾鏡、變速與音量 |
| 防手震 | 估計每格位移、平滑路徑後往回補並放大蓋邊；弱／中／強，單段 5 分鐘內，只修平移；結果存在片段上，匯出一致 |
| 調色檔（LUT） | 匯入 `.cube` 3D LUT，WebGL 查表套用、可調強度；存在這台瀏覽器（IndexedDB `pianke-luts`），專案檔一併打包 |
| 色彩曲線 | 亮度／紅／綠／藍四條單調三次內插曲線，烘成 33³ 3D 查表走同一條 WebGL LUT 管線（可與 .cube 合成一張表）；預覽和匯出一致 |
| 分割畫面版型 | 上下／左右對分、子母畫面、三等分、上大下二、上二下大、左大右二、四宮格；主軌放第一格，疊加依層數放後面的格子，每格帶 clipRegion 裁切 |
| 複合片段 | 相鄰主軌片段以共同 `group` id 綁成一組（資料上不巢狀）：點選選整組、整組拖曳換位、整組變速／套濾鏡／改名、⌘G 組成與 ⌘⇧G 解散；複製會換新的 group id |
| 銳化、選色調整 | 銳化走同一個 WebGL 著色器（四鄰域 unsharp）；選色是 8 個色帶的色相／飽和度／明度，和曲線、.cube 一起烘成一張 33³ 查表 |
| 濾鏡強度關鍵影格、動態遮罩 | 強度乘上以素材秒數記的曲線；遮罩有起點與終點，依片段播放進度平順移動 |
| 濾鏡進階 | `filterExtra.ts`（曝光、亮部／陰影疊進曲線、色調、暗角範圍、顆粒粗細、選擇性貼上、留色、新片段繼承專案預設濾鏡）、`FilterExtras.tsx` |
| 濾鏡輔助 | `lookTools.ts`（分類搜尋、我的濾鏡、白平衡曲線、曝光／偏色判斷、膚色權重、.cube 文字）；滑過試套只換預覽資料不寫入專案；膚色保護把原畫面的膚色區域疊回；濾鏡段落是貼紙軌的 `look` 畫面特效；`lookCube.ts` 讓 33³ 色票走一次調色流程匯出 |
| 濾鏡進階二 | `filterKit.ts`（畫面統計、多點推薦、場景／停頓分段、風格統一差額、過強檢查與安全強度、我的濾鏡改名／覆蓋／資料夾／匯出匯入，純計算）；`filters.ts` 的質感強度與第二層濾鏡；`FilterStudio.tsx` |
| 調整進階 | `adjustKit.ts`（20 條滑桿定義與分組、重設、整體縮放、預設組合與我的預設、自動調整建議、自然飽和度與去霧的逐像素運算、調整歷程，純計算）；`filterExtra.ts` 的黑點／白點／去霧曲線；`colorCurves.ts` 把自然飽和度與去霧烘進調色表；`luts.ts` 的清晰度；`AdjustStudio.tsx` |
| 調整進階二 | `adjustKit.ts` 增加調整關鍵影格（`adjustKf`，隨素材秒數內插、取整數避免調色表每格重烤）、局部調整（`local`，漸層遮罩算法與測試用的 `maskAlpha`）、直方圖黑白點互轉、多點／全片段自動建議、疊加預設、我的調整預設管理、整體縮放連曲線色輪；`engine.ts` 的 `drawLocal`（只畫主軌片段）；`filterEnv.ts` 的 `filterAt` 先套關鍵影格 |
| 曲線進階 | `curveKit.ts`（預設、輸入輸出數值與方向鍵微調、`pullEnd` 頭尾橫拉成黑白點、複製與翻轉、吸色位置、我的曲線、直方圖壓縮）；`ClipFilter.curveScale` 由 `adjustKit.scaleAdjust` 在渲染前縮放曲線；`ColorCurvesSection.tsx` 背景直方圖用 `sampleHistogram` 取原始畫面 |
| 選色進階 | `colorBands.ts` 增加每色帶影響範圍（`range`）、自訂色帶（`custom`）、低飽和敏感度（`sens`），都放在 `hsl` 裡跟著烘進調色表；`bandKit.ts`（自訂色帶增刪、畫面色彩分布 `bandStats`、建議、預設、我的選色、只看單一色帶 `isolateBand`、色相預覽條）；`ClipFilter.hslScale` 由 `adjustKit.scaleAdjust` 縮放 |
| 美肌 | `beauty.ts` 的 WebGL 著色器（保邊磨皮、膚質回加、補光、去油光、膚色、痘痘用圓外一圈補色）；「只修人像」沿用人物分割遮罩；`beautyTools.ts` 取膚色色度、痘痘位置內插、我的美肌；`spotTrack.ts` 以樣板比對讓痘痘位置跟著臉走 |
| 降噪 | `denoise.ts` 的 Web Audio 鏈（高通、哼聲陷波、`spectralWorklet.ts` 頻譜扣除、雜訊閘、嘶聲與齒音），預覽和匯出同一條；`noiseTools.ts` 做哼聲偵測、雜音取樣、健檢與前後比較 |
| 轉場 | `transitionTools.ts`：改轉場時依重疊中點把字幕、貼紙、疊加、音訊跟著主軌平移；速度曲線與片頭片尾淡化在預覽和匯出共用 |
| 轉場進階 | `transitionExtra.ts`：總覽與警告、套用前的衝突數、換場景靈敏度、全部對拍、批次接點音效、「我的轉場」（`localStorage`） |
| 字幕配音 | `dubbing.ts`：每段配音記住對應的字幕與念法，重按只重念改過的；生成工作在元件外（`voiceJob.ts`），可取消 |
| AI 降噪 | RNNoise（`@shiguredo/rnnoise-wasm`，Apache-2.0；模型 RNNoise 為 BSD-3-Clause）在 Web Worker 裡執行，產生新的聲音檔取代原聲，原檔不動 |
| 換順序連動 | 主軌重排時，開始時間落在片段範圍內的字幕、貼紙、疊加跟著平移（`relinkAfterReorder`） |
| 空間混響 | 變聲 worklet 加兩種 Freeverb 簡化版（小房間、大廳），預覽與匯出共用 |
| 音樂波形 | 貼紙軌的 `viz` 項目：取當下約 0.02 秒的聲音做 FFT 分頻帶，無跨格平滑，逐格匯出一致 |
| 版本歷史 | IndexedDB `pianke-history`，每專案最多 20 份，匯出前／AI 剪輯前／每 10 分鐘自動存 |
| 專案範本、動態 GIF | 新增專案可選範本（背景＋音樂波形）；GIF 用 ImageDecoder 解格後以 mediabunny 轉 MP4（無透明度） |
| 入點／出點範圍 | 範圍只存編輯狀態；循環播放、`removeRange` 剪掉、匯出前用 `trimToRange` 產生一份只含範圍的專案資料（音訊與疊加依範圍裁切） |
| 圖片／影片背景 | `Backdrop` 加 `image`／`video`；影片背景是一個無聲、循環的播放器，逐格匯出時當作 `b:bg` 目標解碼 |
| 同時匯出多比例 | 主要這支完成後，依序用其他比例匯出（不記續傳進度） |
| 素材庫搜尋與標籤 | `MediaItem.tags`（最多 8 個）；名稱／標籤搜尋、類型與「沒用到的」篩選 |
| 素材整理 | `MediaItem.fav／folder／added`；`mediaOrganize.ts` 純函數：排序（收藏固定最前）、資料夾分組、改名、用量與「用在哪裡」、重複偵測（同大小的檔案取樣比內容，`mediaImport.ts`）、沒用到素材清理（參照含主軌／疊加／音訊／背景／封面／分離人聲／倒放備份） |
| 內建背景與特效素材 | `builtinMedia.ts` 以 Canvas 畫成 PNG 存成本機素材（固定種子，每次一樣）；特效類疊加時自動蓋滿並套混合模式 |
| 長影片自動分段 | `sceneDetect.ts`＋`mediaProbe.ts`：取樣縮小灰階畫面算差異，用中位數＋MAD 找切點；結果存在 `ProjectData.scenes`，原檔不動 |
| 縮圖大小與滑過預覽 | 列表／大縮圖切換（記在 localStorage）；影片縮圖依滑鼠位置 seek 預覽 |
| 資料夾匯入、智慧分組、篩選 | `dropFiles.ts`（`webkitGetAsEntry` 遞迴讀拖入的資料夾）、`<input webkitdirectory>`；`mediaTools.groupMedia` 依資料夾／類型／方向／日期／來源分組；`mediaFilter` 加方向、解析度（看短邊）、顏色篩選 |
| 批次改名、顏色標籤與備註 | `mediaTools.batchRename`（取代→前後綴→流水號）；`MediaItem.color／note`（沿用標記點顏色與 `cleanMarkerExtras` 清理） |
| 全部替換素材 | `mediaTools.replaceEverywhere`：逐段呼叫 `replaceClipMedia`，音訊另算長度；種類不同不替換 |
| 擷取畫面、更換縮圖、下載原檔 | `frameCapture.ts`（編輯器登記預覽 canvas 截圖）；預覽視窗把暫停那一格畫成縮圖；下載用 `fetch(blobUrl)` |
| 我的常用素材 | `commonMedia.ts`：清單存 localStorage（只記中繼資料，檔案本來就在 IndexedDB）；刪除專案時 `Dashboard` 會保留清單內的檔案 |
| 預覽畫質 | 預覽畫布短邊 540／360／270，記在 `localStorage`，不影響匯出 |
| 三向色輪 | 陰影／中間調／亮部三個區域權重（三角形），推色與明暗，和曲線、選色、.cube 同烘一張 33³ 查表 |
| 等化器 | 低架 200Hz／中頻 1kHz／高架 3.5kHz 三個 BiquadFilter，影片原聲與音訊片段；預覽與離線匯出共用 `createEqChain` |
| 自訂快捷鍵 | `src/lib/shortcuts.ts`：用實體按鍵（`e.code`）比對，固定按鍵與衝突偵測，設定存 `localStorage` |
| 物體追蹤 | 取貼紙蓋住的那塊畫面當樣板，用灰階 SAD 在下一格附近找最像的位置（樣板慢慢更新）；從播放頭往前往後各一次，結果換算成畫布位置存在貼紙的 `track`，引擎用它加上使用者的偏移；只追蹤單一主軌片段 |
| 變調與聲像 | `tone.ts`：AudioWorklet 兩個讀取點交叉淡化做變調（不改速度）＋ StereoPannerNode；聲像滑動在預覽用進度算、匯出用 `linearRampToValueAtTime`；鏈在壓縮器之後、音量之前 |
| 音訊倒放與循環 | `AudioTools.tsx`：解碼後前後顛倒存成 WAV 素材（`reverseOf`、`cat` 沿用歸類），範圍以 `reverseWindow` 換算；`audioTools.ts` `loopFill` 依 BPM 取整數拍為一圈、相鄰重疊交叉淡化 |
| 收藏與自動音效 | `soundPrefs.ts`（`localStorage`）；`autoSfx.ts` 轉場種類→音效對照、`role: 'auto'` 重按先清掉 |
| 響度與剪接點淡化 | `lufs.ts`：BS.1770 K 加權＋400ms 區塊＋雙重閘門；`seam.ts` 專案層級 `seam` 秒數，預覽與匯出共用 `seamGain` |
| 波形放大與混音場景 | `waveSlice.ts` 取樣切段與視窗換算；`mixPresets.ts` 三種混音預設 |
| 時間碼與標記 | `format.ts` 的全域時間顯示模式（秒／時:分:秒:格，30 格）；標記的顏色限定 `MARKER_COLORS`、備註上限 80 字（`chapters.ts` `cleanMarkerExtras`，讀檔時整理） |
| 微調、對齊與吸附 | `nudge.ts`（Alt＋方向鍵移動字幕／貼紙／疊加）、`align.ts`（對齊開頭／結尾、等距，不改長度）、`snapPref.ts`（吸附開關，存 `localStorage`） |
| 色塊與黑場 | `colorBlock.ts` 規格、`ColorBlockDialog.tsx` 用 canvas 畫成 PNG 當一般圖片素材存進本機素材庫 |
| 疊加外框 | `overlayFrame.ts`：圓角、邊框、陰影；`engine.ts` `drawOverlay` 先畫陰影實心塊、再剪成圓角畫內容、最後描內側邊框 |
| 背景樣式 | `backdrop.ts` 新增斜條紋、方格、星空（固定種子、隨時間閃爍）、流動漸層（隨時間轉向）；`drawBackdrop` 多一個 `time` 參數，預覽與匯出共用 |
| 音訊淡變曲線 | `fade.ts` 的 `fadeGain` 預覽與逐格匯出共用；非直線時匯出改用密集取樣 |
| 字幕部分文字樣式 | `captionSpans.ts`：用「每字一個樣式」處理套用／合併／改文字後重新對齊；引擎只在那幾個字的寬度上蓋色或描粗，不改字寬所以換行不變（不做單字放大） |
| 跨專案複製貼上 | `crossClip.ts`：複製時把項目與用到的素材資料暫存 `localStorage`，貼上時補進缺的素材並用 `hydrateLocalMedia` 接回本機檔案（僅限同一台電腦） |
| ASS 與逐字稿匯出 | `serializeAss`（樣式、位置、雙語第二行縮小，不含動畫）與 `serializeTranscript` |
| 隱藏軌道、縮放到全部 | `ProjectData.hidden`（字幕／貼紙／疊加）引擎跳過繪製，預覽與匯出一致；`Shift+Z` 由時間軸量寬度計算 zoom |
| 拖放與貼上素材 | 素材卡片 `draggable`，時間軸 `onDrop` 依落點算主軌插入位置；`paste` 事件與桌面檔案拖放走 `importAndPlace`；多選拖放與「插在播放頭」用 `mediaPlace.placeMain` |
| 配樂放置 | `musicPlace.ts`：放置範圍、重複鋪滿、重疊取代、換一首整組替換、依響度設音量、BPM 篩選與排序；上傳時偵測 BPM 與響度（存在素材上） |
| 智能混剪工作 | `mixJob.ts` 在元件外保存選取、設定、分析結果與計畫（切分頁不中斷、可取消）；`mixPlan.ts` 手動段落、照片固定長度、`musicSegments` 配樂循環；`placeMixPlan` 接在最後／插在播放頭／取代 |
| 智能剪輯工作 | `smartJob.ts` 在元件外跑（切分頁不中斷、可取消）；`smartParts.ts`：套用項目、沿用自動剪輯偏好、`applyOnto` 只忽略背景欄位變動，使用者改過就不套用；`runSmartEdit` 比較多個模板共用一份辨識快取 |
| 素材檔案管理 | `mediaFiles.ts`：讀不了的格式說明、重新提供的配對（不完全符合要確認）；`freeSpace.ts` 比對所有專案、草稿、常用、版本紀錄後列出可刪的本機檔案 |
| 進度條與倒數計時 | 貼紙軌 `meter` 項目，依貼紙長度畫出，預覽與逐格匯出一致 |
| 人聲壓縮器 | `DynamicsCompressorNode` 加補償增益，單一 0～100 強度；接在降噪→變聲→等化器之後 |
| 直方圖與亮度波形 | 每 0.25 秒取預覽畫面縮圖算 RGB／亮度直方圖與波形，只讀不影響匯出 |
| 自動調色與色彩匹配 | 由直方圖算出色彩曲線（百分位拉開、中位數 gamma；匹配用 CDF 對應），結果可在曲線頁微調 |
| 人像背景虛化 | 去背片段另算一份調色後的原始畫面，模糊後墊在前景後面（同位置）；只有主軌片段 |
| 素材預覽、錄螢幕與鏡頭 | 預覽可設入點出點再插入；`MediaRecorder` 錄 MP4（沒有則 WebM），錄完走一般匯入流程 |
| 圖形樣式 | 箭頭、圓圈、方框、色塊、底線、星形、愛心、三角形；填滿／外框、漸層、陰影 |
| 關鍵影格緩動 | 每個關鍵影格選平順、等速、先慢後快、先快後慢、彈性、瞬間切換 |
| 片段遮罩 | 圓形、矩形、漸層遮罩，可調位置、大小、角度、羽化、圓角、反向；可在預覽畫面上直接拖曳調整；主軌與疊加片段都能用 |
| 混合模式 | 疊加片段可選濾色、加亮、正片疊底、覆蓋、柔光、變亮、變暗、差異；用畫布合成，預覽與匯出一致 |
| 變速、比例 | 0.5～3 倍；9:16、16:9、1:1 |
| 預覽參考線 | 短影音安全框、垂直與水平中線 |
| 版面 | 工具區、預覽、時間軸可拖曳調整大小；預覽可放右側或上方（時間軸延伸到右邊） |
| 首次使用引導 | 「加入影片 → 選風格 → 確認剪輯 → 匯出」四步，預設關閉，從上方「引導」打開 |
| 智能剪輯進階 | `autoScore.ts`（聲音／語速／強調詞／笑聲打分）、`autoPlan.ts`（強度、風格、目標長度、三方案、前後對照、預告片段）、`platforms.ts`（平台預設）、`chapterDetect.ts`（自動章節）、`boring.ts`（畫面太平偵測）、`aspectConvert.ts`（橫直轉換）、`hookPrepend.ts`（預告開頭）；介面在 `AutoEditTuner.tsx` 與 `EditAssist.tsx` |
| 剪輯輔助進階 | `sensitive.ts`（敏感詞）、`copywrite.ts`（文案）、`pace.ts`（節奏）、`speakerTurns.ts`（音高分說話者）、`colorUnify.ts`（色彩統一）、`faceReframe.ts`（瀏覽器支援時用臉部取景）、`autoPrefs.ts`（記住偏好）；介面在 `AssistMore.tsx` |
| 照片快閃進階 | `photoTools.ts`（運鏡與轉場風格、對拍點停留、混合專案、張數提醒，純計算）；`photoFlash.ts` 的 `planPhotoFlash` 加風格、對拍、逐張調整，新增 `planMixedPhotos`；`PhotoPanel.tsx` 照片面板 |
| 我的模板進階 | `templateLibrary.ts`（命名、改名、更新、複製、排序搜尋、釘選、匯出入驗證與合併、位置提醒，純計算）；`userTemplates.ts` 加上分項存／套用與 `templateImpact`；`MyTemplates.tsx` 面板 |
| 智能混剪進階 | `mixPlan.ts` 加每支轉場／速度／聲音（`setTune`）、挑段原因、計畫總覽 `planSummary`；`mixStyles.ts`（存風格、設定驗證，純計算）；`mixEdit.ts` 套用時吃每支設定；`mixJob.ts` 記住上次設定；`MixPanel.tsx` 面板與復原 |
| 配樂挑選進階 | `musicPicks.ts`（長度判斷、副歌位置、加入選項與音量，純計算）；`musicRecommend.ts` 推薦帶關鍵字與換一批；`MusicPanel.tsx` 試聽音量、跳副歌、A/B、加入設定 |
| 音效進階 | `autoSfx.ts` 加字幕／重點特寫音效、講話自動小聲、每種轉場指定音效、手動調過保留（`isTuned`）、自動音效清單、用量提醒、單個加入音量與提前量（純計算）；`MusicPanel.tsx` 音效分頁 |
| 我的音樂進階 | `myMusic.ts`（搜尋排序、改名備註、只用一段、響度標示、使用處數、統一音量，純計算）；`musicPlace.ts` `loopFrom`；`MusicPanel.tsx` 我的音樂分頁 |
| 聲音大小進階 | `soundLevels.ts`（各組音量、場景預覽、存場景、獨奏、靜音總覽、人聲與配樂差距建議、整體響度對目標，純計算）；`mixPresets.ts` 支援朗讀音量與「不動」；`SoundMixer.tsx` 面板 |
| 音訊工具進階 | `audioToolsPlus.ts`（結構編輯與保留段落、段落標記、串接順序與總長、環境音範圍鋪設、音訊量測與健康檢查，純計算）；`AudioProTools.tsx` 音訊工具分頁 |
| 字幕清單進階 | `captionList.ts`（篩選與排序、校對進度、單句刪除／複製／挪動、播放頭所在句，純計算）；`TextPanel.tsx`、`CaptionRow.tsx` 字幕清單 |
| 字幕工具進階 | `captionToolsPlus.ts`（工具作用範圍、改前改後比對與逐項套用、贅字清理、自動換行、範本匯出入，純計算）；`CaptionTools.tsx` 字幕工具分頁 |
| 校正字典進階 | `captionDict.ts`（逐行容錯解析、整詞／大小寫／句首句尾比對、命中統計與預覽、全域＋專案合併、CSV 匯出入、從修改學習，純計算）；`CaptionDict.tsx` 校正字典分頁 |
| 套用樣式進階 | `captionStyleKit.ts`（只套部分屬性、套到現有字幕、樣式分組統計、新增字幕避開已有字幕，純計算）；`CaptionStyles.tsx` 套用樣式分頁 |
| 花字進階 | `flowerKit.ts`（分類標籤與搜尋收藏、依字數縮字、轉成／轉回花字、新增避開已有花字、批次換樣式與刪除，純計算）；`CaptionFlowers.tsx` 花字分頁、`StyleFrame.tsx` 共用預覽 |
| 圖卡進階 | `cardKit.ts`（每款欄位與文字組合、配色、放置與避開同款、步驟一排、單張就地更新、清單管理、我的圖卡，純計算）；`CaptionCards.tsx` 圖卡分頁；`cards.ts` 新增金句／步驟／價格三款 |
| 音訊工具 | `musicStructure.ts`（結構分段、小節縮短）、`beatTune.ts`（節拍校正、剪接點對拍）、`audioPro.ts`（環境音合成、底噪、爆音與風聲修復、錄音對時、前奏尾奏起伏、多首串接）、`visualRecommend.ts`（依畫面推薦）；介面在 `AudioProTools.tsx`、`VisualRecommend.tsx` |
| 影片封面 | 仿剪映：從影片挑畫面或用圖片、加上可拖曳的封面標題；當作專案縮圖、下載 PNG，或匯出時放在影片開頭 0.1 秒 |
| 復原／重做、快捷鍵 | 按 `?` 看全部快捷鍵（播放 J／K／L、字幕對時 `[` `]` 等） |

### 字幕與文字
| 功能 | 說明 |
|---|---|
| 字幕樣式 | 9 款範本、字型／大小／顏色／描邊／底色／陰影、色碼選色器、在預覽上拖曳位置 |
| 進場動畫 | 淡入、彈出、上滑、打字機、卡拉 OK 逐字亮起 |
| AI 自動字幕 | 瀏覽器內的 Whisper，記錄每個字的時間，自動轉繁體中文；可只重新辨識選取的片段或時間範圍 |
| 文字剪輯 | 在逐字稿上刪掉字或句子，影片同步剪掉那一段；一鍵選取語助詞、口頭禪與結巴重複；選取或縮短長停頓、逐字稿搜尋並全選、只留選取的、預覽剪完結果、剪接點聲音淡化、語速標示與統計、方向鍵／空白鍵／⌘A／⌘C 操作 |
| 逐字稿改稿 | 直接改錯字（保留逐字時間）、分段落顯示、播放時自動跟隨、拖曳整句或整段調整順序、剪掉紀錄可單段救回、跳接遮掩；選字後可消音、嗶聲、特寫推近加音效、另存短片、加章節 |
| 貼上講稿自動對時 | 字幕文字照講稿，時間對準實際說話 |
| 文字剪輯補強 | 英文搜尋不分大小寫、英文口頭禪整詞比對、重複整句偵測、剪完字幕預覽、剪掉清單、選取段落變速、全部救回（`transcriptTools.ts`） |
| 文字剪輯再進階 | `transcriptPlus.ts`（建議停頓門檻與停頓清單、估算逐字時間、反選與範圍選取、剪接點試聽範圍、多關鍵字搜尋、說話者、匯出逐字稿、前後跳轉，純計算）；`TranscriptPanel.tsx` 面板整合；`Caption.speaker` |
| 雙語字幕 | 一鍵翻成英文，顯示在原文下方，可逐句修改，匯出 SRT／VTT 一併帶上；外語字幕可翻成繁體中文，匯出可選原文／翻譯／雙語 |
| AI 工具進階 | `aiExtra.ts`：辨識時間預估、翻譯短句併入與長度檢查、多語言翻譯暫存與切換、可疑字幕標記；辨識片段快取（中斷後續跑）、AI 工作紀錄與還原 |
| 多語辨識與預覽 | 自動字幕可選中英日韓或自動偵測、辨識前降噪、字典近似字校正，先預覽逐句勾選再套用（`captionExtra.ts`） |
| ASS／LRC 匯入 | `parseAss`、`parseLrc`，連同 SRT／VTT 一起匯入 |
| 出場動畫、避開人臉、校對模式 | `animOut`、`moveAwayFromFaces`（需瀏覽器 FaceDetector）、`CaptionReview` 逐句循環校對 |
| 字幕校對 | 搜尋取代、批次樣式與時間平移、拆句合併、校正字典、SRT／VTT 匯入匯出 |
| 字幕工具 | 簡繁轉換（離線字詞表，含兩岸用語）、各平台安全區檢查與一鍵移位、說話者配色與 A：B：前綴、智慧斷句與短句合併、逐字時間微調、中文數字／標點／中英間距統一、樣式範本、疑點檢查（重複句、疊字、常見同音錯字；沒有語音辨識信心分數，是規則猜測） |
| 字幕品質檢查 | 標出空白、重疊、太短、每秒字數過多、一行太長，可逐句或一鍵修正；匯出前提示 |

### AI 與自動化（專業版）
| 功能 | 說明 |
|---|---|
| 智能混剪 | `mixPlan.ts`（排序、目標長度分配、多段挑法、開場收尾、品質與相似過濾、日期卡、對拍，純計算）、`mixEdit.ts`（逐支分析：語音、畫面動態、亮度清晰度晃動、縮圖簽名；套用到主軌）；介面 `MixPanel.tsx`：先分析再規劃，可預覽、拖曳排序、換一段、排除、比較三組挑法 |
| 上傳後自動剪輯 | 上傳影片時先詢問；剪掉空拍與「嗯、啊」、自動上字幕，提供剪輯前／剪輯後兩個版本選擇 |
| AI 自動剪輯 | 依聲音起伏和字幕內容加上特寫、運鏡、轉場、字幕動畫和貼紙 |
| 智能剪輯模板 | 20 個模板，一鍵完成剪輯、字幕樣式、花字、配樂、音效與濾鏡 |
| 智能口播 | 剪掉停頓與口誤 |
| 智能口播清單 | 分析後列出每一段停頓／口誤，可逐段勾選、跳到該處、試聽剪掉後的接縫，只剪勾選的 |
| 智能口播設定 | 記住上次設定、只勾停頓／口誤、依底噪建議靜音判定 |
| AI 工作管理 | 切分頁不中斷、可取消；分析後改過主軌就不套用舊時間；蓋掉字幕前確認並存版本；自動套用專案字典 |
| 自動剪輯預覽 | 套用前列出要剪的空拍，可逐段取消與試聽 |
| 講稿與翻譯檢查 | 講稿匯入 .txt／.srt／.vtt、列出對得不好的句子；原文改過的翻譯標示過期 |
| 自動 B-roll 選項 | 疏密、每段秒數、清單與單段移除；字幕提到素材檔名時優先放該素材 |
| 文字朗讀 | 台灣腔 AI 人聲（BreezyVoice，可錄音建立自己的聲音）與 macOS 系統語音，自動對齊字幕；稿子可用【男】【女】換聲音、[停0.5]、[速1.2]，數字自動念成中文，讀音字典處理多音字 |
| 配音進階 | `voiceExtra.ts`：每句響度統一（RMS）與頭尾淡化、放置位置（避開人聲）、讀音字典檢查與常用讀音；稿子 `[量]` 標記；逐句換聲音 |
| 配音工作流程 | 逐句試聽／重念、配音快取、長度與等待時間預估、稿子草稿與版本、常用聲音、旁白時壓低影片原聲、單獨匯出人聲 WAV；字幕配音只念改過的句子、分角色、重疊檢查、可取消與背景生成、聲音比較、匯入 .txt／.srt |
| 錄音檢查 | 錄音前與建立 AI 聲音時檢查噪音、音量、破音、長度；分句重錄保留多次版本 |
| 口白工具 | 一鍵美化（修剪空白、高通、壓縮、標準化）、換氣與爆音偵測（規則判斷）、分句重錄、配音依字幕時間微調速度、速度音調淡入淡出 |
| 智能全消 | 偵測 Logo／浮水印與燒錄字幕帶（先勾選再套用、可取消），模糊、馬賽克、色塊，可調強度與柔化，主軌與疊加軌 |
| 智能全消進階 | 橢圓框、漸變、框命名與暫時關閉、方向鍵微調；追蹤接力（`relayTrack`）與跟丟標記；偵測靈敏度／範圍；匯出前檢查（`checkErase`） |
| 編輯器進階 | ⌘K 命令面板（`commands.ts`：功能搜尋與專案內搜尋）、預覽播放速度（`engine.setPreviewRate`）、軌道獨奏（`engine.setSolo`，預覽專用）、音訊軌收合、靜音記憶（`muteMemory`，存在專案裡）、工具分頁與捲動記憶、窄視窗屬性抽屜 |
| 時間軸進階 | 縮圖導覽列（`Minimap`）、游標為中心的滾輪縮放與 10 秒／1 分鐘一鍵縮放、上一個／下一個標記（`,` `.`）與標記清單、音訊軌高度小中大、縮放與軌高與收合記住（`timelineView.ts`，localStorage） |
| 預覽進階 | 進度條、逐格（`stepFrame`）、全螢幕含控制列、平台安全區（`zoneRects`）、預覽背景色、雙聲道音量表（`engine.getLevels`，接在預覽喇叭上）、暫時隱藏字幕（`setHideCaptions`）、按住看原始畫面、截圖存圖／複製（`previewView.ts`） |
| 素材上傳進階 | 一批檔案：加入前確認清單（`ImportReview`，標出已在素材庫的）、事前空間檢查、並行處理（`runPool`，依檔案大小決定同時幾個）、進度與取消剩下的、結果彙總與失敗分組重試、離開頁面前提醒（`importPlan.ts`）；素材體檢（`mediaHealth.ts` 判斷、`healthProbe.ts` 用 mediabunny 讀音軌與幀率）；自動依日期或類型分資料夾；只錄聲音 |
| 常用圖片進階 | 搜尋、分組（Logo／浮水印／圖卡／背景圖）、收藏／最新／最常用排序、時間軸用過與否篩選（`src/lib/picPresets.ts`）；每張圖可存疊加預設（位置、大小、透明度、整支影片或固定秒數，`placeImage` 算位置、外框離邊 4%），沒設定時依分組慣例；縮圖可拖到時間軸、滑過看大圖與資訊、右鍵疊加／當背景／設封面／重新命名／移除（`removeMedia` 連同背景與封面一併清掉）、面板內加入與貼上剪貼簿圖片 |
| 素材庫進階 | 卡片右鍵選單（`ContextMenu`）、鍵盤（方向鍵／Shift／Enter／Delete／Ctrl+A）、`content-visibility` 延遲繪製與縮圖延遲載入；重複偵測與合併（`findDuplicateGroups`／`mergeDuplicates`，引用改接到留下的那份）；快速集合（最近加入、常用、收藏、缺檔）；`defaultRange` 預設入出點（預覽「記住這段」，所有插入路徑都套用）；兩個素材並排同步比較（`CompareDialog`，勝者加星、另一個標「備用」）；CSV 清單匯出（BOM、跳脫、防公式注入）；缺檔提示與一鍵重新提供；移除後的提示附「復原」，移除也一併清掉背景與封面的引用（`removeMedia`）。程式在 `src/lib/libraryTools.ts` |
| 我的常用進階 | 類型分頁與搜尋（名稱、別名、備註、原檔名）、釘選與前後排序（只在同一組內換）、別名與備註（不改原素材）、免放進專案的預覽、同一檔案（原檔名＋大小＋長度）只算一筆並更新資料、滿 60 個告知擠掉誰（釘選保護）、缺檔偵測（對照 IndexedDB）與一鍵清掉、清單匯出匯入（JSON，逐筆檢查，不含檔案本身）。程式在 `src/lib/commonMedia.ts` |
| 套用模板進階 | 模板搜尋、8 個分類、收藏與最近用過（localStorage）；`tuneTemplate` 套用強度（輕／標準／重改 intensity、花字上限、貼紙、花字與貼紙音效）與花字數、配樂音量、換配樂＋試聽 8 秒；用專案字幕預覽字幕與花字（`makeFlowers` 從套用流程抽出共用）；比較候選顯示實際樣式；`applyTemplateToClips` 只對選取片段的時間範圍換字幕樣式、花字、濾鏡（不剪、不辨識、不動音訊）。程式在 `src/lib/templateTools.ts`、`src/lib/smartEdit.ts` |
| 智慧建議進階 | `suggestions.ts`（字幕太長／太快、空檔、配樂音量與結尾、直式過長、敏感度三段、排序、忽略清單，純計算）；`hookCheck.ts`、`shotSimilarity.ts` 吃敏感度門檻並回傳判斷依據；`SuggestionList.tsx` 清單、一鍵處理（可復原）、忽略、分析中提示 |
| 剪輯輔助進階 | `assistTools.ts`（備案章節與章節編輯、預告候選、口頭禪偵測、縮到指定長度、處理紀錄，純計算）；`EditAssist.tsx` 章節清單、預告三選一、取消分析、平台一鍵縮短與換比例、移除口頭禪、做過什麼 |
| 全消進階 | 限定出現時間、跟著物體移動、放大裁掉邊緣的框、套到其他素材、常用位置 |
| 降噪 | 影片與人聲降噪：停頓壓低雜訊、取樣扣掉固定雜音、消哼聲與嘶聲、全部片段健檢、我的降噪、AI 降噪 |
| 降噪進階 | 強度曲線（處理後與原聲漸變）、分段掃描、去回音、低頻切除、整段分小段健檢、嘶聲推薦、「我的雜音」樣本庫 |
| 美肌 | 磨皮、美白、紅潤，4 種預設 |
| 美肌進階 | 臉部範圍（瀏覽器臉部偵測）、自動找痘痘、勻膚色、強度曲線、選擇性貼上、磨皮過頭提醒 |

### 聲音與素材
| 功能 | 說明 |
|---|---|
| 音樂庫 | 50 首原創配樂（含 Vlog 風格）＋50 個音效，可試聽、篩選；也能加入自己的音樂 |
| 聲音大小 | 音樂工具上方可整組調整影片原聲、背景音樂、音效、朗讀配音（0～200%、一鍵靜音），也能逐條調整 |
| 貼紙、濾鏡、轉場 | 60 款原創貼紙（6 種動畫）、40 種濾鏡（可調強度與細項）、28 種轉場（分類收藏、批次混搭、節拍長度、速度曲線、接點音效、片頭片尾淡化，字幕和音訊跟著移動） |
| 貼紙與特效工具 | 上傳自己的貼紙（只存本機）、搜尋／收藏／最近使用、出場音效、我的組合；特效滑過預覽、淡入淡出、聚光燈與局部放大、跟著節拍加特效；說到關鍵字時貼上、遮擋檢查 |

### 匯出
| 功能 | 說明 |
|---|---|
| 逐格離線匯出 | WebCodecs 一格一格算圖並編碼成 MP4，不掉格、可切到背景分頁，通常比影片本身快 |
| 自動降級 | 硬體編碼失敗改用軟體編碼、AAC 失敗改用 Opus；都不行才改用即時錄製 |
| 更多編修 | 縮時 4／8／16 倍、音量關鍵影格、複製貼上屬性、章節時間戳、自訂速度曲線（拖曳 8 點）、依節拍一鍵分割、替換素材、素材庫多選、去背邊緣畫筆、寬高分開拉伸的關鍵影格、匯出中斷可續傳、錯誤提示不自動消失 |
| 匯出選項 | 720p／1080p／4K、畫質（高畫質／標準／省空間）、每秒 24／30／60 格、檔案大小上限；影片格式可選 H.264（預設）、H.265、AV1（瀏覽器能編才出現，編不出或播不了自動改回 H.264） |
| 進度 | 步驟、第幾格／總格數、每秒格數與剩餘時間 |
| 匯出成品 | 自動保留在這台裝置，可「存到帳戶」（每個專案保留最近 3 支，單檔上限 2 GB） |

## 本機優先：素材存放方式

- 使用者加入的影片、圖片、音樂存在瀏覽器的 IndexedDB（資料庫名稱 `pianke-media`），並向瀏覽器申請持久儲存。
- 專案存到帳戶時，素材網址記成 `local:素材 id`，另外記下檔名、大小與類型；打開專案時再換回這台裝置上的檔案。
- **換裝置或清除瀏覽器資料後，需要重新提供素材**：素材庫會顯示「這台裝置找不到 N 個素材」，選回原本的檔案就會依檔名和大小自動配對。也可以在「我的專案」匯出 `.pianke` 專案檔（含素材與用到的自訂字型），到另一台裝置匯入。
- 伺服器不接收素材上傳。改版前上傳到伺服器的舊素材，素材庫會提供「移到這台裝置」；專案存檔時，伺服器會刪掉專案資料夾裡不再使用的檔案（保留 10 分鐘內新產生的）。
- 文字朗讀在伺服器產生，前端拿到後存到本機。
- 素材面板會顯示這台裝置已使用的空間；刪除專案時一併清除本機檔案。
- **預覽代理檔**：長邊超過 1920 像素、10 分鐘以內的影片，在背景用 WebCodecs 轉成約 720p 的小檔（每秒一個關鍵格，存在同一個資料庫，名稱 `proxy:素材 id`），編輯器預覽改播它，跳轉快好幾倍；匯出、封面、專案檔一律用原檔，代理檔不進專案檔。實測 90 秒的 4K 手機影片約 30 秒轉完、檔案 517 MB → 55 MB、平均跳轉 200 毫秒 → 46 毫秒。

仍存在伺服器上的：專案資料（SQLite）、自訂聲音的錄音樣本、使用者選擇「存到帳戶」的匯出成品，以及還沒移到本機的舊素材。

## 儲存與復原

- 編輯後約 1.2 秒自動同步；同時另寫一份草稿到 IndexedDB，切到背景或離開時再以 localStorage 做緊急備份。
- 暫時失敗會退避重試（最多 5 次）；登入過期、版本衝突、專案不存在不會一直重送。
- 重新開啟專案時，先提供未同步草稿的選擇；伺服器也有更新時，需要明確選擇保留哪個版本。
- 可下載 JSON 草稿備份（含時間軸、字幕、效果與素材資訊，不含原始影音檔）。

## 管理後台

網址 `/admin`，只有管理者帳號能進入。

- **總覽**：會員數、付費比例、營收，以及每日付費、累計金額、新增會員圖表（近 7／30／90 天，可切換表格），以及系統狀態（最近備份、占用空間、金流與寄信是否為正式設定）。
- **會員管理**：搜尋、篩選（含未驗證）、排序、匯出 CSV；點名稱看詳情（付款、訂單、續扣失敗、兌換紀錄，可重寄驗證信）。可開通專業版（不計入營收）、取消付費、重設密碼、刪除帳號（付款紀錄保留）。取消付費和刪除帳號會先向綠界停止定期扣款；停不掉時不做任何變更，到綠界後台處理好後可以強制繼續（操作紀錄會留下訂單編號）。
- **訂單**：付款失敗、續扣失敗、超過 30 分鐘沒完成的訂單；可匯出付款紀錄 CSV。
- **操作紀錄**：可依動作和對象 Email 篩選；匯出 CSV 也會記錄。
- **優惠碼**：產生免費月數或折扣金額的優惠碼，列表顯示已使用次數，可停用或重新啟用。

建立管理者（已存在的會員會被升級）：

```bash
npm run create-admin -- --email admin@example.com --name 管理者
```

沒有指定 `--password` 時會自動產生，寫在 `server/data/admin-credentials.txt`（已排除在 Git 之外）。

示範資料（只用在本機，讓圖表有資料）：`npm run seed-demo` 產生、`npm run seed-demo -- --clean` 移除。示範會員的 Email 都是 `@demo.silhouette.test`。

## 金流（綠界 ECPay）

升級專業版走綠界信用卡定期定額。沒設定環境變數時，預設用綠界公開的測試環境帳號（只能測試，不會真的請款）：

```bash
# .env（參考 .env.example）
APP_URL=https://你的網域            # 綠界的付款通知會打到 ${APP_URL}/api/billing/ecpay/...
ECPAY_ENV=production                # 不設定就是 test（測試環境）
ECPAY_MERCHANT_ID=你的特店編號
ECPAY_HASH_KEY=你的 HashKey
ECPAY_HASH_IV=你的 HashIV
```

使用者取消訂閱、刪除帳號，以及管理者取消付費、刪除會員，都會先呼叫綠界終止定期定額。上線前請用正式特店實際刷一筆、取消一次，確認綠界後台顯示已終止（自動測試用的是本機假綠界）。

正式上線要向綠界申請正式特店（需要公司或商業登記資料，審核需要時間）。後端沒有用 dotenv，要嘛在 shell 自己 export，要嘛用 `node --env-file=.env server/index.mjs` 啟動才會讀到。

## 驗證信與密碼重設信（Resend）

註冊信箱驗證、忘記密碼都透過 [Resend](https://resend.com) 寄信。沒設定 `RESEND_API_KEY` 時，信件連結只會印在後端 log，方便本機開發測試整個流程：

```bash
RESEND_API_KEY=你的 API Key
RESEND_FROM=片刻剪趣 <你驗證過的網域>   # 正式環境建議用自己的網域，不要一直用 onboarding@resend.dev
```

## Google 登入

到 [Google Cloud Console](https://console.cloud.google.com/apis/credentials) 建立 OAuth 用戶端 ID（應用程式類型選「網頁應用程式」），「已授權的重新導向 URI」填 `${APP_URL}/api/auth/google/callback`：

```bash
GOOGLE_CLIENT_ID=你的 Client ID
GOOGLE_CLIENT_SECRET=你的 Client Secret
```

沒設定這兩個值時，「使用 Google 帳號登入」按鈕會顯示「尚未設定」，不影響一般 Email 註冊。OAuth 同意畫面如果還在「測試中」狀態，記得把要測試的 Google 帳號加進「測試使用者」名單。

## 台灣腔 AI 人聲（BreezyVoice）

使用聯發科開源的 [BreezyVoice](https://github.com/mtkresearch/BreezyVoice)，在本機執行。

- 安裝（約 3 GB，只要一次）：`./scripts/setup-ai-voice.sh`
- 沒安裝時，朗讀只會顯示 macOS 系統語音，其他功能不受影響。
- 使用者可以錄一段約 10 秒的朗讀「建立我的聲音」，每人最多 10 個（請只用自己或已取得同意的聲音）。
- 速度：M1／8GB 每句約 30–60 秒；閒置 10 分鐘後自動關閉。
- 程式位置：`tts/service.py`（埠號 8790，由 API 伺服器自動啟動）、`tts/voices/`、`tts/shims/`。

## 音樂庫

配樂（music）由 `scripts/generate-music.mjs` 寫原創編曲（和弦走向、節奏、鼓點都是程式產生），再用開源的 [fluidsynth](https://www.fluidsynth.org/)（GPL 授權）＋ [MuseScore_General](https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3) soundfont（MIT 授權，免費商用、不需標註來源）渲染成真樂器取樣音色（真吉他、真鋼琴、真貝斯、弦樂、木琴等），電子曲風則保留合成器音色。音效（sfx）維持原本的程式波形合成。全部輸出到 `server/music/`，清單在 `server/music/library.json`：

```bash
# 需要先安裝 fluidsynth：brew install fluid-synth
node scripts/generate-music.mjs
```

第一次執行會自動下載 soundfont 到 `scripts/.cache/`（約 38MB，不進版控）。

每首配樂和音效在音樂庫面板都有一張 AI 繪製的插畫封面（存在 `server/music/covers/`，統一的中世紀風插畫風格；音效用單一圖示構圖，配樂用場景構圖），`library.json` 裡每筆資料的 `cover` 欄位指到對應圖檔；還沒做封面的項目，面板會改用依 id 固定雜湊出的漸層色塊。重新執行產生腳本時，只要 `server/music/covers/<id>.png` 存在就會自動帶上 `cover` 欄位，不會覆蓋掉封面圖本身。

要加入自己找的音樂（請確認授權允許商用與放進工具裡使用，例如 CC0）：把 `.m4a`／`.mp3` 放進 `server/music/`，再在 `library.json` 的 `items` 加一筆（`id`、`title`、`category` 填 `music` 或 `sfx`、`mood`、`duration`、`url`、`peaks`）。重新執行產生腳本會覆蓋 `library.json`。

## 專案結構

```
src/
  pages/        首頁、價格、登入註冊、我的專案、帳戶、管理後台
  editor/       編輯器（時間軸、預覽、屬性、各工具面板、引導、封面、匯出視窗）
  lib/          引擎（engine）、匯出（exportVideo／offlineExport／frameDecoder）、
                本機素材（localMedia）、語音辨識（asr）、字幕（captions／scriptAlign／captionCheck）、
                翻譯（translate）、時間軸操作（timeline）…
server/
  index.mjs     API（會員、訂閱、專案、匯出成品、朗讀、管理後台）
  music/        原創配樂與音效
  data/         SQLite 資料庫與伺服器端檔案（已排除在 Git 之外）
scripts/        建立管理者、示範資料、音樂產生、預先產生 SEO 頁面、安裝 AI 人聲
tests/          Node 單元測試與瀏覽器測試頁
```

資料位置：資料庫 `server/data/app.db`、伺服器端檔案 `server/data/uploads/`（朗讀結果、自訂聲音、存到帳戶的匯出成品、舊素材）。刪掉 `server/data` 即可重置伺服器資料；使用者的本機素材在各自的瀏覽器裡。

## 測試

```bash
npm run typecheck
node --test tests/*.test.mjs
```

Node 測試涵蓋字幕批次編輯、逐字時間與文字剪輯、裁剪、講稿對時、字幕品質檢查、雙語字幕，以及伺服器端的整合測試（`tests/helpers/server.mjs` 會啟動一個全新、獨立資料庫的伺服器子行程，不接觸既有資料）：專案版本檢查、註冊信箱驗證與忘記密碼的完整流程、優惠碼產生與兌換、管理者重設密碼與刪除帳號。Google 登入因為需要真的 Google 帳號，沒有自動化測試，只能手動驗證。

端到端測試（`npm run test:e2e`）：建置網站後，用暫存資料庫起一個伺服器，在無畫面的 Chrome 跑「註冊 → 建立專案 → 上傳影片 → 分割刪除 → 上字幕 → 匯出」，再檢查成品的長度、畫面和聲音，約一分鐘。影片是測試時用程式產生的。需要本機安裝 Chrome（puppeteer-core 不會另外下載瀏覽器；Chrome 不在預設位置時用 `CHROME=<執行檔路徑>` 指定）。

瀏覽器測試頁（只在 `npm run dev` 時提供，不會包含在正式建置中，只使用程式產生的素材）：

- `/tests/captions.html`：字幕面板的校對與批次操作
- `/tests/persistence.html`：儲存、離線、復原與導航
- `/tests/export.html`：匯出（以即時錄製路徑為主）

## SEO 與正式部署

```bash
SITE_URL=https://你的網域 npm run build   # 或在 .env 設定 VITE_SITE_URL（參考 .env.example）
npm run server                              # 同一個服務提供 API 和建置好的網站
```

- 首頁、價格頁等公開頁面在建置時預先產生靜態 HTML（`scripts/prerender.mjs`），搜尋引擎不執行 JavaScript 也讀得到內容。
- 每頁的標題、描述集中在 `src/lib/seo.ts`；登入後的頁面、登入頁和 404 加上 noindex。
- 首頁含結構化資料（`Organization`、`WebApplication` 方案價格、`FAQPage`），內容與頁面一致，給搜尋引擎和 AI 答案引擎（Google AI Overviews、ChatGPT、Perplexity 等）判讀。
- 建置時會輸出 `llms.txt`（[llmstxt.org](https://llmstxt.org) 標準）：給 AI 聊天／搜尋引擎一份乾淨的 Markdown 摘要，內容跟首頁、常見問題同一份資料，不會跟網站內容兜不起來。
- 設定 `SITE_URL` 後才輸出 canonical、og:url、`sitemap.xml`，並在 `robots.txt` 加上 Sitemap；`llms.txt` 沒設定 `SITE_URL` 時連結會改用相對路徑，一樣可用。
- 不存在的網址回傳 HTTP 404；正式環境的「哪些網址算合法頁面」清單在 `server/index.mjs` 的 `APP_ROUTES`，新增登入後的頁面記得一併加進去，不然直接連結或重新整理會變 404。改用其他靜態主機時，SPA 備援頁請指向 `dist/app.html`。
- 分享預覽圖：`public/og-image.png`（1200×630）。

## 上線前要補的

- **金流**：綠界目前用的是公開測試環境帳號，需要申請正式特店（見上方「金流」）。
- **文字朗讀**：系統語音依賴 macOS 的 `say`；部署到 Linux 需改用其他語音引擎或雲端 TTS，或在非 macOS 環境隱藏系統語音選項。
- **持久化儲存與備份**：資料庫是單一 SQLite 檔案＋本機磁碟存媒體，主機要選「有持久化磁碟」的平台（例如 Fly.io、Zeabur、Railway、自架 VPS），不適合 Vercel／Netlify 這類無狀態 serverless 平台；並排定期備份 `server/data/app.db`。
- **法律頁面**：Footer 的服務條款、隱私權政策目前是佔位連結，上線前要換成真的內容。
- **音樂、字型等公開檔案**：使用者變多時建議放 CDN，減少主機流量。
- **舊素材清理**：決定伺服器上舊素材的保留期限。

## 設計文件

- `PRODUCT.md`：產品定位、使用者、能力與限制、品牌承諾。
- `DESIGN.md`：行銷頁的視覺系統（顏色、字型、版面、元件）。

## 更新使用教學的圖片和影片

`public/tutorial/` 的位置圖和操作影片由 `scripts/capture-tutorial.mjs` 自動操作編輯器產生，清單在 `src/lib/tutorialSteps.json`。
介面改版後，啟動開發伺服器、準備一個測試用的專業版帳號，再重跑（可只指定要更新的功能 id）：

```bash
PUPPETEER=/path/to/puppeteer-core.js TUTORIAL_EMAIL=… TUTORIAL_PASSWORD=… node scripts/capture-tutorial.mjs crop flip
```

示範畫面是程式畫的插圖和內建配樂，不含使用者素材。
