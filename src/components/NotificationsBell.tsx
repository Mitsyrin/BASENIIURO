import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, CheckCheck, Loader2, Trash2, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { canAdminister, formatLongDate, type AppNotification } from '@/types';
import { formatDateTime } from '@/lib/utils';

/** Время брони для текста уведомления: «25 декабря 2026, 10:00–11:00». */
function bookingWhen(n: AppNotification): string {
  const d = new Date(`${n.date}T00:00:00`);
  return `${formatLongDate(d)}, ${n.startTime}–${n.endTime}`;
}

/**
 * Колокольчик уведомлений в шапке.
 * Администраторы и создатель видят новые брони пользователей и подтверждают
 * их (кнопка «Подтвердить бронь»); владелец брони получает уведомление,
 * что администраторы осведомлены.
 */
export default function NotificationsBell() {
  const currentUser = useStore((s) => s.currentUser);
  const notifications = useStore((s) => s.notifications);
  const loadNotifications = useStore((s) => s.loadNotifications);
  const acknowledgeBookingNotification = useStore((s) => s.acknowledgeBookingNotification);
  const rejectBookingNotification = useStore((s) => s.rejectBookingNotification);
  const markUserNotificationsRead = useStore((s) => s.markUserNotificationsRead);
  const deleteNotification = useStore((s) => s.deleteNotification);
  const clearProcessedNotifications = useStore((s) => s.clearProcessedNotifications);

  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const isAdmin = canAdminister(currentUser);

  /** Уведомления, адресованные текущему пользователю. */
  const visible = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) return notifications.filter((n) => n.audience === 'admins');
    return notifications.filter((n) => n.audience === 'user' && n.recipientId === currentUser.id);
  }, [notifications, currentUser, isAdmin]);

  /** Счётчик на колокольчике: неподтверждённые (админ) или непрочитанные (пользователь). */
  const unreadCount = useMemo(() => {
    if (isAdmin) return visible.filter((n) => !n.acknowledgedAt).length;
    return visible.filter((n) => !n.readAt).length;
  }, [visible, isAdmin]);

  /** Можно ли убрать уведомление из колокольчика: обработанные (админ) или просмотренные (пользователь). */
  const canDismiss = (n: AppNotification) =>
    isAdmin ? Boolean(n.acknowledgedAt || n.decision) : Boolean(n.readAt);

  /** Сколько уведомлений можно очистить кнопкой «Очистить». */
  const processedCount = useMemo(
    () => visible.filter((n) => (isAdmin ? Boolean(n.acknowledgedAt || n.decision) : Boolean(n.readAt))).length,
    [visible, isAdmin]
  );

  const removeOne = async (n: AppNotification) => {
    setBusyId(n.id);
    try {
      await deleteNotification(n.id);
    } finally {
      setBusyId(null);
    }
  };

  const clearProcessed = async () => {
    await clearProcessedNotifications();
  };

  // Обновляем уведомления при входе, при возврате к окну и раз в 15 секунд —
  // чтобы видеть брони, созданные в другом окне приложения.
  useEffect(() => {
    if (!currentUser) return;
    void loadNotifications();
    const timer = window.setInterval(() => void loadNotifications(), 15000);
    const onFocus = () => void loadNotifications();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentUser, loadNotifications]);

  // Закрытие панели по клику вне неё и по Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    // Пользователю уведомления помечаем прочитанными при открытии панели.
    if (next && !isAdmin) void markUserNotificationsRead();
  };

  const confirm = async (n: AppNotification) => {
    setBusyId(n.id);
    try {
      await acknowledgeBookingNotification(n.id);
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (n: AppNotification) => {
    setBusyId(n.id);
    try {
      await rejectBookingNotification(n.id);
    } finally {
      setBusyId(null);
    }
  };

  if (!currentUser) return null;

  return (
    <div className="relative" ref={boxRef}>
      <button
        className="relative rounded-lg p-2 transition-colors hover:bg-white/10"
        style={{ color: 'var(--text-secondary)' }}
        onClick={toggle}
        title="Уведомления о бронированиях"
        aria-label="Уведомления о бронированиях"
        aria-expanded={open}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
            style={{ background: 'var(--danger)' }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-xl shadow-2xl sm:w-96"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b px-4 py-2.5"
            style={{ borderColor: 'var(--border)' }}
          >
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              {isAdmin ? 'Уведомления о бронях' : 'Мои уведомления'}
            </p>
            <div className="flex items-center gap-2">
              {isAdmin && unreadCount > 0 && (
                <span className="text-[11px] opacity-60">Ждут: {unreadCount}</span>
              )}
              {processedCount > 0 && (
                <button
                  type="button"
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-white/10"
                  style={{ color: 'var(--text-secondary)' }}
                  onClick={() => void clearProcessed()}
                  title={isAdmin
                    ? 'Убрать подтверждённые и отклонённые уведомления'
                    : 'Убрать просмотренные уведомления'}
                >
                  <Trash2 size={12} />
                  Очистить
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto">
            {visible.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs opacity-60">
                {isAdmin ? 'Новых броней пока нет.' : 'Уведомлений пока нет.'}
              </p>
            ) : (
              <ul>
                {visible.map((n) => (
                  <li
                    key={n.id}
                    className="relative border-b px-4 py-3 pr-8 last:border-b-0"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {canDismiss(n) && (
                      <button
                        type="button"
                        className="absolute right-2 top-2 rounded p-1 opacity-40 transition-opacity hover:bg-white/10 hover:opacity-100"
                        style={{ color: 'var(--text-secondary)' }}
                        onClick={() => void removeOne(n)}
                        disabled={busyId === n.id}
                        title="Убрать уведомление"
                        aria-label="Убрать уведомление"
                      >
                        {busyId === n.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <X size={12} />
                        )}
                      </button>
                    )}
                    {n.kind === 'booking-created' ? (
                      <>
                        <p className="text-xs leading-relaxed">
                          <span className="font-semibold">{n.actorName}</span>
                          {' забронировал(а) '}
                          <span className="font-semibold">{n.roomName}</span>
                          <span className="mt-0.5 block opacity-70">{bookingWhen(n)}</span>
                        </p>
                        {n.decision === 'rejected' ? (
                          <p
                            className="mt-2 flex items-center gap-1.5 text-[11px]"
                            style={{ color: 'var(--danger)' }}
                          >
                            <X size={13} />
                            Отклонено: {n.acknowledgedByName || 'администратор'}
                            {' · '}
                            {formatDateTime(n.acknowledgedAt || n.createdAt)}
                          </p>
                        ) : n.acknowledgedAt ? (
                          <p
                            className="mt-2 flex items-center gap-1.5 text-[11px]"
                            style={{ color: 'var(--success)' }}
                          >
                            <CheckCheck size={13} />
                            Подтверждено: {n.acknowledgedByName || 'администратор'}
                            {' · '}
                            {formatDateTime(n.acknowledgedAt)}
                          </p>
                        ) : (
                          <div className="mt-2 flex flex-col gap-2">
                            <span className="text-[11px]" style={{ color: 'var(--warning)' }}>
                              Ждёт подтверждения
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                className="btn-primary flex-1 justify-center px-2.5 py-1 text-[11px]"
                                onClick={() => void confirm(n)}
                                disabled={busyId === n.id}
                              >
                                {busyId === n.id ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <Check size={13} />
                                )}
                                Подтвердить бронь
                              </button>
                              <button
                                className="btn-danger flex-1 justify-center px-2.5 py-1 text-[11px]"
                                onClick={() => void reject(n)}
                                disabled={busyId === n.id}
                                title="Бронь будет удалена, пользователь получит уведомление"
                              >
                                <X size={13} />
                                Отменить бронь
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    ) : n.kind === 'booking-rejected' ? (
                      <>
                        <p className="text-xs leading-relaxed">
                          <span className="font-semibold" style={{ color: 'var(--danger)' }}>
                            Бронь не подтверждена
                          </span>
                          <span className="mt-0.5 block opacity-80">
                            Администрация не подтверждает бронь «{n.roomName}» на {bookingWhen(n)}
                            {n.acknowledgedByName ? ` (${n.acknowledgedByName})` : ''}.
                            Бронь удалена, помещение свободно.
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] opacity-50">
                          {formatDateTime(n.createdAt)}
                        </p>
                      </>
                    ) : n.kind === 'booking-acknowledged' ? (
                      <>
                        <p className="text-xs leading-relaxed">
                          <span className="font-semibold" style={{ color: 'var(--success)' }}>
                            Бронь подтверждена
                          </span>
                          <span className="mt-0.5 block opacity-80">
                            Бронь «{n.roomName}» на {bookingWhen(n)} подтверждена администратором
                            {n.acknowledgedByName ? ` (${n.acknowledgedByName})` : ''}.
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] opacity-50">
                          {formatDateTime(n.createdAt)}
                        </p>
                      </>
                    ) : n.kind === 'edit-request-created' ? (
                      <>
                        <p className="text-xs leading-relaxed">
                          <span className="font-semibold">{n.actorName}</span>
                          {' подал(а) заявку в поддержку'}
                          {n.requestNumber ? ` № ${n.requestNumber}` : ''}
                        </p>
                        <p className="mt-1 text-[11px] opacity-50">
                          {formatDateTime(n.createdAt)}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-xs leading-relaxed">
                          <span className="font-semibold" style={{ color: 'var(--success)' }}>
                            Заявка обработана
                          </span>
                          <span className="mt-0.5 block opacity-80">
                            Заявка{n.requestNumber ? ` № ${n.requestNumber}` : ''} рассмотрена администрацией
                            {n.acknowledgedByName ? ` (${n.acknowledgedByName})` : ''}.
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] opacity-50">
                          {formatDateTime(n.createdAt)}
                        </p>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
