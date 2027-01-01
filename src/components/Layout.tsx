import { LogOut } from 'lucide-react';
import { useStore } from '@/store/useStore';
import Sidebar from './Sidebar';
import LastSyncBadge from './LastSyncBadge';
import NotificationsBell from './NotificationsBell';
import { ConfirmDialogHost } from './ConfirmDialog';
import EquipmentList from '@/pages/EquipmentList';
import WrittenReport from '@/pages/WrittenReport';
import Schedule from '@/pages/Schedule';
import Rooms from '@/pages/Rooms';
import Settings from '@/pages/Settings';
import AdminPanel from '@/pages/AdminPanel';
import Notifications from '@/pages/Notifications';
import Support from '@/pages/Support';
import Requests from '@/pages/Requests';
import Tasks from '@/pages/Tasks';
import { USER_ROLE_LABELS, canAdminister } from '@/types';

const pageTitles: Record<string, string> = {
  equipment: 'Оборудование',
  writtenReport: 'Письменный отчёт',
  schedule: 'Расписание',
  rooms: 'Помещения',
  admin: 'Админ-панель',
  notifications: 'Уведомления',
  support: 'Поддержка',
  requests: 'Заявки',
  tasks: 'Задачи',
  settings: 'Настройки',
};

export default function Layout() {
  const { page, theme, toggleTheme, currentUser, getUserDepartments, logout } = useStore();
  const title = pageTitles[page] ?? '';
  const isAdmin = canAdminister(currentUser);
  const department = getUserDepartments(currentUser).map((d) => d.name).join(', ');
  // В шапке длинный список отделов не помещается: показываем первый и «+N»,
  // полный перечень остаётся в подсказке при наведении.
  const departments = getUserDepartments(currentUser);
  const departmentShort = departments.length > 1
    ? `${departments[0].name} +${departments.length - 1}`
    : department;

  const renderPage = () => {
    switch (page) {
      case 'equipment': return <EquipmentList />;
      case 'writtenReport': return <WrittenReport />;
      case 'schedule': return <Schedule />;
      case 'rooms': return <Rooms />;
      case 'admin': return isAdmin ? <AdminPanel /> : <EquipmentList />;
      case 'notifications': return isAdmin ? <Notifications /> : <EquipmentList />;
      case 'support': return <Support />;
      case 'requests': return isAdmin ? <Requests /> : <Support />;
      case 'tasks': return isAdmin ? <Tasks /> : <EquipmentList />;
      case 'settings': return <Settings />;
    }
  };

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="flex w-64 flex-col" style={{ background: 'var(--navy)' }}>
        <Sidebar />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-14 items-center justify-between gap-3 border-b px-4 lg:px-6"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <span className="shrink-0 text-sm font-medium">{title}</span>
          <div className="flex min-w-0 items-center gap-2 lg:gap-3">
            {(page === 'equipment' || page === 'writtenReport') && (
              <span
                className="hidden rounded-md px-2 py-1 text-[11px] sm:inline"
                style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
                title="Данные загружаются из .udb, редактирование недоступно"
              >
                Только чтение
              </span>
            )}

            <LastSyncBadge />

            {currentUser && (
              <div className="flex min-w-0 items-center gap-2">
                <div className="hidden min-w-0 max-w-[180px] text-right leading-tight md:block lg:max-w-[240px]">
                  <p className="truncate text-xs font-medium" title={currentUser.fullName}>{currentUser.fullName}</p>
                  <p
                    className="truncate text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                    title={[currentUser.position, department].filter(Boolean).join(' · ')}
                  >
                    {[currentUser.position, departmentShort].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                <span
                  className="hidden shrink-0 rounded-md px-2 py-1 text-[11px] font-medium sm:inline"
                  style={
                    currentUser?.role === 'developer'
                      ? { background: 'color-mix(in srgb, #b03df0 24%, transparent)', color: '#c96bff', fontWeight: 700, letterSpacing: '0.02em' }
                      : isAdmin
                        ? { background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }
                        : { background: 'var(--bg)', color: 'var(--text-secondary)' }
                  }
                  title={USER_ROLE_LABELS[currentUser.role]}
                >
                  {USER_ROLE_LABELS[currentUser.role]}
                </span>
              </div>
            )}

            <NotificationsBell />

            <button
              className="rounded-lg p-2 transition-colors hover:bg-opacity-10"
              style={{ color: 'var(--text-secondary)' }}
              onClick={toggleTheme}
              title="Сменить тему"
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>

            <button
              className="rounded-lg p-2 transition-colors hover:bg-white/10"
              style={{ color: 'var(--text-secondary)' }}
              onClick={logout}
              title="Выйти из учётной записи"
              aria-label="Выйти из учётной записи"
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-6 fade-in">{renderPage()}</main>
      </div>

      <ConfirmDialogHost />
    </div>
  );
}
