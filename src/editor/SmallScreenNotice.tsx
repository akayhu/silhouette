import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Monitor } from 'lucide-react';
import { Button, useToast } from '../components/ui';

/** 編輯器版面需要的最小寬度（和 Editor 的 min-w 一致）；1024 以下屬性區收成抽屜 */
const NARROW = '(max-width: 639px)';

/**
 * 手機或很窄的視窗打開編輯器時，先說明要用電腦。用蓋在上面的方式，不卸載編輯器：
 * 電腦使用者中途縮小視窗，復原紀錄和進行中的工作都還在。
 */
export function SmallScreenNotice() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const [dismissed, setDismissed] = useState(false);
  const toast = useToast();
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  if (!narrow || dismissed) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('已複製網址，到電腦上貼上就能打開', 'success');
    } catch {
      toast('無法自動複製，請長按網址列複製', 'error');
    }
  };

  return (
    // 寬度用 vw：編輯器本體比手機寬，用 inset-0 會跟著變寬
    <div role="dialog" aria-modal="true" aria-labelledby="small-screen-title" className="fixed top-0 left-0 z-[200] flex h-dvh w-dvw flex-col items-center justify-center gap-4 overflow-y-auto bg-canvas px-8 text-center">
      <span className="grid size-16 place-items-center rounded-2xl bg-brand-soft text-brand">
        <Monitor className="size-8" />
      </span>
      <h2 id="small-screen-title" className="text-xl font-black">請用電腦開啟編輯器</h2>
      <p className="max-w-xs text-sm leading-relaxed text-ink-soft">
        剪輯畫面需要至少 640 像素寬，手機上放不下。用同一個帳號在電腦登入就能繼續；已加入的素材只存在原本那台裝置，要搬過去請在「我的專案」匯出專案檔。
      </p>
      <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
        <Button size="lg" onClick={copy}>複製這個專案的網址</Button>
        <Link to="/dashboard" className="rounded-xl border border-line bg-surface py-3 text-sm font-bold">回我的專案</Link>
        <button type="button" onClick={() => setDismissed(true)} className="py-2 text-xs text-ink-mute underline">仍要在這裡開啟（畫面會被切掉）</button>
      </div>
    </div>
  );
}
