import { useMemo } from 'react';
import { Bell, Check, CheckCheck, ShieldCheck, UserCheck, KeyRound, Calendar, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { canAdminister, formatLongDate, type AppNotification, type AppUser } from '@/types';

/** Время брони для текста уведомления: «25 декабря 2026, 10:00–11:00». */
function bookingWhen(n: AppNotification): string {
  const d = new Date(`${n.date}T00:00:00`);
  return `${formatLongDate(d)}, ${n.startTime}–${n.endTime}`;
}

/**
 * Страница «Уведомления» для администрации.
 * Показывает действия, требующие внимания:
 * - запросы на подтверждение учёток;
 * - запросы на сброс пароля;
 * - брони, ожидающие подтверждения.
 */
export default function Notifications() {
  const {
    currentUser, users, notifications,
    approveUser, issueTempPassword, acknowledgeBookingNotification, rejectBookingNotification,
  } = useStore();

  const isAdmin = canAdminister(currentUser);

  // Запросы на подтверждение учёток
  const pendingUsers = useMemo(
    () => users.filter((u) => u.status === 'pending'),
    [users]
  );

  // Запросы на сброс пароля
  const resetRequests = useMemo(
    () => users.filter((u) => u.resetStatus === 'pending'),
    [users]
  );

  // Брони, ожидающие подтверждения
  const pendingBookings = useMemo(
    () => notifications.filter((n) => n.kind === 'booking-created' && !n.acknowledgedAt),
    [notifications]
  );

  if (!isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <ShieldCheck size={48} style={{ color: 'var(--text-secondary)' }} />
        <p className="text-sm opacity-60">Доступ только для администрации</p>
      </div>
    );
  }

  const totalPending = pendingUsers.length + resetRequests.length + pendingBookings.length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Bell size={22} style={{ color: 'var(--accent)' }} />
          Уведомления для администрации
        </h1>
        <p className="mt-1 text-sm opacity-60">
          {totalPending === 0
            ? 'Все задачи выполнены.'
            : `Ожидают внимания: ${totalPending}`}
        </p>
      </header>

      {/* Запросы на подтверждение учёток */}
      {pendingUsers.length > 0 && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
            <UserCheck size={16} />
            Запросы на подтверждение учёток ({pendingUsers.length})
          </h2>
          <ul className="space-y-2">
            {pendingUsers.map((u) => (
              <PendingUserCard key={u.id} user={u} onApprove={() => approveUser(u.id)} />
            ))}
          </ul>
        </section>
      )}

      {/* Запросы на сброс пароля */}
      {resetRequests.length > 0 && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            <KeyRound size={16} />
            Запросы на сброс пароля ({resetRequests.length})
          </h2>
          <ul className="space-y-2">
            {resetRequests.map((u) => (
              <ResetRequestCard key={u.id} user={u} onIssue={() => issueTempPassword(u.id)} />
            ))}
          </ul>
        </section>
      )}

      {/* Брони, ожидающие подтверждения */}
      {pendingBookings.length > 0 && (
        <section className="card space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--success)' }}>
            <Calendar size={16} />
            Брони, ожидающие подтверждения ({pendingBookings.length})
          </h2>
          <ul className="space-y-2">
            {pendingBookings.map((n) => (
              <PendingBookingCard
                key={n.id}
                notification={n}
                onAcknowledge={() => acknowledgeBookingNotification(n.id)}
                onReject={() => rejectBookingNotification(n.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {totalPending === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 py-12">
          <CheckCheck size={48} style={{ color: 'var(--success)' }} />
          <p className="text-sm opacity-60">Нет задач, требующих внимания.</p>
        </div>
      )}
    </div>
  );
}

function PendingUserCard({ user, onApprove }: { user: AppUser; onApprove: () => void }) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
      <div className="min-w-0">
        <p className="text-sm font-medium">{user.fullName || user.login}</p>
        <p className="text-xs opacity-60">
          Логин: {user.login} · {user.position || 'Должность не указана'}
        </p>
      </div>
      <button className="btn-primary shrink-0 px-3 py-1.5 text-xs" onClick={onApprove}>
        <UserCheck size={14} />
        Подтвердить
      </button>
    </li>
  );
}

function ResetRequestCard({ user, onIssue }: { user: AppUser; onIssue: () => void }) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
      <div className="min-w-0">
        <p className="text-sm font-medium">{user.fullName || user.login}</p>
        <p className="text-xs opacity-60">Логин: {user.login}</p>
      </div>
      <button className="btn-primary shrink-0 px-3 py-1.5 text-xs" onClick={onIssue}>
        <KeyRound size={14} />
        Выдать временный пароль
      </button>
    </li>
  );
}

function PendingBookingCard({
  notification: n,
  onAcknowledge,
  onReject,
}: {
  notification: AppNotification;
  onAcknowledge: () => void;
  onReject: () => void;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-semibold">{n.actorName}</span>
          {' забронировал(а) '}
          <span className="font-semibold">{n.roomName}</span>
        </p>
        <p className="text-xs opacity-60">{bookingWhen(n)}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button className="btn-primary px-3 py-1.5 text-xs" onClick={onAcknowledge}>
          <Check size={14} />
          Подтвердить бронь
        </button>
        <button className="btn-danger px-3 py-1.5 text-xs" onClick={onReject} title="Бронь будет удалена, пользователь получит уведомление">
          <X size={14} />
          Отменить бронь
        </button>
      </div>
    </li>
  );
}
