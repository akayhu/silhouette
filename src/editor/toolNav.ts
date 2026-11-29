import { create } from 'zustand';

/** 讓右側面板的按鈕可以帶使用者到左側某個工具（例如去背後挑背景顏色） */
export const useToolNav = create<{ backdrop: number }>(() => ({ backdrop: 0 }));

/** 開「濾鏡 → 背景」；數字每次加一，同一個按鈕按第二次也有作用 */
export const openBackdrop = () => useToolNav.setState((s) => ({ backdrop: s.backdrop + 1 }));
