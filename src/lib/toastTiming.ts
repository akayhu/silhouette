/** 提示停留多久（毫秒）：一般訊息 3.6 秒；錯誤要讓人讀得完，依字數拉長（6～15 秒） */
export const toastDuration = (text: string, tone: 'info' | 'error' | 'success') =>
  tone === 'error' ? Math.min(15000, Math.max(6000, 3000 + [...text].length * 120)) : 3600;
