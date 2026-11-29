import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { AdminSystem } from '../../lib/types';

const size = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);
const time = (iso: string) => new Date(iso).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function SystemStatus() {
  const [s, setS] = useState<AdminSystem | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.adminSystem().then(setS).catch((e) => setError(e.message));
  }, []);
  // 每天備份一次，超過兩天沒有新備份就是有問題
  const backupStale = s && (!s.lastBackupAt || Date.now() - Date.parse(s.lastBackupAt) > 2 * 86400_000);
  const items: [string, string, boolean?][] = s
    ? [
        ['最近一次備份', s.lastBackupAt ? `${time(s.lastBackupAt)}（保留 ${s.backupCount} 份）` : '還沒有備份', !!backupStale],
        ['資料庫', `${size(s.databaseBytes)}・備份 ${size(s.backupBytes)}`],
        ['伺服器上的檔案', size(s.uploadBytes)],
        ['金流環境', s.paymentEnv === 'production' ? '正式（會真的扣款）' : '測試（不會真的扣款）', s.paymentEnv !== 'production'],
        ['寄信服務', s.mailConfigured ? '已設定' : '未設定（信件只印在伺服器紀錄）', !s.mailConfigured],
      ]
    : [];
  return (
    <section className="mt-4 rounded-3xl border border-line bg-surface p-6 shadow-card">
      <h2 className="text-base font-extrabold">系統狀態</h2>
      <p className="mt-0.5 text-xs text-ink-mute">備份和資料庫在同一台主機上，主機或硬碟損壞會一起遺失，重要資料請另存到別處。</p>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {items.map(([label, value, warn]) => (
          <div key={label} className="rounded-xl bg-sunken/60 px-3 py-2">
            <dt className="text-xs text-ink-mute">{label}</dt>
            <dd className={`font-bold ${warn ? 'text-red-600' : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
