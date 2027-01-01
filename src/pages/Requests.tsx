import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Check, ClipboardList, Inbox, MessageSquare, Pencil, RefreshCw, Trash2, X,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import { alertBox, confirmBox } from '@/components/ConfirmDialog';
import EquipmentCardModal from '@/components/EquipmentCardModal';
import { canAdminister, type EditRequest, type EditRequestStatus, type Printer } from '@/types';

const STATUS_META: Record<EditRequestStatus, { label: string; color: string; icon: typeof AlertCircle }> = {
  pending: { label: 'Ожидает рассмотрения', color: 'var(--warning)', icon: AlertCircle },
  inProgress: { label: 'В работе', color: 'var(--accent)', icon: RefreshCw },
  approved: { label: 'Исполнено', color: 'var(--success)', icon: Check },
  rejected: { label: 'Отклонено', color: 'var(--danger)', icon: X },
};

/** Что администратор решил сделать с заявкой. */
type Decision = 'approved' | 'rejected';

/** Открытое окно решения по заявке. */
interface DecisionState {
  request: EditRequest;
  decision: Decision;
}

/**
 * Страница «Заявки» для администрации: обработка заявок пользователей
 * (принять в работу, описать изменения, примечание, закрыть или отклонить).
 */
export default function Requests() {
  const { currentUser, printers, editRequests, loadEditRequests, updateEditRequest, deleteEditRequest } = useStore();
  const [filter, setFilter] = useState<'all' | EditRequestStatus>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  // Заявка, по которой открыто окно решения (исполнено/отклонено).
  const [deciding, setDeciding] = useState<DecisionState | null>(null);
  // Карточка техники, открытая по клику на позицию в заявке.
  const [viewPrinter, setViewPrinter] = useState<Printer | null>(null);

  const isAdmin = canAdminister(currentUser);

  const visible = useMemo(
    () => (filter === 'all' ? editRequests : editRequests.filter((r) => r.status === filter)),
    [editRequests, filter]
  );

  const counts = useMemo(() => {
    const acc: Record<string, number> = { pending: 0, inProgress: 0, approved: 0, rejected: 0 };
    for (const r of editRequests) acc[r.status] = (acc[r.status] ?? 0) + 1;
    return acc;
  }, [editRequests]);

  const openPrinterCard = (printerId: string) => {
    const p = printers.find((x) => x.id === printerId);
    if (p) setViewPrinter(p);
  };

  /** Взять в работу — без комментария. */
  const takeInProgress = async (request: EditRequest) => {
    setBusyId(request.id);
    try {
      const res = await updateEditRequest(request.id, { status: 'inProgress' });
      if (!res.ok) await alertBox({ title: 'Не удалось обновить заявку', message: res.error ?? 'Неизвестная ошибка' });
    } finally {
      setBusyId(null);
    }
  };

  /** Закрыть заявку: описание сделанных изменений (исполнено) или причина отказа. */
  const closeRequest = async (request: EditRequest, decision: Decision, text: string) => {
    setBusyId(request.id);
    setDeciding(null);
    try {
      const res = await updateEditRequest(request.id, {
        status: decision,
        adminChanges: decision === 'approved' ? (text.trim() || undefined) : undefined,
        adminComment: text.trim() || undefined,
      });
      if (!res.ok) await alertBox({ title: 'Не удалось обработать заявку', message: res.error ?? 'Неизвестная ошибка' });
    } finally {
      setBusyId(null);
    }
  };

  /** Удалить заявку (администратор — любую). */
  const deleteRequest = async (request: EditRequest) => {
    const ok = await confirmBox({
      title: 'Удалить заявку?',
      message: `Заявка ${request.number} будет удалена безвозвратно.`,
      confirmText: 'Удалить',
    });
    if (!ok) return;
    setBusyId(request.id);
    try {
      const res = await deleteEditRequest(request.id);
      if (!res.ok) await alertBox({ title: 'Не удалось удалить заявку', message: res.error ?? 'Неизвестная ошибка' });
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <MessageSquare size={48} style={{ color: 'var(--text-secondary)' }} />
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
            Заявки пользователей
          </h1>
          <p className="mt-1 text-sm opacity-60">
            Обращения в поддержку: редактирование данных об оборудовании и другие обращения.
          </p>
        </div>
        <button
          className="btn-secondary flex items-center gap-2 px-3 py-1.5 text-sm"
          onClick={() => void loadEditRequests()}
          title="Обновить список заявок"
        >
          <RefreshCw size={15} />
          Обновить
        </button>
      </header>

      {/* Фильтр по статусу */}
      <nav className="flex flex-wrap gap-2">
        {([
          ['pending', `Новые (${counts.pending ?? 0})`],
          ['inProgress', `В работе (${counts.inProgress ?? 0})`],
          ['approved', `Исполнено (${counts.approved ?? 0})`],
          ['rejected', `Отклонено (${counts.rejected ?? 0})`],
          ['all', `Все (${editRequests.length})`],
        ] as Array<[typeof filter, string]>).map(([id, label]) => (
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
          <p className="text-sm opacity-60">Заявок в этой категории нет.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              busy={busyId === request.id}
              onInProgress={() => takeInProgress(request)}
              onDecide={(decision) => setDeciding({ request, decision })}
              onOpenPrinter={openPrinterCard}
              onDelete={() => deleteRequest(request)}
            />
          ))}
        </div>
      )}

      {deciding && (
        <DecisionModal
          request={deciding.request}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
          onSubmit={(decision, text) => closeRequest(deciding.request, decision, text)}
        />
      )}

      {viewPrinter && (
        <EquipmentCardModal printer={viewPrinter} onClose={() => setViewPrinter(null)} />
      )}
    </div>
  );
}

/** Окно решения: «Исполнено» (что сделано) или «Отклонить» (причина). */
function DecisionModal({
  request,
  decision,
  onClose,
  onSubmit,
}: {
  request: EditRequest;
  /** Решение выбрано кнопкой в карточке — переключатель не нужен. */
  decision: Decision;
  onClose: () => void;
  onSubmit: (decision: Decision, text: string) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  // Клик по подложке закрывает окно только если нажатие тоже было по ней:
  // иначе выделение текста в поле закрывало модалку.
  const backdropDown = useRef(false);

  const closing = decision === 'approved';

  const submit = () => {
    if (!text.trim()) {
      setError(closing
        ? 'Опишите, что сделано по заявке (или нажмите «Отмена», чтобы выбрать «Отклонить»).'
        : 'Укажите причину отказа — пользователь её увидит.');
      return;
    }
    onSubmit(decision, text.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => { backdropDown.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && backdropDown.current) onClose(); }}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-xl p-6 shadow-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        role="dialog"
        aria-modal="true"
        aria-label={'Обработка заявки ' + request.number}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">
              {closing ? `Исполнено: ${request.number}` : `Отклонить: ${request.number}`}
            </h2>
            <p className="text-xs opacity-60">{request.userFullName}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" title="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">
              {closing ? 'Что сделано по заявке' : 'Причина отказа'}
            </span>
            <textarea
              className="input min-h-[90px]"
              placeholder={closing
                ? 'Например: «Сделано: ...» или «Данные актуальны, изменений не потребовалось»'
                : 'Например: «Заявка отклонена: техника списана»'}
              value={text}
              onChange={(e) => { setText(e.target.value); setError(''); }}
              autoFocus
            />
          </label>

          <p className="text-xs opacity-50">
            {closing
              ? 'Пользователь увидит это в разделе «Поддержка» и получит уведомление.'
              : 'Пользователь получит уведомление с причиной отказа.'}
          </p>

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
          <button className={closing ? 'btn-primary' : 'btn-danger'} onClick={submit}>
            {closing ? 'Закрыть как исполненную' : 'Отклонить заявку'}
          </button>
        </div>
      </div>
    </div>
  );
}

function RequestCard({
  request,
  busy,
  onInProgress,
  onDecide,
  onOpenPrinter,
  onDelete,
}: {
  request: EditRequest;
  busy: boolean;
  onInProgress: () => void;
  onDecide: (decision: Decision) => void;
  onOpenPrinter: (printerId: string) => void;
  onDelete: () => void;
}) {
  const meta = STATUS_META[request.status];
  const Icon = meta.icon;
  const closed = request.status === 'approved' || request.status === 'rejected';

  return (
    <article className="card space-y-3">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{request.number}</p>
          <p className="text-xs opacity-60">
            {request.userFullName}
            {request.userPosition ? ` · ${request.userPosition}` : ''}
          </p>
          <p className="text-xs opacity-50">Создана: {new Date(request.createdAt).toLocaleString('ru-RU')}</p>
        </div>
        <span
          className="badge flex shrink-0 items-center gap-1"
          style={{ background: `color-mix(in srgb, ${meta.color} 18%, transparent)`, color: meta.color }}
        >
          <Icon size={12} />
          {meta.label}
        </span>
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
          <p className="text-xs font-medium uppercase tracking-wide opacity-60">Примечание администрации</p>
          <p className="mt-1 text-sm">{request.adminComment}</p>
        </div>
      )}

      {request.processedBy && (
        <p className="text-xs opacity-50">
          Обработал(а): {request.processedBy}
          {request.processedAt ? ` · ${new Date(request.processedAt).toLocaleString('ru-RU')}` : ''}
        </p>
      )}

      {!closed && (
        <footer className="flex flex-wrap justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          {request.status === 'pending' && (
            <button
              className="btn-secondary flex items-center gap-2"
              disabled={busy}
              onClick={onInProgress}
              title="Пометить заявку как «В работе»"
            >
              <Pencil size={15} />
              Взять в работу
            </button>
          )}
          <button
            className="btn-danger flex items-center gap-2"
            disabled={busy}
            onClick={() => onDecide('rejected')}
            title="Отклонить заявку с указанием причины"
          >
            <Trash2 size={15} />
            Отклонить
          </button>
          <button
            className="btn-primary flex items-center gap-2"
            disabled={busy}
            onClick={() => onDecide('approved')}
            title="Закрыть заявку: описать, что сделано"
          >
            <Check size={15} />
            Исполнено
          </button>
        </footer>
      )}

      {closed && (
        <footer className="flex flex-wrap justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button
            className="btn-danger flex items-center gap-2"
            disabled={busy}
            onClick={onDelete}
            title="Удалить заявку из истории"
          >
            <Trash2 size={15} />
            Удалить
          </button>
        </footer>
      )}
    </article>
  );
}
