import { VOICE_EFFECTS } from '../lib/voiceFx';
import type { VoiceEffect } from '../lib/types';

/** 變聲效果選擇（影片原聲或音訊片段） */
export function VoiceEffectPicker({ value, onChange }: { value: VoiceEffect | undefined; onChange: (next: VoiceEffect | undefined) => void }) {
  return (
    <label className="mt-3 block">
      <span className="mb-1 block text-xs font-semibold text-ink-soft">變聲效果</span>
      <select aria-label="變聲效果" className="h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as VoiceEffect | undefined)}>
        <option value="">原聲</option>
        {VOICE_EFFECTS.map((v) => (
          <option key={v.id} value={v.id}>{v.label}</option>
        ))}
      </select>
    </label>
  );
}
