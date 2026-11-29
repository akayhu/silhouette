import { create } from 'zustand';

export type ClipTab = 'frame' | 'cutout' | 'speed' | 'sound' | 'motion';

const TABS: { id: ClipTab; label: string; videoOnly?: boolean }[] = [
  { id: 'frame', label: '畫面' },
  { id: 'cutout', label: '去背' },
  { id: 'speed', label: '變速', videoOnly: true },
  { id: 'sound', label: '聲音', videoOnly: true },
  { id: 'motion', label: '動畫' },
];

/** 記住上次看的分頁，換選別的片段時停在同一頁 */
const useClipTab = create<{ tab: ClipTab }>(() => ({ tab: 'frame' }));

/** 片段屬性面板的分頁列。圖片沒有變速和聲音 */
export function useClipTabs(video: boolean) {
  const stored = useClipTab((s) => s.tab);
  const tabs = TABS.filter((t) => video || !t.videoOnly);
  const tab = tabs.some((t) => t.id === stored) ? stored : 'frame';
  const bar = (
    <div role="tablist" aria-label="片段屬性" className="sticky top-0 z-10 flex gap-1 border-b border-line bg-surface p-2">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => useClipTab.setState({ tab: t.id })}
          className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${tab === t.id ? 'bg-brand text-white' : 'text-ink-soft hover:bg-sunken hover:text-ink'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
  return { tab, bar };
}
