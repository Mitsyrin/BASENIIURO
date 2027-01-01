import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, RefreshCw } from 'lucide-react';
import { getLastSync } from '@/lib/udbSync';
import { getAutoSyncError, getAutoSyncStage, subscribePending } from '@/lib/autoSyncBus';

/**
 * Бейдж статуса UDB в правом верхнем углу (по приоритету):
 *  — идёт импорт из .udb (жёлтый, стадия в подсказке);
 *  — ошибка импорта (красный, текст ошибки в подсказке);
 *  — время последнего успешного импорта.
 *
 * Очереди «невыгруженных изменений» нет: приложение только читает базу.
 */
export default function LastSyncBadge() {
  const [lastSync, setLastSync] = useState(() => getLastSync());
  const [error, setError] = useState(() => getAutoSyncError());
  const [stage, setStage] = useState(() => getAutoSyncStage());

  useEffect(() => {
    const refresh = () => {
      setLastSync(getLastSync());
      setError(getAutoSyncError());
      setStage(getAutoSyncStage());
    };
    window.addEventListener('ps-udb-synced', refresh);
    const unsubscribe = subscribePending(refresh);
    return () => {
      window.removeEventListener('ps-udb-synced', refresh);
      unsubscribe();
    };
  }, []);

  if (stage) {
    return (
      <span
        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
        style={{ background: 'var(--bg)', color: 'var(--warning, #d97706)' }}
        title={stage}
      >
        <RefreshCw size={13} className="animate-spin" />
        {stage}
      </span>
    );
  }

  if (error) {
    return (
      <span
        className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
        style={{ background: 'var(--bg)', color: 'var(--danger, #dc2626)' }}
        title={'Ошибка импорта из UDB: ' + error}
      >
        <AlertTriangle size={13} />
        UDB: ошибка импорта
      </span>
    );
  }

  if (!lastSync) return null;

  return (
    <span
      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
      style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
      title="Последний импорт данных из UDB"
    >
      <Clock size={13} />
      {new Date(lastSync).toLocaleString('ru-RU')}
    </span>
  );
}
