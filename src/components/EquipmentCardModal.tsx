import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Printer as PrinterIcon, Download, History, AlertCircle } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { PRINTER_STATUS_LABELS, printerStatusBadge, type Printer } from '@/types';
import {
  buildDeviceCardBodyHtml, buildDeviceCardDocumentHtml, buildDeviceFields, buildDeviceRows,
  type DeviceReportContext,
} from '@/lib/deviceReport';

/**
 * Карточка единицы техники по клику в списке: реквизиты + письменный отчёт
 * по этой позиции (история операций) с предпросмотром, печатью и экспортом в Word.
 * Режим только чтения — данные не изменяются.
 */
export default function EquipmentCardModal({
  printer, onClose,
}: {
  printer: Printer;
  onClose: () => void;
}) {
  const {
    operations, consumables, getModelName, getCategoryName, printerCategoryId, printerDepartmentLabel,
    setPage, setSupportDraftPrinterId,
  } = useStore();

  const [tab, setTab] = useState<'info' | 'report'>('report');
  // Клик по подложке закрывает окно только если нажатие тоже было по ней:
  // иначе выделение текста в полях закрывало модалку.
  const backdropDown = useRef(false);

  // Закрытие по Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ctx = useMemo<DeviceReportContext>(() => ({
    printer,
    operations,
    consumables,
    modelName: getModelName(printer.modelId),
    categoryName: getCategoryName(printerCategoryId(printer)),
    departmentName: printerDepartmentLabel(printer),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [printer, operations, consumables]);

  const fields = useMemo(() => buildDeviceFields(ctx), [ctx]);
  const rows = useMemo(() => buildDeviceRows(ctx), [ctx]);
  const previewHtml = useMemo(() => buildDeviceCardBodyHtml(ctx), [ctx]);

  const statusLabel = PRINTER_STATUS_LABELS[printer.status as keyof typeof PRINTER_STATUS_LABELS] ?? String(printer.status);

  const print = () => {
    const w = window.open('', '_blank', 'width=1000,height=800');
    if (!w) return;
    w.document.write(buildDeviceCardDocumentHtml(ctx));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
  };

  const downloadWord = () => {
    const blob = new Blob(['\ufeff' + buildDeviceCardDocumentHtml(ctx)], {
      type: 'application/msword;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${printer.name} — карточка.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => { backdropDown.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && backdropDown.current) onClose(); }}
      role="presentation"
    >
      <div
        className="card flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={'Карточка: ' + printer.name}
      >
        {/* ===== Шапка ===== */}
        <header className="flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold" title={printer.name}>{printer.name}</h2>
            <p className="truncate text-xs opacity-60" title={ctx.modelName}>{ctx.modelName}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={`badge ${printerStatusBadge(printer.status)}`}>{statusLabel}</span>
            <button className="rounded-lg p-2 transition-colors hover:bg-white/10" onClick={onClose} title="Закрыть (Esc)">
              <X size={18} />
            </button>
          </div>
        </header>

        {/* ===== Вкладки ===== */}
        <nav className="flex gap-1 py-2">
          <TabButton active={tab === 'info'} onClick={() => setTab('info')} icon={PrinterIcon}>
            Реквизиты
          </TabButton>
          <TabButton active={tab === 'report'} onClick={() => setTab('report')} icon={History}>
            Письменный отчёт ({rows.length})
          </TabButton>
        </nav>

        {/* ===== Содержимое ===== */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {tab === 'info' ? (
            <dl className="grid gap-x-6 gap-y-3 py-2 sm:grid-cols-2">
              {fields.map((f) => (
                <div key={f.label} className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-wide opacity-50">{f.label}</dt>
                  <dd className="mt-0.5 break-words text-sm">{f.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div
              className="my-2 rounded bg-white p-6 text-black"
              style={{ fontFamily: "'Times New Roman', Times, serif" }}
              // Содержимое генерируется из локальных данных, внешнего ввода нет
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          )}
        </div>

        {/* ===== Действия ===== */}
        <footer className="flex flex-wrap justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button
            className="btn-secondary flex items-center gap-2"
            onClick={() => {
              // Открываем «Поддержку» с уже выбранной техникой в форме новой заявки.
              setSupportDraftPrinterId(printer.id);
              setPage('support');
              onClose();
            }}
            title="Сообщить о неточной информации"
          >
            <AlertCircle size={15} />
            Сообщить о неточности
          </button>
          <button className="btn-secondary" onClick={downloadWord}>
            <Download size={15} />
            Скачать Word
          </button>
          <button className="btn-primary" onClick={print}>
            <PrinterIcon size={15} />
            Печать
          </button>
        </footer>
      </div>
    </div>
  );
}

function TabButton({
  active, onClick, icon: Icon, children,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof PrinterIcon;
  children: React.ReactNode;
}) {
  return (
    <button
      className={
        'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ' +
        (active ? 'text-white' : 'opacity-60 hover:opacity-100')
      }
      style={active ? { background: 'var(--accent)' } : undefined}
      onClick={onClick}
    >
      <Icon size={15} />
      {children}
    </button>
  );
}
