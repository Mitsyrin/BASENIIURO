import { useMemo, useRef, useState } from 'react';
import {
  Calendar, Check, ClipboardList, Clock, Inbox, MapPin, Pencil, Plus,
  RefreshCw, Trash2, X,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import { alertBox, confirmBox } from '@/components/ConfirmDialog';
import {
  canAdminister,
  TASK_PRIORITY_LABELS, TASK_PRIORITY_COLORS, TASK_STATUS_LABELS,
  type Task, type TaskPriority, type TaskStatus,
} from '@/types';

/** Фильтр списка задач. */
type TaskFilter = 'all' | TaskStatus | 'overdue';

/**
 * Страница «Задачи» для администрации: заметки-задачи с отделом, местом
 * расположения (кабинет), описанием, приоритетом, сроком и статусом.
 */
export default function Tasks() {
  const { currentUser, departments, tasks, loadTasks, addTask, updateTask, deleteTask, completeTask } = useStore();
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  // Задача, открытая для редактирования (или null — новая).
  const [editing, setEditing] = useState<Task | null>(null);
  const [showForm, setShowForm] = useState(false);

  const isAdmin = canAdminister(currentUser);

  const visible = useMemo(() => {
    const now = new Date().toISOString().slice(0, 10);
    if (filter === 'all') return tasks;
    if (filter === 'overdue') {
      return tasks.filter((t) => t.dueDate && t.dueDate < now && t.status !== 'done');
    }
    return tasks.filter((t) => t.status === filter);
  }, [tasks, filter]);

  const counts = useMemo(() => {
    const now = new Date().toISOString().slice(0, 10);
    const acc: Record<string, number> = { open: 0, inProgress: 0, done: 0, overdue: 0 };
    for (const t of tasks) {
      acc[t.status] = (acc[t.status] ?? 0) + 1;
      if (t.dueDate && t.dueDate < now && t.status !== 'done') acc.overdue = (acc.overdue ?? 0) + 1;
    }
    return acc;
  }, [tasks]);

  const openCreate = () => {
    setEditing(null);
    setShowForm(true);
  };

  const openEdit = (task: Task) => {
    setEditing(task);
    setShowForm(true);
  };

  const saveTask = async (data: Omit<Task, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'status'>, id?: string) => {
    if (id) {
      const res = await updateTask(id, data);
      if (!res.ok) await alertBox({ title: 'Не удалось обновить задачу', message: res.error ?? 'Неизвестная ошибка' });
    } else {
      const res = await addTask(data);
      if (!res.ok) await alertBox({ title: 'Не удалось создать задачу', message: res.error ?? 'Неизвестная ошибка' });
    }
    setShowForm(false);
    setEditing(null);
  };

  const removeTask = async (task: Task) => {
    const ok = await confirmBox({
      title: 'Удалить задачу?',
      message: `Задача «${task.description.slice(0, 60)}${task.description.length > 60 ? '…' : ''}» будет удалена безвозвратно.`,
      confirmText: 'Удалить',
    });
    if (!ok) return;
    setBusyId(task.id);
    try {
      const res = await deleteTask(task.id);
      if (!res.ok) await alertBox({ title: 'Не удалось удалить задачу', message: res.error ?? 'Неизвестная ошибка' });
    } finally {
      setBusyId(null);
    }
  };

  const markDone = async (task: Task) => {
    setBusyId(task.id);
    try {
      const res = await completeTask(task.id);
      if (!res.ok) await alertBox({ title: 'Не удалось отметить задачу', message: res.error ?? 'Неизвестная ошибка' });
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <ClipboardList size={48} style={{ color: 'var(--text-secondary)' }} />
        <p className="text-sm opacity-60">Доступ только для администрации</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ClipboardList size={22} style={{ color: 'var(--accent)' }} />
            Задачи
          </h1>
          <p className="mt-1 text-sm opacity-60">
            Заметки и задачи администратора: отдел, кабинет, приоритет, срок.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className="btn-secondary flex items-center gap-2 px-3 py-1.5 text-sm"
            onClick={() => void loadTasks()}
            title="Обновить список"
          >
            <RefreshCw size={15} />
            Обновить
          </button>
          <button className="btn-primary flex items-center gap-2 px-3 py-1.5 text-sm" onClick={openCreate}>
            <Plus size={15} />
            Новая задача
          </button>
        </div>
      </header>

      {/* Фильтр по статусу */}
      <nav className="flex flex-wrap gap-2">
        {([
          ['open', `Открытые (${counts.open ?? 0})`],
          ['inProgress', `В работе (${counts.inProgress ?? 0})`],
          ['done', `Выполненные (${counts.done ?? 0})`],
          ['overdue', `Просроченные (${counts.overdue ?? 0})`],
          ['all', `Все (${tasks.length})`],
        ] as Array<[TaskFilter, string]>).map(([id, label]) => (
          <button
            key={id}
            className={`btn px-3 py-1.5 text-sm ${filter === id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {visible.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-12 text-center">
          <Inbox size={40} className="opacity-30" />
          <p className="text-sm opacity-60">Задач в этой категории нет.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              busy={busyId === task.id}
              onEdit={() => openEdit(task)}
              onDelete={() => removeTask(task)}
              onComplete={() => markDone(task)}
            />
          ))}
        </div>
      )}

      {showForm && (
        <TaskFormModal
          task={editing}
          departments={departments}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSubmit={saveTask}
        />
      )}
    </div>
  );
}

/** Карточка задачи в списке. */
function TaskCard({
  task,
  busy,
  onEdit,
  onDelete,
  onComplete,
}: {
  task: Task;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onComplete: () => void;
}) {
  const done = task.status === 'done';
  const now = new Date().toISOString().slice(0, 10);
  const overdue = task.dueDate && task.dueDate < now && !done;

  return (
    <article
      className="card space-y-3"
      style={done ? { opacity: 0.65 } : undefined}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: TASK_PRIORITY_COLORS[task.priority] }}
              title={TASK_PRIORITY_LABELS[task.priority]}
            />
            <p className={`text-sm font-semibold ${done ? 'line-through' : ''}`}>{task.description}</p>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs opacity-60">
            {task.departmentName && (
              <span className="flex items-center gap-1">
                <ClipboardList size={12} />
                {task.departmentName}
              </span>
            )}
            {task.location && (
              <span className="flex items-center gap-1">
                <MapPin size={12} />
                {task.location}
              </span>
            )}
            {task.dueDate && (
              <span className="flex items-center gap-1" style={overdue ? { color: 'var(--danger)' } : undefined}>
                <Calendar size={12} />
                {overdue ? 'Просрочено: ' : 'Срок: '}
                {new Date(task.dueDate + 'T00:00:00').toLocaleDateString('ru-RU')}
              </span>
            )}
          </div>
        </div>
        <span
          className="badge flex shrink-0 items-center gap-1"
          style={{
            background: `color-mix(in srgb, ${TASK_PRIORITY_COLORS[task.priority]} 18%, transparent)`,
            color: TASK_PRIORITY_COLORS[task.priority],
          }}
        >
          {TASK_PRIORITY_LABELS[task.priority]}
        </span>
      </header>

      {task.notes && (
        <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Примечания</p>
          <p className="mt-1 text-sm">{task.notes}</p>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-3 text-xs opacity-50">
          <span className="flex items-center gap-1">
            <Clock size={12} />
            {new Date(task.createdAt).toLocaleDateString('ru-RU')}
          </span>
          {done && task.completedAt && (
            <span className="flex items-center gap-1" style={{ color: 'var(--success)' }}>
              <Check size={12} />
              Выполнена {new Date(task.completedAt).toLocaleDateString('ru-RU')}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {!done && (
            <>
              <button
                className="btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
                disabled={busy}
                onClick={onEdit}
                title="Редактировать"
              >
                <Pencil size={13} />
                Изменить
              </button>
              <button
                className="btn-primary flex items-center gap-1 px-2 py-1 text-xs"
                disabled={busy}
                onClick={onComplete}
                title="Отметить выполненной"
              >
                <Check size={13} />
                Выполнено
              </button>
            </>
          )}
          <button
            className="btn-danger flex items-center gap-1 px-2 py-1 text-xs"
            disabled={busy}
            onClick={onDelete}
            title="Удалить задачу"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </footer>
    </article>
  );
}

/** Форма создания / редактирования задачи. */
function TaskFormModal({
  task,
  departments,
  onClose,
  onSubmit,
}: {
  task: Task | null;
  departments: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSubmit: (data: Omit<Task, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'status'>, id?: string) => void;
}) {
  const [description, setDescription] = useState(task?.description ?? '');
  const [departmentId, setDepartmentId] = useState(task?.departmentId ?? '');
  const [location, setLocation] = useState(task?.location ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'normal');
  const [startDate, setStartDate] = useState(task?.startDate ?? '');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'open');
  const [error, setError] = useState('');
  const backdropDown = useRef(false);

  const submit = () => {
    if (!description.trim()) {
      setError('Укажите, что нужно сделать.');
      return;
    }
    const dept = departments.find((d) => d.id === departmentId);
    onSubmit({
      description: description.trim(),
      departmentId: departmentId || undefined,
      departmentName: dept?.name,
      location: location.trim(),
      priority,
      startDate: startDate || undefined,
      dueDate: dueDate || undefined,
      notes: notes.trim() || undefined,
    }, task?.id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => { backdropDown.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && backdropDown.current) onClose(); }}
      role="presentation"
    >
      <div
        className="w-full max-w-lg rounded-xl p-6 shadow-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        role="dialog"
        aria-modal="true"
        aria-label={task ? 'Редактирование задачи' : 'Новая задача'}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold">{task ? 'Редактировать задачу' : 'Новая задача'}</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" title="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Что нужно сделать *</span>
            <textarea
              className="input min-h-[70px]"
              placeholder="Например: заменить компьютер в кабинете 25"
              value={description}
              onChange={(e) => { setDescription(e.target.value); setError(''); }}
              autoFocus
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Отдел</span>
              <select
                className="input"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">— Не выбран —</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Место (кабинет)</span>
              <input
                className="input"
                placeholder="Например: кабинет 25"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Приоритет</span>
              <select
                className="input"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {(Object.entries(TASK_PRIORITY_LABELS) as Array<[TaskPriority, string]>).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>

            {task && (
              <label className="block">
                <span className="mb-1 block text-xs opacity-60">Статус</span>
                <select
                  className="input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                >
                  {(Object.entries(TASK_STATUS_LABELS) as Array<[TaskStatus, string]>).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Дата начала</span>
              <input
                className="input"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Срок (до)</span>
              <input
                className="input"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Примечания</span>
            <textarea
              className="input min-h-[60px]"
              placeholder="Дополнительная информация"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          {error && (
            <div
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                borderColor: 'var(--danger)',
                background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
                color: 'var(--danger)',
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Отмена</button>
          <button className="btn-primary" onClick={submit}>
            {task ? 'Сохранить' : 'Создать задачу'}
          </button>
        </div>
      </div>
    </div>
  );
}