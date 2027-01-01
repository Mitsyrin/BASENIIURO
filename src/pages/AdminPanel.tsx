import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Briefcase, Building2, CheckCircle2, ChevronDown, Copy, Info, KeyRound,
  Mail, MailCheck, Pencil, Save, Search, Send, ShieldCheck, Trash2, UserCheck, UserX,
  Users as UsersIcon, X,
} from 'lucide-react';
import { useStore, type UserPatch } from '@/store/useStore';
import PasswordInput from '@/components/PasswordInput';
import {
  USER_ROLE_LABELS, USER_STATUS_LABELS, isDeveloper,
  type AppUser, type UserRole, type UserStatus,
} from '@/types';
import { formatDateTime } from '@/lib/utils';
import {
  buildMailtoUrl, buildResetMail, canSendMail, copyText, getSmtpSettings, isSmtpConfigured,
  openExternalLink, sendMailViaApp, type MailMessage,
} from '@/lib/mailer';

type Filter = 'all' | UserStatus | 'reset';

/** Админ-панель: подтверждение регистраций, выдача доступа, редактирование учётных записей. */
export default function AdminPanel() {
  const {
    users, currentUser, departments,
    approveUser, setUserStatus, updateUser, deleteUser,
    issueTempPassword, cancelPasswordReset, getUserDepartments,
  } = useStore();

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmTempId, setConfirmTempId] = useState<string | null>(null);
  const [mailUser, setMailUser] = useState<{ user: AppUser; tempPassword: string } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Полные права только у создателя; обычный администратор видит
  // администраторов, но не может их менять.
  const isDev = isDeveloper(currentUser);

  const counts = useMemo(() => ({
    all: users.length,
    pending: users.filter((u) => u.status === 'pending').length,
    approved: users.filter((u) => u.status === 'approved').length,
    blocked: users.filter((u) => u.status === 'blocked').length,
    reset: users.filter((u) => u.resetStatus === 'pending').length,
  }), [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'reset') {
        if (u.resetStatus !== 'pending') return false;
      } else if (filter !== 'all' && u.status !== filter) return false;
      if (!q) return true;
      const dept = getUserDepartments(u).map((d) => d.name).join(' ');
      return [u.login, u.fullName, u.email, u.position, dept]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, filter, query, departments]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((cur) => (cur && cur.text === text ? null : cur));
    }, 4000);
  };

  const onApprove = async (u: AppUser) => {
    try {
      await approveUser(u.id);
      showNotice('ok', `Доступ открыт для «${u.fullName || u.login}»`);
    } catch (err: any) {
      showNotice('err', 'Ошибка: ' + String(err?.message ?? err));
    }
  };

  const onToggleBlock = async (u: AppUser) => {
    const next: UserStatus = u.status === 'blocked' ? 'approved' : 'blocked';
    const res = await setUserStatus(u.id, next);
    if (!res.ok) showNotice('err', res.error || 'Не удалось изменить статус');
    else showNotice('ok', next === 'blocked' ? `Пользователь «${u.login}» заблокирован` : `Доступ для «${u.login}» восстановлен`);
  };

  const onDelete = async (u: AppUser) => {
    const res = await deleteUser(u.id);
    setDeletingId(null);
    if (!res.ok) showNotice('err', res.error || 'Не удалось удалить пользователя');
    else showNotice('ok', `Пользователь «${u.login}» удалён`);
  };

  /** Выдать временный пароль и открыть письмо для отправки на почту. */
  const onIssueTempPassword = async (u: AppUser) => {
    setConfirmTempId(null);
    const res = await issueTempPassword(u.id);
    if (!res.ok || !res.tempPassword) {
      showNotice('err', res.error || 'Не удалось выдать временный пароль');
      return;
    }
    const updated = res.user ?? u;
    setMailUser({ user: updated, tempPassword: res.tempPassword });
    showNotice('ok', `Временный пароль для «${updated.login}» создан — отправьте его на почту`);
  };

  const onCancelReset = async (u: AppUser) => {
    const res = await cancelPasswordReset(u.id);
    if (!res.ok) showNotice('err', res.error || 'Не удалось отменить запрос');
    else showNotice('ok', `Запрос на восстановление от «${u.login}» отменён`);
  };

  const filters: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: 'Все', count: counts.all },
    { id: 'pending', label: 'Ожидают подтверждения', count: counts.pending },
    { id: 'approved', label: 'Доступ разрешён', count: counts.approved },
    { id: 'blocked', label: 'Заблокированы', count: counts.blocked },
    { id: 'reset', label: 'Запросили сброс пароля', count: counts.reset },
  ];

  return (
    <div className="space-y-4">
      {/* ===== Сводка ===== */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="text-lg font-semibold">Учётные записи</h2>
          </div>
          <span className="text-xs opacity-60">
            Вы вошли как <b>{currentUser?.fullName || currentUser?.login}</b>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="Всего" value={counts.all} />
          <Stat label="Ожидают подтверждения" value={counts.pending} accent="var(--warning)" />
          <Stat label="Доступ разрешён" value={counts.approved} accent="var(--success)" />
          <Stat label="Заблокированы" value={counts.blocked} accent="var(--danger)" />
          <Stat label="Забыли пароль" value={counts.reset} accent="var(--warning)" />
        </div>

        {counts.reset > 0 && (
          <p
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              background: 'color-mix(in srgb, var(--warning) 14%, transparent)',
              color: 'var(--warning)',
            }}
          >
            <KeyRound size={14} className="shrink-0" />
            Запросов на восстановление пароля: {counts.reset}. Выдайте временный пароль — он уйдёт пользователю на почту.
          </p>
        )}

        {counts.pending > 0 && (
          <p
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              background: 'color-mix(in srgb, var(--warning) 14%, transparent)',
              color: 'var(--warning)',
            }}
          >
            <AlertCircle size={14} className="shrink-0" />
            Новых заявок на регистрацию: {counts.pending}. Подтвердите доступ, чтобы пользователи могли войти.
          </p>
        )}
      </section>

      {notice && (
        <p
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
          style={{
            background: notice.type === 'ok'
              ? 'color-mix(in srgb, var(--success) 14%, transparent)'
              : 'color-mix(in srgb, var(--danger) 14%, transparent)',
            color: notice.type === 'ok' ? 'var(--success)' : 'var(--danger)',
          }}
          role="status"
        >
          {notice.type === 'ok' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" />}
          <span>{notice.text}</span>
        </p>
      )}

      {/* ===== Фильтры ===== */}
      <section className="card space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              className={
                'rounded-full px-3 py-1.5 text-xs font-medium transition-colors ' +
                (filter === f.id ? 'text-white' : 'opacity-70 hover:opacity-100')
              }
              style={
                filter === f.id
                  ? { background: 'var(--accent)' }
                  : { background: 'var(--bg)', border: '1px solid var(--border)' }
              }
              onClick={() => setFilter(f.id)}
            >
              {f.label} ({f.count})
            </button>
          ))}
        </div>

        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            className="input pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по ФИО, логину, почте, должности, отделу"
          />
        </div>
      </section>

      {/* ===== Список пользователей ===== */}
      {filtered.length === 0 ? (
        <div className="card flex flex-col items-center py-12 text-center">
          <UsersIcon size={40} className="mb-3 opacity-20" />
          <p className="text-sm opacity-60">
            {users.length === 0 ? 'Учётных записей пока нет' : 'По выбранным условиям пользователи не найдены'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((u) => (
            <UserCard
              key={u.id}
              user={u}
              departments={getUserDepartments(u).map((d) => d.name)}
              isSelf={u.id === currentUser?.id}
              isDev={isDev}
              deleting={deletingId === u.id}
              confirmTemp={confirmTempId === u.id}
              onApprove={() => onApprove(u)}
              onToggleBlock={() => onToggleBlock(u)}
              onEdit={() => setEditing(u)}
              onAskDelete={() => setDeletingId(u.id)}
              onCancelDelete={() => setDeletingId(null)}
              onConfirmDelete={() => onDelete(u)}
              onRequestTempPassword={() => setConfirmTempId(u.id)}
              onIssueTempPassword={() => onIssueTempPassword(u)}
              onCancelTempConfirm={() => setConfirmTempId(null)}
              onCancelReset={() => onCancelReset(u)}
              onShowMail={u.tempPasswordPlain ? () => setMailUser({ user: u, tempPassword: u.tempPasswordPlain! }) : undefined}
            />
          ))}
        </div>
      )}

      {mailUser && (
        <TempPasswordModal
          user={mailUser.user}
          tempPassword={mailUser.tempPassword}
          onClose={() => setMailUser(null)}
          onSent={(text) => showNotice('ok', text)}
          onError={(text) => showNotice('err', text)}
        />
      )}

      {editing && (
        <UserEditModal
          user={editing}
          isSelf={editing.id === currentUser?.id}
          departments={departments}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const res = await updateUser(editing.id, patch);
            if (!res.ok) return res;
            setEditing(null);
            showNotice('ok', `Данные пользователя «${editing.login}» сохранены`);
            return res;
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="rounded-lg px-3 py-2" style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}>
      <p className="text-[10px] uppercase tracking-wide opacity-60">{label}</p>
      <p className="mt-0.5 text-xl font-semibold" style={accent ? { color: accent } : undefined}>{value}</p>
    </div>
  );
}

function statusBadgeStyle(status: UserStatus): React.CSSProperties {
  switch (status) {
    case 'approved':
      return { background: 'color-mix(in srgb, var(--success) 18%, transparent)', color: 'var(--success)' };
    case 'pending':
      return { background: 'color-mix(in srgb, var(--warning) 18%, transparent)', color: 'var(--warning)' };
    case 'blocked':
      return { background: 'color-mix(in srgb, var(--danger) 18%, transparent)', color: 'var(--danger)' };
  }
}

function UserCard({
  user, departments, isSelf, isDev, deleting, confirmTemp,
  onApprove, onToggleBlock, onEdit, onAskDelete, onCancelDelete, onConfirmDelete,
  onRequestTempPassword, onIssueTempPassword, onCancelTempConfirm, onCancelReset, onShowMail,
}: {
  user: AppUser;
  /** Отделы пользователя: список может быть длинным — показывается свёрнутым. */
  departments: string[];
  isSelf: boolean;
  /** Управляющий — создатель: ему доступны все действия над учётками. */
  isDev: boolean;
  deleting: boolean;
  confirmTemp: boolean;
  onApprove: () => void;
  onToggleBlock: () => void;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onRequestTempPassword: () => void;
  onIssueTempPassword: () => void;
  onCancelTempConfirm: () => void;
  onCancelReset: () => void;
  onShowMail?: () => void;
}) {
  const roleLabel = USER_ROLE_LABELS[user.role as UserRole] ?? user.role;
  const statusLabel = USER_STATUS_LABELS[user.status as UserStatus] ?? user.status;
  // Обычный администратор не управляет учётками администраторов и создателя.
  const managed = isDev || user.role === 'user';

  return (
    <article className="card space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold">{user.fullName || user.login}</h3>
            <span
              className="badge"
              style={
                user.role === 'developer'
                  ? { background: 'color-mix(in srgb, #b03df0 22%, transparent)', color: '#c96bff', fontWeight: 700, letterSpacing: '0.02em' }
                  : user.role === 'admin'
                    ? { background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }
                    : { background: 'var(--bg)', color: 'var(--text-secondary)' }
              }
            >
              {roleLabel}
            </span>
            <span className="badge" style={statusBadgeStyle(user.status)}>{statusLabel}</span>
            {user.resetStatus === 'pending' && (
              <span
                className="badge"
                style={{ background: 'color-mix(in srgb, var(--warning) 18%, transparent)', color: 'var(--warning)' }}
              >
                <KeyRound size={11} className="mr-1" />
                Забыл пароль
              </span>
            )}
            {user.mustChangePassword && (
              <span
                className="badge"
                style={{ background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }}
              >
                Временный пароль выдан
              </span>
            )}
            {isSelf && (
              <span className="badge" style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}>Это вы</span>
            )}
          </div>
          <p className="mt-1 text-xs opacity-60">Логин: <span className="font-mono">{user.login}</span></p>
        </div>
      </header>

      <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <InfoRow icon={Mail} label="Почта" value={user.email || '—'} />
        <InfoRow icon={Briefcase} label="Должность" value={user.position || '—'} />
        <DepartmentsRow departments={departments} />
        <InfoRow label="Зарегистрирован" value={user.createdAt ? formatDateTime(user.createdAt) : '—'} />
        <InfoRow
          label="Подтверждён"
          value={user.approvedAt ? `${formatDateTime(user.approvedAt)}${user.approvedBy ? ' · ' + user.approvedBy : ''}` : '—'}
        />
      </dl>

      {deleting ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2"
          style={{ background: 'color-mix(in srgb, var(--danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 40%, transparent)' }}
        >
          <span className="text-xs">Удалить учётную запись «{user.login}»? Действие необратимо.</span>
          <div className="flex gap-2">
            <button className="btn-danger px-3 py-1.5 text-xs" onClick={onConfirmDelete}>
              <Trash2 size={13} />
              Удалить
            </button>
            <button className="btn-secondary px-3 py-1.5 text-xs" onClick={onCancelDelete}>Отмена</button>
          </div>
        </div>
      ) : (
        <footer className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          {user.status === 'pending' && (
            <button className="btn-primary px-3 py-1.5 text-xs" onClick={onApprove}>
              <UserCheck size={14} />
              Подтвердить доступ
            </button>
          )}
          {managed && !confirmTemp && (
            <button
              className="btn-primary px-3 py-1.5 text-xs"
              onClick={onRequestTempPassword}
              title="Сбросить пароль пользователя и выдать временный"
            >
              <KeyRound size={14} />
              {user.mustChangePassword ? 'Новый временный пароль' : 'Выдать временный пароль'}
            </button>
          )}
          {confirmTemp && (
            <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--warning, #f59e0b)', background: 'color-mix(in srgb, var(--warning, #f59e0b) 8%, transparent)' }}>
              <span className="text-xs" style={{ color: 'var(--warning, #f59e0b)' }}>
                Сбросить пароль для «{user.login}»? Текущий пароль будет заменён временным.
              </span>
              <button className="btn-primary px-3 py-1 text-xs" onClick={onIssueTempPassword}>
                Да, сбросить
              </button>
              <button className="btn-secondary px-3 py-1 text-xs" onClick={onCancelTempConfirm}>
                Отмена
              </button>
            </div>
          )}
          {user.mustChangePassword && onShowMail && (
            <button
              className="btn-secondary px-3 py-1.5 text-xs"
              onClick={onShowMail}
              title="Показать письмо с уже выданным временным паролем"
            >
              <Mail size={14} />
              Письмо с паролем
            </button>
          )}
          {user.resetStatus === 'pending' && !user.mustChangePassword && managed && (
            <button className="btn-secondary px-3 py-1.5 text-xs" onClick={onCancelReset}>
              <X size={14} />
              Отменить запрос
            </button>
          )}
          {!isSelf && managed && (
            <button className="btn-secondary px-3 py-1.5 text-xs" onClick={onToggleBlock}>
              {user.status === 'blocked' ? <UserCheck size={14} /> : <UserX size={14} />}
              {user.status === 'blocked' ? 'Разблокировать' : 'Заблокировать'}
            </button>
          )}
          {managed || isSelf ? (
            <button className="btn-secondary px-3 py-1.5 text-xs" onClick={onEdit}>
              <Pencil size={14} />
              Редактировать
            </button>
          ) : null}
          {!isSelf && managed && (
            <button className="btn-secondary px-3 py-1.5 text-xs" onClick={onAskDelete}>
              <Trash2 size={14} />
              Удалить
            </button>
          )}
          {!managed && !isSelf && (
            <span className="text-[11px] opacity-50">
              Только создатель может менять эту учётную запись
            </span>
          )}
        </footer>
      )}
    </article>
  );
}

/**
 * Отделы пользователя в карточке: список длинный, поэтому показываем первые
 * два названия со счётчиком «+N», а полный перечень раскрывается по клику.
 */
function DepartmentsRow({ departments }: { departments: string[] }) {
  const [open, setOpen] = useState(false);
  const many = departments.length > 2;
  const shown = open || !many ? departments : departments.slice(0, 2);

  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-[10px] uppercase tracking-wide opacity-50">
        <Building2 size={11} />
        Отдел{departments.length > 1 ? 'ы' : ''}
      </dt>
      <dd className="mt-0.5">
        {departments.length === 0 ? (
          <span>—</span>
        ) : (
          <>
            {shown.map((name) => (
              <span key={name} className="block break-words" title={name}>{name}</span>
            ))}
            {many && (
              <button
                type="button"
                className="mt-0.5 inline-flex items-center gap-1 text-[11px] underline"
                style={{ color: 'var(--accent)' }}
                onClick={() => setOpen((v) => !v)}
              >
                {open ? 'Свернуть' : `Показать все (${departments.length})`}
                <ChevronDown size={12} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
              </button>
            )}
          </>
        )}
      </dd>
    </div>
  );
}

function InfoRow({
  icon: Icon, label, value,
}: {
  icon?: typeof Mail;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-[10px] uppercase tracking-wide opacity-50">
        {Icon && <Icon size={11} />}
        {label}
      </dt>
      <dd className="mt-0.5 break-words" title={value}>{value}</dd>
    </div>
  );
}

/** Модалка редактирования учётной записи администратором. */
function UserEditModal({
  user, isSelf, departments, onClose, onSave,
}: {
  user: AppUser;
  isSelf: boolean;
  departments: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSave: (patch: UserPatch) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [login, setLogin] = useState(user.login);
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [position, setPosition] = useState(user.position);
  const [departmentIds, setDepartmentIds] = useState<string[]>(
    user.departmentIds && user.departmentIds.length
      ? user.departmentIds
      : user.departmentId
        ? [user.departmentId]
        : []
  );
  const [role, setRole] = useState<UserRole>(user.role);
  const [status, setStatus] = useState<UserStatus>(user.status);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Клик по подложке закрывает окно только если нажатие тоже было по ней:
  // иначе выделение текста в полях (отпустили мышь за краем окна) закрывало модалку.
  const backdropDown = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    setError('');

    const changingPassword = Boolean(password || password2);
    if (changingPassword) {
      if (!password) {
        setError('Введите новый пароль');
        return;
      }
      if (password.length < 6) {
        setError('Новый пароль должен быть не короче 6 символов');
        return;
      }
      if (password !== password2) {
        setError('Новый пароль и повтор не совпадают');
        return;
      }
    }

    setBusy(true);
    const selected = departments.filter((d) => departmentIds.includes(d.id));
    const res = await onSave({
      login,
      fullName,
      email,
      position,
      departmentIds: selected.map((d) => d.id),
      departmentNames: selected.map((d) => d.name),
      role,
      status,
      ...(changingPassword ? { password } : {}),
    });
    if (!res.ok) setError(res.error || 'Не удалось сохранить изменения');
    setBusy(false);
  };

  const toggleDept = (id: string) => {
    setDepartmentIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => { backdropDown.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && backdropDown.current) onClose(); }}
      role="presentation"
    >
      <div
        className="card flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={'Редактирование пользователя: ' + user.login}
      >
        <header className="flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          <div>
            <h2 className="text-base font-semibold">Редактирование учётной записи</h2>
            <p className="text-xs opacity-60">Логин: <span className="font-mono">{user.login}</span></p>
          </div>
          <button className="rounded-lg p-2 transition-colors hover:bg-white/10" onClick={onClose} title="Закрыть (Esc)">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3 pr-1">
          {error && (
            <p
              className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
              style={{ background: 'color-mix(in srgb, var(--danger) 14%, transparent)', color: 'var(--danger)' }}
              role="alert"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Логин *</span>
              <input className="input" value={login} onChange={(e) => setLogin(e.target.value)} />
            </label>
            <label className="block">
              <span className="label">Почта</span>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          </div>

          <label className="block">
            <span className="label">ФИО *</span>
            <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </label>

          <label className="block">
            <span className="label">Должность</span>
            <input className="input" value={position} onChange={(e) => setPosition(e.target.value)} />
          </label>

          <div
            className="space-y-2 rounded-lg p-3"
            style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="label mb-0">Отделы</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  className="btn-secondary px-2 py-1 text-[11px]"
                  onClick={() => setDepartmentIds(departments.map((d) => d.id))}
                >
                  Выбрать все
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2 py-1 text-[11px]"
                  onClick={() => setDepartmentIds([])}
                >
                  Снять все
                </button>
              </div>
            </div>

            <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
              {departments.length === 0 ? (
                <p className="text-xs opacity-60">
                  Список отделов пуст — сначала загрузите базу UDB (это делает администратор).
                </p>
              ) : (
                departments.map((d) => (
                  <label
                    key={d.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0"
                      checked={departmentIds.includes(d.id)}
                      onChange={() => toggleDept(d.id)}
                    />
                    <span className="min-w-0">{d.name}</span>
                  </label>
                ))
              )}
            </div>

            <p className="text-[11px] opacity-60">
              Можно выдать несколько отделов или не выбирать ни одного — тогда пользователь
              видит только технику, за которую он ответственный.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Роль</span>
              {user.role === 'developer' ? (
                <input className="input" value={USER_ROLE_LABELS.developer} disabled />
              ) : (
                <select
                  className="input"
                  value={role}
                  disabled={isSelf}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                >
                  <option value="user">{USER_ROLE_LABELS.user}</option>
                  <option value="admin">{USER_ROLE_LABELS.admin}</option>
                </select>
              )}
              {user.role === 'developer' ? (
                <span className="mt-1 block text-[11px] opacity-60">
                  Создатель может быть только один — эту роль нельзя снять или выдать другому.
                </span>
              ) : (
                <>
                  {isSelf && <span className="mt-1 block text-[11px] opacity-60">Свою роль изменить нельзя.</span>}
                  {!isSelf && (
                    <span className="mt-1 block text-[11px] opacity-60">
                      Роль «{USER_ROLE_LABELS.developer}» закреплена за учётной записью создателя и выдаётся только ей.
                    </span>
                  )}
                </>
              )}
            </label>
            <label className="block">
              <span className="label">Статус доступа</span>
              <select
                className="input"
                value={status}
                disabled={isSelf}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
              >
                <option value="pending">{USER_STATUS_LABELS.pending}</option>
                <option value="approved">{USER_STATUS_LABELS.approved}</option>
                <option value="blocked">{USER_STATUS_LABELS.blocked}</option>
              </select>
              {isSelf && <span className="mt-1 block text-[11px] opacity-60">Собственную учётную запись заблокировать нельзя.</span>}
            </label>
          </div>

          <div className="space-y-3 rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Смена пароля
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Новый пароль</span>
                <PasswordInput
                  icon={KeyRound}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Оставьте пустым, чтобы не менять"
                  autoComplete="new-password"
                />
              </label>
              <label className="block">
                <span className="label">Повтор нового пароля</span>
                <PasswordInput
                  icon={KeyRound}
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  placeholder="Повторите новый пароль"
                  autoComplete="new-password"
                />
              </label>
            </div>

            <span className="block text-[11px] opacity-60">
              Текущий пароль не требуется — он неизвестен администратору.
              Введите новый пароль дважды, чтобы случайно не изменить его. Минимум 6 символов, хранится в виде хэша.
            </span>
          </div>
        </div>

        <footer className="flex justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button className="btn-secondary" onClick={onClose}>Отмена</button>
          <button className="btn-primary" onClick={save} disabled={busy}>
            <Save size={15} />
            {busy ? 'Сохранение...' : 'Сохранить'}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Модалка с временным паролем: отправка письма на почту пользователя. */
function TempPasswordModal({
  user, tempPassword, onClose, onSent, onError,
}: {
  user: AppUser;
  tempPassword: string;
  onClose: () => void;
  onSent: (text: string) => void;
  onError: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  // Клик по подложке закрывает окно только если нажатие тоже было по ней:
  // иначе выделение текста в полях закрывало модалку.
  const backdropDown = useRef(false);

  const mail: MailMessage = useMemo(
    () => buildResetMail(user, tempPassword),
    [user, tempPassword]
  );
  const smtpReady = canSendMail();
  const smtpConfigured = isSmtpConfigured(getSmtpSettings());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async () => {
    setStatus(null);
    if (!smtpReady) {
      setStatus({
        type: 'err',
        text: smtpConfigured
          ? 'Автоотправка доступна только в установленном приложении'
          : 'SMTP-сервер не настроен: Настройки → Почта (SMTP). Пока отправьте письмо вручную.',
      });
      return;
    }
    setBusy(true);
    const res = await sendMailViaApp(mail);
    setBusy(false);
    if (res.ok) {
      setStatus({ type: 'ok', text: `Письмо отправлено на ${user.email}` });
      onSent(`Временный пароль отправлен на ${user.email}`);
    } else {
      setStatus({ type: 'err', text: res.error || 'Не удалось отправить письмо' });
      onError(res.error || 'Не удалось отправить письмо');
    }
  };

  const copyPassword = async () => {
    const ok = await copyText(tempPassword);
    setStatus(
      ok
        ? { type: 'info', text: 'Временный пароль скопирован в буфер обмена' }
        : { type: 'err', text: 'Не удалось скопировать пароль' }
    );
  };

  const copyLetter = async () => {
    const ok = await copyText(`Кому: ${mail.to}\nТема: ${mail.subject}\n\n${mail.text}`);
    setStatus(
      ok
        ? { type: 'info', text: 'Текст письма скопирован в буфер обмена' }
        : { type: 'err', text: 'Не удалось скопировать письмо' }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onMouseDown={(e) => { backdropDown.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && backdropDown.current) onClose(); }}
    >
      <div className="card my-8 w-full max-w-xl space-y-4">
        <header className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <MailCheck size={18} style={{ color: 'var(--accent)' }} className="mt-0.5" />
            <div>
              <h3 className="text-base font-semibold">Временный пароль</h3>
              <p className="text-xs opacity-60">
                {user.fullName || user.login} · <span className="font-mono">{user.login}</span>
              </p>
            </div>
          </div>
          <button className="btn-secondary px-2 py-1" onClick={onClose} title="Закрыть">
            <X size={15} />
          </button>
        </header>

        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2"
          style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
        >
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide opacity-50">Временный пароль</p>
            <p className="mt-0.5 select-all font-mono text-lg tracking-wider">{tempPassword}</p>
          </div>
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={copyPassword}>
            <Copy size={13} />
            Скопировать
          </button>
        </div>

        <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-[10px] uppercase tracking-wide opacity-50">Почта получателя</dt>
            <dd className="mt-0.5 break-all">{user.email || '— не указана —'}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[10px] uppercase tracking-wide opacity-50">Тема письма</dt>
            <dd className="mt-0.5 break-words">{mail.subject}</dd>
          </div>
        </dl>

        <div>
          <p className="label">Текст письма</p>
          <pre
            className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg p-3 text-[11px] leading-relaxed"
            style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
          >{mail.text}</pre>
        </div>

        <p
          className="flex items-start gap-2 rounded-lg px-3 py-2 text-[11px]"
          style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
        >
          <ShieldCheck size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>
            Пользователь войдёт по временному паролю, и приложение сразу попросит задать постоянный
            (текущий временный → новый → повтор). {smtpConfigured
              ? 'SMTP настроен — письмо можно отправить прямо из приложения.'
              : 'SMTP не настроен: отправьте письмо вручную через «Открыть почтовый клиент» или скопируйте текст.'}
          </span>
        </p>

        {status && (
          <p
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              background:
                status.type === 'ok'
                  ? 'color-mix(in srgb, var(--success) 14%, transparent)'
                  : status.type === 'err'
                    ? 'color-mix(in srgb, var(--danger) 14%, transparent)'
                    : 'var(--bg)',
              color:
                status.type === 'ok'
                  ? 'var(--success)'
                  : status.type === 'err'
                    ? 'var(--danger)'
                    : 'var(--text-secondary)',
            }}
            role="status"
          >
            {status.type === 'ok' ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              : status.type === 'err' ? <AlertCircle size={14} className="mt-0.5 shrink-0" />
                : <Info size={14} className="mt-0.5 shrink-0" />}
            <span>{status.text}</span>
          </p>
        )}

        <footer className="flex flex-wrap justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={copyLetter}>
            <Copy size={13} />
            Скопировать письмо
          </button>
          <button
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => openExternalLink(buildMailtoUrl(mail))}
            disabled={!user.email}
            title={user.email ? 'Открыть почтовый клиент с готовым письмом' : 'У пользователя не указана почта'}
          >
            <Mail size={13} />
            Открыть почтовый клиент
          </button>
          <button className="btn-primary px-3 py-1.5 text-xs" onClick={send} disabled={busy || !user.email}>
            <Send size={13} />
            {busy ? 'Отправка...' : 'Отправить на почту'}
          </button>
        </footer>
      </div>
    </div>
  );
}
