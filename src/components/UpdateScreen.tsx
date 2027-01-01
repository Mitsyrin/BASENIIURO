import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { APP_NAME } from '@/types';

/** Состояние автообновления, приходящее из главного процесса. */
export interface UpdateEvent {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

interface Props {
  state: UpdateEvent;
  currentVersion: string;
  onRetry: () => void;
  onInstall: () => void;
}

/**
 * Блокирующий экран обязательного обновления: пока новая версия
 * не установлена, работать с приложением нельзя.
 */
export default function UpdateScreen({ state, currentVersion, onRetry, onInstall }: Props) {
  const [installing, setInstalling] = useState(false);
  const version = state.version ?? '';
  const percent = Math.max(0, Math.min(100, state.percent ?? 0));
  const loading = state.phase === 'available' || state.phase === 'downloading';

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
      <div className="card max-w-lg w-full mx-4 space-y-4">
        <div className="flex items-center gap-2">
          <Download size={22} style={{ color: 'var(--accent)' }} />
          <h2 className="text-xl font-semibold">Вышло обновление</h2>
        </div>

        <p className="text-sm opacity-70">
          Доступна новая версия {APP_NAME}{version ? ` — ${version}` : ''}.
          {currentVersion ? ` Установлена версия ${currentVersion}.` : ''}
        </p>
        <p className="text-sm opacity-70">
          Для продолжения работы необходимо установить обновление.
        </p>

        {loading && (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 size={14} className="animate-spin" />
              {state.phase === 'available' ? 'Подготовка загрузки…' : `Загрузка обновления… ${percent}%`}
            </p>
            <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--border)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${state.phase === 'available' ? 5 : percent}%`,
                  background: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {state.phase === 'downloaded' && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--success)' }}>
              <CheckCircle2 size={16} />
              Обновление загружено. Приложение перезапустится для установки.
            </p>
            <button
              className="btn-primary"
              disabled={installing}
              onClick={() => { setInstalling(true); onInstall(); }}
            >
              {installing ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {installing ? 'Перезапуск…' : 'Установить и перезапустить'}
            </button>
          </div>
        )}

        {state.phase === 'error' && (
          <div className="space-y-3">
            <p className="flex items-start gap-2 text-sm" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>Не удалось загрузить обновление{state.message ? `: ${state.message}` : ''}</span>
            </p>
            <button className="btn-primary" onClick={onRetry}>
              <RefreshCw size={15} />
              Повторить загрузку
            </button>
          </div>
        )}

        <p className="text-[11px] opacity-50">
          Обновление скачивается с GitHub Releases: github.com/Mitsyrin/BASENIIURO/releases
        </p>
      </div>
    </div>
  );
}
