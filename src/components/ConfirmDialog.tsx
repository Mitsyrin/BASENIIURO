import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';

interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
}

interface AlertOptions {
  title: string;
  message: string;
  tone?: 'danger' | 'info';
  confirmText?: string;
}

/** Вариант, который выбрал пользователь в окне с двумя действиями. */
export type ConfirmChoice = 'cancel' | 'primary' | 'secondary';

interface ConfirmChoiceOptions {
  title: string;
  message: string;
  /** Основное действие, например «Удалить». */
  primaryText: string;
  /** Дополнительное действие, например «Удалить вместе с историей». */
  secondaryText: string;
  /** Стиль основного действия: красный (опасное) или обычный (безопасное). */
  primaryTone?: 'danger' | 'primary';
  /** Стиль дополнительного действия, по умолчанию тоже красный. */
  secondaryTone?: 'danger' | 'secondary';
}

interface ConfirmState {
  config: ConfirmOptions;
  resolve: (ok: boolean) => void;
}

interface AlertState {
  config: AlertOptions;
  resolve: () => void;
}

interface ChoiceState {
  config: ConfirmChoiceOptions;
  resolve: (choice: ConfirmChoice) => void;
}

let current: ConfirmState | null = null;
let currentAlert: AlertState | null = null;
let currentChoice: ChoiceState | null = null;
const listeners = new Set<(state: ConfirmState | null) => void>();
const alertListeners = new Set<(state: AlertState | null) => void>();
const choiceListeners = new Set<(state: ChoiceState | null) => void>();

function notify() {
  for (const listener of listeners) listener(current);
}

function notifyAlert() {
  for (const listener of alertListeners) listener(currentAlert);
}

function notifyChoice() {
  for (const listener of choiceListeners) listener(currentChoice);
}

/** Открывает красивое окно подтверждения вместо нативного confirm(). */
export function confirmBox(config: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    current = { config, resolve };
    notify();
  });
}

/**
 * Окно подтверждения с выбором из двух действий.
 *
 * Нужно там, где у удаления есть последствия: пользователь решает,
 * удалять ли связанные записи (историю операций) вместе с записью.
 */
export function confirmChoiceBox(config: ConfirmChoiceOptions): Promise<ConfirmChoice> {
  return new Promise((resolve) => {
    currentChoice = { config, resolve };
    notifyChoice();
  });
}

/** Открывает красивое информационное окно вместо нативного alert(). */
export function alertBox(config: AlertOptions): Promise<void> {
  return new Promise((resolve) => {
    currentAlert = { config, resolve };
    notifyAlert();
  });
}

function ConfirmDialog({
  config,
  onConfirm,
  onCancel,
}: {
  config: ConfirmOptions;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Небольшая задержка, чтобы сработала анимация появления
  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 10);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onConfirm();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel, onConfirm]);

  useEffect(() => {
    if (visible) {
      const id = window.setTimeout(() => buttonRef.current?.focus(), 120);
      return () => window.clearTimeout(id);
    }
  }, [visible]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{
        background: 'rgba(0,0,0,0.5)',
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.2s ease',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="card w-full max-w-sm"
        style={{
          transform: visible ? 'scale(1) translateY(0)' : 'scale(0.95) translateY(10px)',
          transition: 'transform 0.2s ease',
        }}
      >
        <div className="mb-4 flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'color-mix(in srgb, var(--danger) 15%, transparent)', color: 'var(--danger)' }}
          >
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">{config.title}</h3>
            <p className="mt-1 whitespace-pre-line text-sm opacity-70">{config.message}</p>
          </div>
          <button
            className="shrink-0 rounded-lg p-1.5 transition-colors hover:bg-black/10"
            style={{ color: 'var(--text-secondary)' }}
            onClick={onCancel}
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex justify-end gap-3">
          <button className="btn-secondary" onClick={onCancel}>
            Отмена
          </button>
          <button ref={buttonRef} className="btn-danger" onClick={onConfirm}>
            {config.confirmText ?? 'Удалить'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Монтируется один раз в Layout и показывает текущий запрос подтверждения. */
export function ConfirmDialogHost() {
  const [state, setState] = useState<ConfirmState | null>(current);
  const [alertState, setAlertState] = useState<AlertState | null>(currentAlert);
  const [choiceState, setChoiceState] = useState<ChoiceState | null>(currentChoice);

  useEffect(() => {
    const listener = (next: ConfirmState | null) => setState(next);
    const alertListener = (next: AlertState | null) => setAlertState(next);
    const choiceListener = (next: ChoiceState | null) => setChoiceState(next);
    listeners.add(listener);
    alertListeners.add(alertListener);
    choiceListeners.add(choiceListener);
    return () => {
      listeners.delete(listener);
      alertListeners.delete(alertListener);
      choiceListeners.delete(choiceListener);
    };
  }, []);

  const finishAlert = () => {
    const target = alertState;
    currentAlert = null;
    target?.resolve();
    notifyAlert();
  };

  const finishChoice = (choice: ConfirmChoice) => {
    const target = choiceState;
    currentChoice = null;
    target?.resolve(choice);
    notifyChoice();
  };

  return (
    <>
      {alertState && (
        <AlertDialog config={alertState.config} onClose={finishAlert} />
      )}
      {choiceState && (
        <ConfirmChoiceDialog
          config={choiceState.config}
          onChoice={finishChoice}
        />
      )}
      {state && (
        <ConfirmDialog
          config={state.config}
          onConfirm={() => {
            const target = state;
            current = null;
            target.resolve(true);
            notify();
          }}
          onCancel={() => {
            const target = state;
            current = null;
            target.resolve(false);
            notify();
          }}
        />
      )}
    </>
  );
}

/** Окно с выбором между основным и дополнительным действием. */
function ConfirmChoiceDialog({
  config,
  onChoice,
}: {
  config: ConfirmChoiceOptions;
  onChoice: (choice: ConfirmChoice) => void;
}) {
  const [visible, setVisible] = useState(false);
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 10);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onChoice('cancel');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onChoice]);

  useEffect(() => {
    if (visible) {
      const id = window.setTimeout(() => primaryRef.current?.focus(), 120);
      return () => window.clearTimeout(id);
    }
  }, [visible]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{
        background: 'rgba(0,0,0,0.5)',
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.2s ease',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onChoice('cancel');
      }}
    >
      <div
        className="card w-full max-w-md"
        style={{
          transform: visible ? 'scale(1) translateY(0)' : 'scale(0.95) translateY(10px)',
          transition: 'transform 0.2s ease',
        }}
      >
        <div className="mb-4 flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'color-mix(in srgb, var(--danger) 15%, transparent)', color: 'var(--danger)' }}
          >
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">{config.title}</h3>
            <p className="mt-1 whitespace-pre-line text-sm opacity-70">{config.message}</p>
          </div>
          <button
            className="shrink-0 rounded-lg p-1.5 transition-colors hover:bg-black/10"
            style={{ color: 'var(--text-secondary)' }}
            onClick={() => onChoice('cancel')}
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button className="btn-secondary" onClick={() => onChoice('cancel')}>
            Отмена
          </button>
          <button ref={primaryRef} className={config.primaryTone === 'primary' ? 'btn-primary' : 'btn-danger'} onClick={() => onChoice('primary')}>
            {config.primaryText}
          </button>
          <button
            className={config.secondaryTone === 'secondary' ? 'btn-secondary' : 'btn-danger'}
            onClick={() => onChoice('secondary')}
          >
            {config.secondaryText}
          </button>
        </div>
      </div>
    </div>
  );
}

function AlertDialog({ config, onClose }: { config: AlertOptions; onClose: () => void }) {
  const [visible, setVisible] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tone = config.tone ?? 'danger';
  const color = tone === 'danger' ? 'var(--danger)' : 'var(--accent)';
  const Icon = tone === 'danger' ? AlertTriangle : Info;

  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 10);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    if (visible) {
      const id = window.setTimeout(() => buttonRef.current?.focus(), 120);
      return () => window.clearTimeout(id);
    }
  }, [visible]);

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4"
      style={{
        background: 'rgba(0,0,0,0.5)',
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.2s ease',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="card w-full max-w-sm"
        style={{
          transform: visible ? 'scale(1) translateY(0)' : 'scale(0.95) translateY(10px)',
          transition: 'transform 0.2s ease',
        }}
      >
        <div className="mb-4 flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{ background: `color-mix(in srgb, ${color} 15%, transparent)`, color }}
          >
            <Icon size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">{config.title}</h3>
            <p className="mt-1 whitespace-pre-line text-sm opacity-70">{config.message}</p>
          </div>
          <button
            className="shrink-0 rounded-lg p-1.5 transition-colors hover:bg-black/10"
            style={{ color: 'var(--text-secondary)' }}
            onClick={onClose}
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex justify-end">
          <button ref={buttonRef} className="btn-primary" onClick={onClose}>
            {config.confirmText ?? 'Понятно'}
          </button>
        </div>
      </div>
    </div>
  );
}
