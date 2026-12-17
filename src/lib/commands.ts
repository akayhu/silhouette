/** 命令面板（⌘K）：搜尋功能和專案內容的純函式 */

export interface Command { id: string; label: string; hint: string; keywords: string; kind: 'tab' | 'action' }

/** 各工具分頁的別名：平常怎麼稱呼這個功能就怎麼搜 */
export const TAB_KEYWORDS: Record<string, string> = {
  media: '素材 匯入 上傳 檔案 影片 照片 圖片 錄影 素材庫',
  smart: '智能剪輯 自動剪輯 剪掉空拍 一鍵 自動',
  mix: '混剪 節拍 卡點 踩點 多支影片',
  music: '音樂 配樂 背景音樂 音效 節拍 人聲分離 伴奏',
  text: '字幕 文字 標題 花字 翻譯 雙語 樣式 字型',
  transcript: '文字剪輯 逐字稿 稿子 刪文字 口誤 重講',
  sticker: '貼紙 特效 表情 裝飾 追蹤貼紙',
  filter: '濾鏡 調色 色彩 LUT 色調 亮度 對比 飽和',
  beauty: '美肌 磨皮 美白 瘦臉 臉部',
  denoise: '降噪 雜音 噪音 風聲 回音 殘響 底噪 人聲清晰',
  transition: '轉場 切換 淡入淡出 接點 轉場音效',
  voice: '配音 朗讀 文字轉語音 旁白 錄音 口白 讀音',
  ai: 'AI 工具 辨識 自動字幕 講稿 對時 翻譯 口播 空鏡 B-roll',
  erase: '智能全消 去浮水印 浮水印 去字幕 馬賽克 模糊 車牌 遮臉 打碼',
};

export const ACTIONS: Command[] = [
  { id: 'split', label: '在播放頭分割', hint: '⌘B', keywords: '分割 切開 剪開 切一刀', kind: 'action' },
  { id: 'marker', label: '加時間軸標記', hint: 'M', keywords: '標記 書籤 章節 記號', kind: 'action' },
  { id: 'markerPrev', label: '跳到上一個標記', hint: ',', keywords: '標記 上一個 書籤 跳', kind: 'action' },
  { id: 'markerNext', label: '跳到下一個標記', hint: '.', keywords: '標記 下一個 書籤 跳', kind: 'action' },
  { id: 'export', label: '匯出影片', hint: '', keywords: '匯出 輸出 下載 存檔 輸出影片', kind: 'action' },
  { id: 'undo', label: '復原', hint: '⌘Z', keywords: '復原 上一步 撤銷', kind: 'action' },
  { id: 'redo', label: '重做', hint: '⇧⌘Z', keywords: '重做 下一步', kind: 'action' },
  { id: 'play', label: '播放／暫停', hint: 'Space', keywords: '播放 暫停 預覽', kind: 'action' },
  { id: 'fit', label: '時間軸縮放到整支影片', hint: '', keywords: '縮放 全部 看全部 時間軸', kind: 'action' },
  { id: 'theme', label: '切換淺色／深色介面', hint: '', keywords: '深色 淺色 主題 夜間 介面', kind: 'action' },
  { id: 'layout', label: '切換預覽位置（右側／上方）', hint: '', keywords: '版面 預覽位置 排版 佈局', kind: 'action' },
  { id: 'guide', label: '打開／關閉四步引導', hint: '', keywords: '引導 教學 新手', kind: 'action' },
  { id: 'history', label: '版本歷史', hint: '', keywords: '版本 歷史 還原 備份 快照', kind: 'action' },
  { id: 'shots', label: '鏡頭總覽表', hint: '', keywords: '鏡頭 總覽 分鏡 表格', kind: 'action' },
  { id: 'shortcuts', label: '快捷鍵說明', hint: '?', keywords: '快捷鍵 熱鍵 鍵盤 說明', kind: 'action' },
  { id: 'speed1', label: '預覽速度 1×', hint: '', keywords: '播放速度 預覽速度 正常速度 1倍', kind: 'action' },
  { id: 'speed2', label: '預覽速度 2×', hint: '', keywords: '播放速度 預覽速度 快轉 加速 2倍', kind: 'action' },
  { id: 'speedHalf', label: '預覽速度 0.5×', hint: '', keywords: '播放速度 預覽速度 慢動作 慢速 0.5倍', kind: 'action' },
];

export const buildCommands = (tabs: readonly { id: string; label: string }[]): Command[] => [
  ...tabs.map((t) => ({ id: `tab:${t.id}`, label: `開啟「${t.label}」`, hint: '工具', keywords: `${t.label} ${TAB_KEYWORDS[t.id] ?? ''}`, kind: 'tab' as const })),
  ...ACTIONS,
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 比對分數：完全符合 > 開頭符合 > 標籤含有 > 關鍵字含有；多個詞要全部符合；0 = 不符合 */
export function scoreCommand(c: Command, query: string): number {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return 1;
  const label = norm(c.label);
  const kws = c.keywords.toLowerCase().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const t of terms) {
    let s = 0;
    if (kws.includes(t)) s = 9;
    else if (label.includes(t)) s = label.startsWith(t) || label.replace(/^開啟「/, '').startsWith(t) ? 8 : 6;
    else if (kws.some((k) => k.startsWith(t))) s = 5;
    else if (kws.some((k) => k.includes(t)) || norm(c.keywords).includes(t)) s = 3;
    if (!s) return 0;
    total += s;
  }
  return total;
}

export function searchCommands(list: Command[], query: string, limit = 8): Command[] {
  return list
    .map((c, i) => ({ c, s: scoreCommand(c, query), i }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.c);
}

// ---------- 專案內搜尋 ----------
export interface ProjectHit { kind: 'caption' | 'translation' | 'marker' | 'media'; id: string; label: string; detail: string; time: number }
interface SearchData {
  captions: { id: string; text: string; start: number; translation?: string; role?: string }[];
  markers: { id: string; time: number; label?: string; note?: string }[];
  media: { id: string; name: string }[];
  /** 主軌排好之後各片段的位置 */
  placed: { mediaId: string; start: number }[];
}

/** 搜字幕文字（含翻譯）、標記名稱與備註、素材名稱；回傳要跳到的時間 */
export function searchProject(d: SearchData, query: string, limit = 8): ProjectHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const has = (s?: string) => !!s && s.toLowerCase().includes(q);
  const hits: ProjectHit[] = [];
  for (const m of [...d.markers].sort((a, b) => a.time - b.time)) if (has(m.label) || has(m.note)) hits.push({ kind: 'marker', id: m.id, label: m.label || '標記', detail: m.note ?? '', time: m.time });
  for (const c of [...d.captions].sort((a, b) => a.start - b.start)) {
    if (c.role) continue;
    if (has(c.text)) hits.push({ kind: 'caption', id: c.id, label: c.text.replace(/\n/g, ' '), detail: '字幕', time: c.start });
    else if (has(c.translation)) hits.push({ kind: 'translation', id: c.id, label: c.translation!.replace(/\n/g, ' '), detail: '翻譯', time: c.start });
  }
  for (const m of d.media) {
    if (!has(m.name)) continue;
    const at = d.placed.find((p) => p.mediaId === m.id);
    if (at) hits.push({ kind: 'media', id: m.id, label: m.name, detail: '素材（主軌）', time: at.start });
  }
  return hits.slice(0, limit);
}
