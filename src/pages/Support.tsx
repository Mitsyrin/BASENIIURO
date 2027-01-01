import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Send, Plus, X, Search, Check, AlertCircle, RefreshCw, Trash2 } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { confirmBox, alertBox } from '@/components/ConfirmDialog';
import EquipmentCardModal from '@/components/EquipmentCardModal';
import type { EditRequest, EditRequestStatus, Printer } from '@/types';

/** Оформление статуса заявки. */
const STATUS_META: Record<EditRequestStatus, { label: string; color: string; icon: typeof AlertCircle }> = {
  pending: { label: 'Ожидает рассмотрения', color: 'var(--warning)', icon: AlertCircle },
  inProgress: { label: 'В работе', color: 'var(--accent)', icon: RefreshCw },
  approved: { label: 'Исполнено', color: 'var(--success)', icon: Check },
  rejected: { label: 'Отклонено', color: 'var(--danger)', icon: X },
};

/**
 * Страница «Поддержка»: чат с администрацией + заявки на редактирование данных об оборудовании.
 */
export default function Support() {
  const {
    currentUser, printers, getUserDepartments, editRequests, loadEditRequests, createEditRequest, deleteEditRequest,
    supportDraftPrinterId, setSupportDraftPrinterId,
  } = useStore();

  const [activeTab, setActiveTab] = useState<'requests' | 'new'>('requests');
  const [loading, setLoading] = useState(false);

  // Загрузка заявок пользователя
  useEffect(() => {
    if (!currentUser) return;
    void loadEditRequests();
  }, [currentUser, loadEditRequests]);

  const requests = useMemo(
    () => (currentUser ? editRequests.filter((r) => r.userId === currentUser.id) : []),
    [editRequests, currentUser]
  );

  // Форма новой заявки
  const [selectedPrinters, setSelectedPrinters] = useState<Printer[]>([]);
  const [changes, setChanges] = useState('');
  const [reason, setReason] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  // Карточка техники, открытая по клику на позицию в заявке.
  const [viewPrinter, setViewPrinter] = useState<Printer | null>(null);

  const openPrinterCard = (printerId: string) => {
    const p = printers.find((x) => x.id === printerId);
    if (p) setViewPrinter(p);
  };

  // Переход «Сообщить о неточности» из карточки оборудования: подставляем
  // эту технику в форму новой заявки и сразу открываем её.
  useEffect(() => {
    if (!supportDraftPrinterId) return;
    const printer = printers.find((p) => p.id === supportDraftPrinterId);
    setSupportDraftPrinterId(null);
    if (!printer) return;
    setSelectedPrinters((prev) => (prev.some((p) => p.id === printer.id) ? prev : [...prev, printer]));
    setActiveTab('new');
  }, [supportDraftPrinterId, printers, setSupportDraftPrinterId]);

  // Поиск техники по отделам пользователя
  const userDepartments = useMemo(() => {
    if (!currentUser) return [];
    return getUserDepartments(currentUser).map((d) => d.id);
  }, [currentUser, getUserDepartments]);

  const filteredPrinters = useMemo(() => {
    if (!searchQuery.trim()) return printers.slice(0, 50);
    const q = searchQuery.toLowerCase();
    return printers.filter((p) => {
      const inDept = userDepartments.length === 0 || userDepartments.includes(p.departmentId ?? '');
      if (!inDept) return false;
      return (
        p.name.toLowerCase().includes(q) ||
        p.inventoryNumber?.toLowerCase().includes(q) ||
        p.serial?.toLowerCase().includes(q)
      );
    }).slice(0, 50);
  }, [printers, searchQuery, userDepartments]);

  const addPrinter = (printer: Printer) => {
    if (selectedPrinters.some((p) => p.id === printer.id)) return;
    setSelectedPrinters([...selectedPrinters, printer]);
    setSearchQuery('');
    setShowSearch(false);
  };

  const removePrinter = (id: string) => {
    setSelectedPrinters(selectedPrinters.filter((p) => p.id !== id));
  };

  const submitRequest = async () => {
    if (!currentUser) return;
    // Технику выбирать необязательно: заявка может быть просто текстом
    // («нужен картридж», «не работает сеть в кабинете» и т.п.).
    if (!changes.trim()) {
      await alertBox({ title: 'Опишите заявку', message: 'Напишите, что нужно сделать или что требуется.' });
      return;
    }

    const ok = await confirmBox({
      title: 'Отправить заявку?',
      message:
        'Заявка будет отправлена администрации. ' +
        'Они рассмотрят её и примут меры. ' +
        'Вы получите уведомление о результате.',
      confirmText: 'Отправить',
    });
    if (!ok) return;

    setLoading(true);
    try {
      const res = await createEditRequest({
        printers: selectedPrinters.map((p) => ({
          id: p.id,
          name: p.name,
          modelName: p.modelId,
        })),
        changes: changes.trim(),
        reason: reason.trim(),
      });
      if (!res.ok) {
        await alertBox({ title: 'Не удалось отправить заявку', message: res.error ?? 'Неизвестная ошибка' });
        return;
      }
      setSelectedPrinters([]);
      setChanges('');
      setReason('');
      setActiveTab('requests');
      await alertBox({
        title: 'Заявка отправлена',
        message: `Заявка ${res.number} отправлена администрации. Ожидайте решения.`,
      });
    } finally {
      setLoading(false);
    }
  };

  /** Удалить свою заявку, если она ещё не обработана. */
  const removeRequest = async (request: EditRequest) => {
    const ok = await confirmBox({
      title: 'Удалить заявку?',
      message: `Заявка ${request.number} будет удалена. Если она уже не актуальна — это нормальное действие.`,
      confirmText: 'Удалить',
    });
    if (!ok) return;
    const res = await deleteEditRequest(request.id);
    if (!res.ok) {
      await alertBox({ title: 'Не удалось удалить заявку', message: res.error ?? 'Неизвестная ошибка' });
    }
  };

  if (!currentUser) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <MessageSquare size={22} style={{ color: 'var(--accent)' }} />
          Поддержка
        </h1>
        <p className="mt-1 text-sm opacity-60">
          Обратная связь с администрацией: заявки на редактирование данных об оборудовании и другие обращения.
        </p>
      </header>

      {/* Вкладки */}
      <nav className="flex gap-2">
        <button
          className={`btn px-4 py-2 text-sm ${activeTab === 'requests' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('requests')}
        >
          Мои заявки ({requests.length})
        </button>
        <button
          className={`btn px-4 py-2 text-sm ${activeTab === 'new' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('new')}
        >
          Новая заявка
        </button>
      </nav>

      {/* Список заявок */}
      {activeTab === 'requests' && (
        <section className="space-y-3">
          {loading ? (
            <p className="text-sm opacity-60">Загрузка...</p>
          ) : requests.length === 0 ? (
            <div className="card p-6 text-center">
              <p className="text-sm opacity-60">У вас пока нет заявок.</p>
              <button className="btn-primary mt-3" onClick={() => setActiveTab('new')}>
                Создать первую заявку
              </button>
            </div>
          ) : (
            requests.map((req) => (
              <RequestCard key={req.id} request={req} onDelete={() => removeRequest(req)} onOpenPrinter={openPrinterCard} />
            ))
          )}
        </section>
      )}

      {/* Форма новой заявки */}
      {activeTab === 'new' && (
        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Новая заявка</h2>

          {/* Выбранная техника (необязательно) */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Техника <span className="font-normal opacity-60">(необязательно)</span>
            </label>
            {selectedPrinters.length === 0 ? (
              <p className="text-sm opacity-60">
                Техника не выбрана — заявка будет общим обращением. Можно добавить технику или просто
                описать, что нужно.
              </p>
            ) : (
              <ul className="space-y-2">
                {selectedPrinters.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="text-xs opacity-60">
                        Инв. №: {p.inventoryNumber || '—'} · Серийный №: {p.serial || '—'}
                      </p>
                    </div>
                    <button
                      className="shrink-0 rounded-lg p-1.5 transition-colors hover:bg-white/10"
                      onClick={() => removePrinter(p.id)}
                      title="Удалить"
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              className="btn-secondary mt-2 flex items-center gap-2 px-3 py-1.5 text-sm"
              onClick={() => setShowSearch(!showSearch)}
            >
              <Plus size={16} />
              Добавить технику
            </button>
          </div>

          {/* Поиск техники */}
          {showSearch && (
            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  className="input pl-9"
                  placeholder="Поиск по названию, инв. или серийному номеру..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
              </div>
              <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto">
                {filteredPrinters.map((p) => (
                  <li key={p.id}>
                    <button
                      className="w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-white/10"
                      onClick={() => addPrinter(p)}
                    >
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs opacity-60">
                        Инв. №: {p.inventoryNumber || '—'} · Серийный №: {p.serial || '—'}
                      </p>
                    </button>
                  </li>
                ))}
                {filteredPrinters.length === 0 && (
                  <li className="px-3 py-2 text-sm opacity-60">Ничего не найдено.</li>
                )}
              </ul>
            </div>
          )}

          {/* Что нужно изменить / что требуется */}
          <div>
            <label className="mb-2 block text-sm font-medium">Что нужно сделать или что требуется</label>
            <textarea
              className="input min-h-[100px]"
              placeholder="Опишите, что нужно изменить или что требуется: например, «нужен картридж в кабинет 25» или «не работает сеть»..."
              value={changes}
              onChange={(e) => setChanges(e.target.value)}
            />
          </div>

          {/* Причина (необязательно) */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              По какой причине <span className="font-normal opacity-60">(необязательно)</span>
            </label>
            <textarea
              className="input min-h-[100px]"
              placeholder="Опишите, почему это нужно..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {/* ФИО и должность */}
          <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
            <p className="text-xs opacity-60">Отправитель</p>
            <p className="text-sm font-medium">{currentUser.fullName || currentUser.login}</p>
            <p className="text-xs opacity-60">{currentUser.position || 'Должность не указана'}</p>
          </div>

          {/* Кнопка отправки */}
          <button
            className="btn-primary flex w-full items-center justify-center gap-2"
            onClick={submitRequest}
            disabled={loading}
          >
            <Send size={16} />
            Отправить заявку
          </button>
        </section>
      )}

      {viewPrinter && (
        <EquipmentCardModal printer={viewPrinter} onClose={() => setViewPrinter(null)} />
      )}
    </div>
  );
}

/** Карточка заявки в списке. */
function RequestCard({
  request,
  onDelete,
  onOpenPrinter,
}: {
  request: EditRequest;
  onDelete: () => void;
  onOpenPrinter: (printerId: string) => void;
}) {
  const { label, color, icon: Icon } = STATUS_META[request.status];
  const canDelete = request.status === 'pending';

  return (
    <article className="card space-y-3">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{request.number}</p>
          <p className="text-xs opacity-60">
            Создана: {new Date(request.createdAt).toLocaleString('ru-RU')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="badge flex items-center gap-1"
            style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
          >
            <Icon size={12} />
            {label}
          </span>
          {canDelete && (
            <button
              className="rounded-lg p-1.5 transition-colors hover:bg-white/10"
              onClick={onDelete}
              title="Удалить заявку, если она больше не актуальна"
            >
              <Trash2 size={15} style={{ color: 'var(--danger)' }} />
            </button>
          )}
        </div>
      </header>

      {request.printers.length > 0 && (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Техника</p>
          <ul className="mt-1 space-y-1">
            {request.printers.map((p) => (
              <li key={p.id}>
                <button
                  className="text-left text-sm underline decoration-dotted underline-offset-2 transition-colors hover:opacity-80"
                  onClick={() => onOpenPrinter(p.id)}
                  title="Открыть карточку техники"
                >
                  {p.name}
                  {p.modelName ? <span className="opacity-60 no-underline"> · {p.modelName}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="text-xs font-medium uppercase tracking-wide opacity-60">Что нужно сделать</p>
        <p className="mt-1 text-sm">{request.changes}</p>
      </div>

      {request.reason && (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Причина</p>
          <p className="mt-1 text-sm">{request.reason}</p>
        </div>
      )}

      {request.adminChanges && (
        <div
          className="rounded-lg border px-3 py-2"
          style={{ borderColor: 'color-mix(in srgb, var(--success) 40%, transparent)' }}
        >
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Сделано по заявке</p>
          <p className="mt-1 text-sm">{request.adminChanges}</p>
        </div>
      )}

      {request.adminComment && (
        <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Сообщение администрации</p>
          <p className="mt-1 text-sm">{request.adminComment}</p>
        </div>
      )}

      {request.processedAt && (
        <p className="text-xs opacity-50">
          Обработана: {new Date(request.processedAt).toLocaleString('ru-RU')}
          {request.processedBy ? ` · ${request.processedBy}` : ''}
        </p>
      )}
    </article>
  );
}
