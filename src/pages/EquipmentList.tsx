import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Monitor, Search, RotateCcw, MapPin, User, Building2, Hash, Barcode, Network, StickyNote, Eye, Info,
  Check, FileText, X, ListChecks,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import EquipmentCardModal from '@/components/EquipmentCardModal';
import QuickReportModal from '@/components/QuickReportModal';
import SearchableSelect from '@/components/SearchableSelect';
import { PRINTER_STATUS_LABELS, printerStatusBadge, canAdminister, type Printer } from '@/types';
import { normalizeName } from '@/lib/auth';

/** Сколько карточек показывать за один раз — список может содержать сотни позиций. */
const PAGE_SIZE = 60;

/** Значение select «отдела без привязки». */
const NO_DEPARTMENT = '__none__';

/** Сколько нужно удерживать карточку мышью, чтобы выделить её. */
const LONG_PRESS_MS = 3000;

export default function EquipmentList() {
  const {
    printers, models, responsibles, currentUser, departments,
    getModelName, getCategoryName, printerCategoryId, printerDepartmentLabel,
    getUserDepartments,
  } = useStore();

  const [query, setQuery] = useState('');
  const [responsible, setResponsible] = useState('');
  const [department, setDepartment] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [detailPrinter, setDetailPrinter] = useState<Printer | null>(null);

  // ---- Мультивыделение карточек для быстрого отчёта ----
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelected(new Set());
    setSelectMode(false);
  };

  /** Выделенные позиции из актуального списка (удалённые из базы id игнорируем). */
  const selectedPrinters = useMemo(
    () => printers.filter((p) => selected.has(p.id)),
    [printers, selected]
  );
  const selecting = selectMode || selectedPrinters.length > 0;

  // Esc — снять выделение (если не открыта модалка: там Esc закрывает её)
  useEffect(() => {
    if (!selecting || detailPrinter || reportOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') clearSelection(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting, detailPrinter, reportOpen]);

  /** Текст карточки, по которому ищет общий поиск. */
  const haystack = (p: Printer): string => {
    const model = getModelName(p.modelId);
    const dept = printerDepartmentLabel(p);
    const category = getCategoryName(printerCategoryId(p));
    return [
      p.name, model, p.serial, p.inventoryNumber ?? '', p.location,
      p.responsiblePerson ?? '', p.ip, p.notes, dept, category,
    ].join(' ').toLowerCase();
  };

  const isAdmin = canAdminister(currentUser);
  /** Отделы пользователя: несколько либо ни одного (тогда только по ответственности). */
  const userDepartments = useMemo(() => getUserDepartments(currentUser), [currentUser, departments]);
  const userDepartmentsLabel = userDepartments.map((d) => d.name).join(', ');
  const userDeptIds = useMemo(
    () => new Set(userDepartments.map((d) => d.id)),
    [userDepartments]
  );
  const userDeptNames = useMemo(
    () => userDepartments.map((d) => normalizeName(d.name)).filter(Boolean),
    [userDepartments]
  );

  /**
   * Область видимости техники: администратор видит всё, обычный пользователь —
   * позиции, за которые он ответственный, и технику своих отделов.
   * Если отделы не выданы, остаётся только поиск по ответственности.
   */
  const scopedPrinters = useMemo(() => {
    if (!currentUser || isAdmin) return printers;
    const userName = normalizeName(currentUser.fullName);
    return printers.filter((p) => {
      if (userName && normalizeName(p.responsiblePerson) === userName) return true;
      if (p.departmentId && userDeptIds.has(p.departmentId)) return true;
      const deptLabel = normalizeName(printerDepartmentLabel(p));
      if (deptLabel && userDeptNames.includes(deptLabel)) return true;
      return false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printers, currentUser, userDeptIds, userDeptNames, models]);

  /** Отделы, в которых реально числится техника (без пустых значений). */
  const departmentNames = useMemo(() => {
    const set = new Set(scopedPrinters.map((p) => printerDepartmentLabel(p)).filter(Boolean));
    return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedPrinters, models]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const keeper = responsible.trim().toLowerCase();

    const out = scopedPrinters.filter((p) => {
      if (keeper && (p.responsiblePerson ?? '').trim().toLowerCase() !== keeper) return false;
      const dept = printerDepartmentLabel(p);
      if (department === NO_DEPARTMENT) {
        if (dept) return false;
      } else if (department && dept !== department) {
        return false;
      }
      if (q && !haystack(p).includes(q)) return false;
      return true;
    });

    return out.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedPrinters, models, departmentNames, query, responsible, department]);

  const visible = filtered.slice(0, limit);
  const hasFilters = Boolean(query.trim() || responsible || department);

  const reset = () => {
    setQuery('');
    setResponsible('');
    setDepartment('');
    setLimit(PAGE_SIZE);
  };

  /** Ответственные, по которым реально есть техника (порядок — по алфавиту). */
  const keepers = useMemo(() => {
    const used = new Set(scopedPrinters.map((p) => (p.responsiblePerson ?? '').trim().toLowerCase()).filter(Boolean));
    return responsibles
      .filter((r) => used.has(r.fullName.trim().toLowerCase()))
      .map((r) => r.fullName.trim());
  }, [scopedPrinters, responsibles]);

  /** Варианты фильтров: список длинный, поэтому с поиском. */
  const keeperOptions = useMemo(
    () => [
      { value: '', label: 'Все ответственные' },
      ...keepers.map((n) => ({ value: n, label: n })),
    ],
    [keepers]
  );
  const departmentOptions = useMemo(
    () => [
      { value: '', label: 'Все отделы' },
      ...departmentNames.map((n) => ({ value: n, label: n })),
      { value: NO_DEPARTMENT, label: 'Без отдела' },
    ],
    [departmentNames]
  );

  return (
    <div className="space-y-4">
      {/* ===== Фильтры ===== */}
      <section className="card space-y-4">
        {!isAdmin && currentUser && (
          <p
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
            style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
          >
            <Info size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>
              Показана техника, за которую вы ответственный — <b style={{ color: 'var(--text)' }}>{currentUser.fullName}</b>
              {userDepartmentsLabel ? (
                <>
                  , а также техника отделов: <b style={{ color: 'var(--text)' }}>{userDepartmentsLabel}</b>
                </>
              ) : (
                <> (отделы не выданы — только техника по ответственности)</>
              )}
              .
            </span>
          </p>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className="label">Общий поиск</span>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                className="input pl-9"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }}
                placeholder="Название, модель, сер. или инв. номер, помещение"
              />
            </div>
          </label>

          <div className="block">
            <span className="label">Ответственный</span>
            <SearchableSelect
              options={keeperOptions}
              value={responsible}
              onChange={(v) => { setResponsible(v); setLimit(PAGE_SIZE); }}
              placeholder="Все ответственные"
              searchPlaceholder="Введите ФИО..."
              emptyText="Ответственных нет"
              noMatchText="Не найдено"
              icon={User}
              ariaLabel="Ответственный"
            />
          </div>

          <div className="block">
            <span className="label">Отдел</span>
            <SearchableSelect
              options={departmentOptions}
              value={department}
              onChange={(v) => { setDepartment(v); setLimit(PAGE_SIZE); }}
              placeholder="Все отделы"
              searchPlaceholder="Введите название отдела..."
              emptyText="Отделов нет"
              noMatchText="Не найдено"
              icon={Building2}
              ariaLabel="Отдел"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm opacity-70">
            Найдено: <b>{filtered.length}</b> из {scopedPrinters.length}
          </span>
          {hasFilters && (
            <button className="btn-secondary py-1.5 text-xs" onClick={reset}>
              <RotateCcw size={14} />
              Сбросить
            </button>
          )}
          <button
            className={
              selecting
                ? 'btn-primary py-1.5 text-xs'
                : 'btn-secondary py-1.5 text-xs'
            }
            onClick={() => (selecting ? clearSelection() : setSelectMode(true))}
            title="Выделить несколько карточек: удерживайте карточку 3 секунды или нажмите Ctrl+клик"
          >
            {selecting ? <X size={14} /> : <ListChecks size={14} />}
            {selecting ? 'Снять выделение' : 'Выделить несколько'}
          </button>
          <span className="text-xs opacity-60">
            {selecting
              ? 'Клик по карточке — выделить или снять. Ctrl+клик работает и без режима выделения.'
              : 'Выделение: удерживайте карточку 3 секунды или Ctrl+клик'}
          </span>
        </div>
      </section>

      {/* ===== Карточки ===== */}
      {filtered.length === 0 ? (
        <div className="card flex flex-col items-center py-12 text-center">
          <Monitor size={40} className="mb-3 opacity-20" />
          <p className="text-sm opacity-60">По выбранным условиям техника не найдена</p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((p) => (
              <EquipmentCard
                key={p.id}
                printer={p}
                model={getModelName(p.modelId)}
                category={getCategoryName(printerCategoryId(p))}
                department={printerDepartmentLabel(p)}
                selected={selected.has(p.id)}
                selecting={selecting}
                onOpen={() => setDetailPrinter(p)}
                onToggle={() => toggleSelected(p.id)}
              />
            ))}
          </div>

          {filtered.length > visible.length && (
            <div className="flex justify-center pt-1">
              <button className="btn-secondary" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                Показать ещё ({filtered.length - visible.length})
              </button>
            </div>
          )}
        </>
      )}

      {/* Панель выделения: сразу формирует письменный отчёт по выбранным позициям */}
      {selectedPrinters.length > 0 && (
        <div
          className="fade-in fixed bottom-5 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-xl border px-4 py-3 lg:left-[calc(50%+8rem)] lg:w-auto"
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--accent)',
            boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
          }}
          role="status"
        >
          <span className="whitespace-nowrap text-sm">
            Выбрано: <b>{selectedPrinters.length}</b>
          </span>
          <button className="btn-primary py-1.5 text-xs" onClick={() => setReportOpen(true)}>
            <FileText size={14} />
            Сформировать отчёт
          </button>
          <button className="btn-secondary py-1.5 text-xs" onClick={clearSelection}>
            <X size={14} />
            Снять выделение
          </button>
        </div>
      )}

      {/* Карточка позиции по клику: реквизиты + письменный отчёт */}
      {detailPrinter && (
        <EquipmentCardModal printer={detailPrinter} onClose={() => setDetailPrinter(null)} />
      )}

      {/* Быстрый письменный отчёт по выделенным позициям */}
      {reportOpen && selectedPrinters.length > 0 && (
        <QuickReportModal
          printers={selectedPrinters}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}

/** Карточка единицы техники: все учётные данные в режиме просмотра. Клик открывает подробную карточку. */
function EquipmentCard({
  printer, model, category, department, selected, selecting, onOpen, onToggle,
}: {
  printer: Printer;
  model: string;
  category: string;
  department: string;
  selected: boolean;
  selecting: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const statusLabel = PRINTER_STATUS_LABELS[printer.status as keyof typeof PRINTER_STATUS_LABELS] ?? printer.status;

  // Долгое нажатие (3 с): кольцо прогресса заполняется, затем карточка выделяется
  const [pressing, setPressing] = useState(false);
  const pressTimer = useRef<number | null>(null);
  const pressFired = useRef(false);

  const cancelPress = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
    setPressing(false);
  };

  useEffect(() => () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
  }, []);

  const startPress = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (e.ctrlKey || e.metaKey) return; // Ctrl+клик — обычное переключение, без удержания
    pressFired.current = false;
    cancelPress();
    setPressing(true);
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      pressFired.current = true;
      setPressing(false);
      onToggle();
    }, LONG_PRESS_MS);
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Клик после сработавшего долгого нажатия — не открывать карточку
    if (pressFired.current) { pressFired.current = false; return; }
    if (e.ctrlKey || e.metaKey || selecting) { e.preventDefault(); onToggle(); return; }
    onOpen();
  };

  return (
    <div
      className="card card-hover relative flex cursor-pointer flex-col gap-3 transition-shadow focus:outline-none focus:ring-2"
      style={{
        ['--tw-ring-color' as string]: 'var(--accent)',
        ...(selected
          ? {
              borderColor: 'var(--accent)',
              boxShadow: '0 0 0 1px var(--accent), 0 0 0 4px color-mix(in srgb, var(--accent) 16%, transparent)',
            }
          : {}),
        ...(pressing ? { userSelect: 'none' } : {}),
      }}
      role="button"
      tabIndex={0}
      aria-label={'Открыть карточку: ' + printer.name}
      aria-pressed={selected}
      draggable={false}
      onPointerDown={startPress}
      onPointerUp={cancelPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (e.ctrlKey || e.metaKey || selecting) onToggle(); else onOpen();
        }
        if (e.key === ' ') {
          e.preventDefault();
          if (e.ctrlKey || e.metaKey || selecting) onToggle(); else onOpen();
        }
      }}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {(selecting || selected) && (
            <span className={'sel-mark mt-0.5' + (selected ? ' sel-mark--on' : '')} aria-hidden="true">
              {selected && <Check size={12} strokeWidth={3} />}
            </span>
          )}
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold" title={printer.name}>{printer.name}</h3>
            <p className="truncate text-xs opacity-60" title={model}>{model}</p>
          </div>
        </div>
        <span className={`badge ${printerStatusBadge(printer.status)} shrink-0`}>{statusLabel}</span>
      </header>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <Field icon={Building2} label="Отдел" value={department || '—'} />
        <Field icon={User} label="Ответственный" value={printer.responsiblePerson || '—'} />
        <Field icon={MapPin} label="Помещение" value={printer.location || '—'} />
        <Field icon={Hash} label="Категория" value={category} />
        <Field icon={Barcode} label="Инв. номер" value={printer.inventoryNumber || '—'} mono />
        <Field icon={Barcode} label="Серийный номер" value={printer.serial || '—'} mono />
        {printer.ip && <Field icon={Network} label="IP-адрес" value={printer.ip} mono />}
      </dl>

      {printer.notes && (
        <p
          className="flex items-start gap-1.5 text-xs opacity-60"
          title={printer.notes}
        >
          <StickyNote size={13} className="mt-0.5 shrink-0" />
          <span className="line-clamp-2">{printer.notes}</span>
        </p>
      )}

      <p className="mt-auto flex items-center gap-1.5 border-t pt-2 text-[11px] opacity-50" style={{ borderColor: 'var(--border)' }}>
        <Eye size={12} />
        Открыть карточку и отчёт по позиции
      </p>

      {pressing && (
        <span className="lp-overlay" aria-hidden="true">
          <svg className="lp-ring" width="56" height="56" viewBox="0 0 56 56">
            <circle className="lp-ring__track" cx="28" cy="28" r="24" />
            <circle className="lp-ring__bar" cx="28" cy="28" r="24" />
          </svg>
          <span className="text-[11px] font-medium" style={{ color: 'var(--accent)' }}>
            Выделение…
          </span>
        </span>
      )}
    </div>
  );
}

function Field({
  icon: Icon, label, value, mono,
}: {
  icon: typeof User;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-[10px] uppercase tracking-wide opacity-50">
        <Icon size={11} />
        {label}
      </dt>
      <dd className={`mt-0.5 break-words ${mono ? 'font-mono' : ''}`} title={value}>{value}</dd>
    </div>
  );
}
