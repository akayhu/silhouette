import { useEffect, useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { useToast } from '../components/ui';
import { addCustomFont, onFontsChange, removeCustomFont, type CustomFont } from '../lib/customFonts';

/** 字型選單：內建字型加上自己匯入的 */
export function FontSelect({ builtIn, value, onChange }: { builtIn: { id: string; label: string }[]; value: string; onChange: (family: string) => void }) {
  const [custom, setCustom] = useState<CustomFont[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  useEffect(() => onFontsChange(setCustom), []);
  const mine = custom.find((f) => f.family === value);
  const missing = !mine && !builtIn.some((f) => f.id === value);

  const upload = async (file: File) => {
    try {
      const font = await addCustomFont(file);
      onChange(font.family);
      toast(`已加入字型「${font.label}」`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div>
      <select aria-label="字型" className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {builtIn.map((f) => (
          <option key={f.id} value={f.id}>{f.label}</option>
        ))}
        {custom.length > 0 && (
          <optgroup label="我的字型">
            {custom.map((f) => (
              <option key={f.family} value={f.family}>{f.label}</option>
            ))}
          </optgroup>
        )}
        {missing && <option value={value}>{value}（這台裝置沒有）</option>}
      </select>
      {missing && <p className="mt-1 text-[11px] font-semibold text-coral">這台裝置沒有這個字型，畫面先用思源黑體；重新匯入同名字型檔即可。</p>}
      <div className="mt-1.5 flex items-center justify-between">
        <button type="button" className="flex items-center gap-1 text-[11px] font-bold text-brand hover:underline" onClick={() => input.current?.click()}>
          <Upload className="size-3" /> 匯入字型
        </button>
        {mine && (
          <button type="button" className="flex items-center gap-1 text-[11px] font-bold text-ink-mute hover:text-red-600" onClick={() => void removeCustomFont(mine.family)}>
            <Trash2 className="size-3" /> 移除這個字型
          </button>
        )}
      </div>
      <input ref={input} type="file" accept=".ttf,.otf,.woff,.woff2" className="hidden" aria-label="匯入字型檔" onChange={(e) => (e.target.files?.[0] && void upload(e.target.files[0]), (e.target.value = ''))} />
      <p className="mt-1 text-[10px] leading-relaxed text-ink-mute">字型只存在這台瀏覽器；請使用你有授權的字型。</p>
    </div>
  );
}
