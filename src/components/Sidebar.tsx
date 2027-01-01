import { Monitor, FileText, Settings as SettingsIcon, ShieldCheck, Calendar, Building2, Bell, MessageSquare, ClipboardList } from 'lucide-react';
import { useStore, type ViewerPage } from '@/store/useStore';
import { cn } from '@/lib/utils';
import { APP_NAME, APP_AUTHOR, canAdminister } from '@/types';

const items: Array<{ id: ViewerPage; label: string; icon: typeof Monitor }> = [
  { id: 'equipment', label: 'Оборудование', icon: Monitor },
  { id: 'writtenReport', label: 'Письменный отчёт', icon: FileText },
];

const scheduleItems: Array<{ id: ViewerPage; label: string; icon: typeof Calendar }> = [
  { id: 'schedule', label: 'Расписание', icon: Calendar },
  { id: 'rooms', label: 'Помещения', icon: Building2 },
];

/** Название приложения в шапке: текстовый знак. */
function Brand() {
  return (
    <div className="px-1">
      <span className="brand text-lg">
        <span className="brand__it">IT</span>
        <span className="brand__store">BASE</span>
        <span className="brand__niiuro">NIIURO</span>
      </span>
      <p className="mt-0.5 text-[10px] uppercase tracking-wider text-white/40">Оргтехника и бронирование залов</p>
    </div>
  );
}

export default function Sidebar() {
  const { page, setPage, currentUser, users, notifications, editRequests, tasks, getUserDepartments } = useStore();
  const isAdmin = canAdminister(currentUser);
  const pending = users.filter((u) => u.status === 'pending').length;
  const resetRequests = users.filter((u) => u.resetStatus === 'pending').length;
  const adminBadge = pending + resetRequests;
  const department = getUserDepartments(currentUser).map((d) => d.name).join(', ');

  return (
    <div className="flex h-full flex-col py-4">
      <div className="mb-5 px-4">
        <Brand />
      </div>

      <nav className="flex-1 px-2">
        <ul className="space-y-1">
          {items.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={page === item.id}
              onClick={() => setPage(item.id)}
            />
          ))}
        </ul>

        <p className="mb-1 mt-5 px-3 text-[10px] font-semibold uppercase tracking-wider text-white/35">
          Расписание
        </p>
        <ul className="space-y-1">
          {scheduleItems.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={page === item.id}
              onClick={() => setPage(item.id)}
            />
          ))}
        </ul>

        {isAdmin && (
          <>
            <p className="mb-1 mt-5 px-3 text-[10px] font-semibold uppercase tracking-wider text-white/35">
              Администрирование
            </p>
            <ul className="space-y-1">
              <NavButton
                item={{ id: 'notifications', label: 'Уведомления', icon: Bell }}
                active={page === 'notifications'}
                onClick={() => setPage('notifications')}
                badge={adminBadge + (notifications.filter((n) => n.kind === 'booking-created' && !n.acknowledgedAt).length)}
              />
              <NavButton
                item={{ id: 'requests', label: 'Заявки', icon: ClipboardList }}
                active={page === 'requests'}
                onClick={() => setPage('requests')}
                badge={editRequests.filter((r) => r.status === 'pending').length}
              />
              <NavButton
                item={{ id: 'tasks', label: 'Задачи', icon: ClipboardList }}
                active={page === 'tasks'}
                onClick={() => setPage('tasks')}
                badge={tasks.filter((t) => t.status === 'open').length}
              />
              <NavButton
                item={{ id: 'admin', label: 'Админ-панель', icon: ShieldCheck }}
                active={page === 'admin'}
                onClick={() => setPage('admin')}
              />
            </ul>
          </>
        )}

        <p className="mb-1 mt-5 px-3 text-[10px] font-semibold uppercase tracking-wider text-white/35">
          Сервис
        </p>
        <ul className="space-y-1">
          <NavButton
            item={{ id: 'support', label: 'Поддержка', icon: MessageSquare }}
            active={page === 'support'}
            onClick={() => setPage('support')}
          />
          <NavButton
            item={{ id: 'settings', label: 'Настройки', icon: SettingsIcon }}
            active={page === 'settings'}
            onClick={() => setPage('settings')}
          />
        </ul>
      </nav>

      <div className="mt-4 border-t border-white/10 px-4 pt-3">
        {currentUser && (
          <div className="mb-3">
            <p className="truncate text-xs font-medium text-white/80" title={currentUser.fullName}>
              {currentUser.fullName}
            </p>
            <p className="truncate text-[11px] text-white/40" title={[currentUser.position, department].filter(Boolean).join(' · ')}>
              {[currentUser.position, department].filter(Boolean).join(' · ') || currentUser.login}
            </p>
          </div>
        )}
        <p className="text-xs text-white/40">{APP_NAME} · v1.0</p>
        <p className="mt-1 text-[11px] text-white/25">Информационный портал оргтехники и бронирование залов</p>
        <p className="mt-2 text-[11px] text-white/35">© {APP_AUTHOR}</p>
      </div>
    </div>
  );
}

function NavButton({
  item,
  active,
  onClick,
  badge,
}: {
  item: { id: ViewerPage; label: string; icon: typeof Monitor };
  active: boolean;
  onClick: () => void;
  badge?: number;
}) {
  const Icon = item.icon;
  return (
    <li>
      <button
        className={cn(
          'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
          active
            ? 'bg-white/15 text-white'
            : 'text-white/60 hover:bg-white/5 hover:text-white/90'
        )}
        onClick={onClick}
      >
        <Icon size={18} />
        <span className="flex-1 text-left">{item.label}</span>
        {Boolean(badge) && (
          <span
            className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ background: 'var(--warning)', color: '#0b1626' }}
            title="Ожидают подтверждения"
          >
            {badge}
          </span>
        )}
      </button>
    </li>
  );
}