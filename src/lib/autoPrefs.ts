import type { Intensity3, PaceStyle, RemovedReason } from './autoPlan.ts';

/** 自動剪輯偏好：記住上次的設定，以及哪幾類被剪掉的段落我老是按還原 */
export interface AutoPrefs {
  intensity: Intensity3;
  style: PaceStyle;
  platformId: string | null;
  hookOn: boolean;
  effectsOn: boolean;
  ctaOn: boolean;
  /** 這幾類段落以後不剪 */
  keepReasons: RemovedReason[];
  /** 各類被還原過幾次 */
  restores: Partial<Record<RemovedReason, number>>;
}

export const DEFAULT_PREFS: AutoPrefs = { intensity: 'normal', style: 'default', platformId: null, hookOn: false, effectsOn: false, ctaOn: false, keepReasons: [], restores: {} };
const KEY = 'silhouette.autoPrefs';
export const SUGGEST_AFTER = 3;

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export function loadPrefs(store: Store | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): AutoPrefs {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return { ...DEFAULT_PREFS, keepReasons: [], restores: {} };
    const p = JSON.parse(raw) as Partial<AutoPrefs>;
    return { ...DEFAULT_PREFS, ...p, keepReasons: Array.isArray(p.keepReasons) ? p.keepReasons : [], restores: p.restores && typeof p.restores === 'object' ? p.restores : {} };
  } catch {
    return { ...DEFAULT_PREFS, keepReasons: [], restores: {} };
  }
}

export function savePrefs(p: AutoPrefs, store: Store | undefined = typeof localStorage === 'undefined' ? undefined : localStorage) {
  try {
    store?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* 滿了或被封鎖就算了 */
  }
}

export const recordRestore = (p: AutoPrefs, reason: RemovedReason): AutoPrefs => ({ ...p, restores: { ...p.restores, [reason]: (p.restores[reason] ?? 0) + 1 } });
export const toggleKeep = (p: AutoPrefs, reason: RemovedReason): AutoPrefs => ({ ...p, keepReasons: p.keepReasons.includes(reason) ? p.keepReasons.filter((r) => r !== reason) : [...p.keepReasons, reason] });
/** 常常還原、但還沒設成不剪的類別 */
export const suggestedKeeps = (p: AutoPrefs): RemovedReason[] => (Object.entries(p.restores) as [RemovedReason, number][]).filter(([r, n]) => n >= SUGGEST_AFTER && !p.keepReasons.includes(r)).map(([r]) => r);
