import { useMemo, useState } from 'react';
import { FileText, Printer, Download, Eye, RotateCcw } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { APP_NAME } from '@/types';

/* ==================== Параметры отчёта ==================== */

/** Отчёт единственный: наличие оборудования на текущий момент (без периода). */
const REPORT_LABEL = 'Оборудование — наличие';

type GroupMode = 'none' | 'device' | 'department' | 'keeper' | 'location';

const GROUP_MODES: Array<{ id: GroupMode; label: string }> = [
  { id: 'none', label: 'Без группировки' },
  { id: 'device', label: 'По устройствам' },
  { id: 'department', label: 'По отделам' },
  { id: 'keeper', label: 'По сотрудникам' },
  { id: 'location', label: 'По помещениям' },
];

type ColumnKey =
  | 'device' | 'model' | 'category' | 'department' | 'keeper'
  | 'location' | 'inventory' | 'serial';

const COLUMNS: Array<{ key: ColumnKey; label: string }> = [
  { key: 'device',     label: 'Оборудование'  },
  { key: 'model',      label: 'Модель'        },
  { key: 'category',   label: 'Категория'     },
  { key: 'department', label: 'Отдел'         },
  { key: 'keeper',     label: 'Ответственный' },
  { key: 'location',   label: 'Помещение'     },
  { key: 'inventory',  label: 'Инв. номер'    },
  { key: 'serial',     label: 'Сер. номер'    },
];

const DEFAULT_COLUMNS: ColumnKey[] = [
  'device', 'model', 'department', 'keeper', 'location', 'inventory', 'serial',
];

/* ==================== Строки и группы ==================== */

/** Плоская строка отчёта: значения по ключам колонок. */
interface Row {
  [key: string]: string;
}

interface Group {
  title: string;
  subtitle: string;
  rows: Row[];
}

/** Значение ячейки как строка. */
function str(v: string | undefined): string {
  return v === undefined || v === null ? '' : String(v);
}

/* ==================== Страница ==================== */

export default function WrittenReport() {
  const {
    printers, categories, responsibles, models,
    getModelName, getCategoryName, printerDepartmentLabel,
  } = useStore();

  /* --- Черновик фильтров (меняется сразу) и применённые (по кнопке) --- */
  const [categoryId, setCategoryId] = useState('');
  const [department, setDepartment] = useState('');
  const [responsibleId, setResponsibleId] = useState('');
  const [modelId, setModelId] = useState('');
  const [location, setLocation] = useState('');
  const [deviceQuery, setDeviceQuery] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('department');
  const [cols, setCols] = useState<ColumnKey[]>(DEFAULT_COLUMNS);

  const [applied, setApplied] = useState({
    categoryId, department, responsibleId, modelId, location, deviceQuery, groupMode,
  });
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);

  /** Отделы, в которых реально числится техника (без пустых значений). */
  const departmentNames = useMemo(() => {
    const set = new Set(printers.map((p) => printerDepartmentLabel(p)).filter(Boolean));
    return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printers, models]);

  /** Применяет фильтры и запускает формирование отчёта. */
  const generate = () => {
    setApplied({ categoryId, department, responsibleId, modelId, location, deviceQuery, groupMode });
    setCols((prev) => (prev.length ? prev : DEFAULT_COLUMNS));
    setGeneratedAt(new Date().toLocaleString('ru-RU'));
  };

  const resetFilters = () => {
    setCategoryId('');
    setDepartment('');
    setResponsibleId('');
    setModelId('');
    setLocation('');
    setDeviceQuery('');
    setGroupMode('department');
    setCols(DEFAULT_COLUMNS);
    setApplied({
      categoryId: '', department: '', responsibleId: '', modelId: '',
      location: '', deviceQuery: '', groupMode: 'department',
    });
    setGeneratedAt(null);
  };

  /* ==================== Данные: наличие оборудования ==================== */

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const q = applied.deviceQuery.trim().toLowerCase();
    const loc = applied.location.trim().toLowerCase();

    for (const p of printers) {
      if (applied.categoryId && p.categoryId !== applied.categoryId) continue;
      if (applied.modelId && p.modelId !== applied.modelId) continue;
      if (applied.location && !(p.location || '').toLowerCase().includes(loc)) continue;
      if (applied.department && printerDepartmentLabel(p) !== applied.department) continue;
      if (applied.responsibleId) {
        const r = responsibles.find((x) => x.id === applied.responsibleId);
        const name = (r?.fullName ?? '').trim().toLowerCase();
        if (!name || (p.responsiblePerson || '').trim().toLowerCase() !== name) continue;
      }
      if (q) {
        const hay = `${p.name} ${getModelName(p.modelId)} ${p.serial} ${p.inventoryNumber ?? ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({
        device: p.name,
        model: getModelName(p.modelId),
        category: getCategoryName(p.categoryId ?? ''),
        department: printerDepartmentLabel(p),
        keeper: p.responsiblePerson ?? '',
        location: p.location ?? '',
        inventory: p.inventoryNumber ?? '',
        serial: p.serial ?? '',
      });
    }
    return out.sort((a, b) => a.device.localeCompare(b.device, 'ru'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, printers, responsibles]);

  /** Ключ и подпись группы для строки. */
  const groupOf = (row: Row): { key: string; title: string; subtitle: string } => {
    switch (applied.groupMode) {
      case 'device':
        return {
          key: row.device || '—',
          title: row.device || 'Без названия',
          subtitle: [
            row.department || '—',
            row.keeper ? '— ' + row.keeper : '',
            row.serial ? ', сер.: ' + row.serial : '',
            row.inventory ? ', инв.: ' + row.inventory : '',
          ].filter(Boolean).join(' '),
        };
      case 'department':
        return { key: str(row.department) || '—', title: str(row.department) || 'Без отдела', subtitle: '' };
      case 'keeper':
        return { key: str(row.keeper) || '—', title: str(row.keeper) || 'Без ответственного', subtitle: '' };
      case 'location':
        return { key: str(row.location) || '—', title: str(row.location) || 'Без помещения', subtitle: '' };
      default:
        return { key: '', title: '', subtitle: '' };
    }
  };

  const groups = useMemo<Group[]>(() => {
    if (applied.groupMode === 'none') {
      return [{ title: '', subtitle: '', rows }];
    }
    const map = new Map<string, Group>();
    for (const r of rows) {
      const g = groupOf(r);
      const found = map.get(g.key);
      if (found) {
        found.rows.push(r);
      } else {
        map.set(g.key, { title: g.title, subtitle: g.subtitle, rows: [r] });
      }
    }
    return [...map.values()].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, applied.groupMode]);

  const activeCols = COLUMNS.filter((c) => cols.includes(c.key));

  /* ==================== Печать и экспорт ==================== */

  const printReport = () => {
    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) return;
    w.document.write(buildDocumentHtml({ forPrint: true }));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
  };

  const downloadWord = () => {
    const blob = new Blob(['\ufeff' + buildDocumentHtml({ forPrint: false })], {
      type: 'application/msword;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${REPORT_LABEL}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Собирает HTML документа: общий для предпросмотра, печати и Word. */
  function buildDocumentHtml(opts: { forPrint: boolean }): string {
    const esc = (s: string) =>
      String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const head = activeCols.map((c) => `<th>${esc(c.label)}</th>`).join('');
    const bodyOf = (list: Row[]) =>
      list
        .map(
          (r) =>
            `<tr>${activeCols
              .map((c) => `<td>${esc(str(r[c.key]))}</td>`)
              .join('')}</tr>`
        )
        .join('');

    const sections = groups
      .map((g) => {
        const title = g.title
          ? `<h3 class="dev">${esc(g.title)}${g.subtitle ? ` (${esc(g.subtitle)})` : ''}</h3>`
          : '';
        const count = `<p class="total">Единиц: ${g.rows.length}</p>`;
        return `${title}<table><thead><tr>${head}</tr></thead><tbody>${bodyOf(g.rows)}</tbody></table>${count}`;
      })
      .join('');

    const grand = `<p class="grand">Всего оборудования: ${rows.length} ед.</p>`;
    const footer = `<p class="foot">Отчёт создан программой ${APP_NAME} · ${generatedAt ?? new Date().toLocaleString('ru-RU')}</p>`;

    const style = `
      body{font-family:'Times New Roman',Times,serif;font-size:12pt;margin:${opts.forPrint ? '10mm' : '18px'};color:#000}
      h2{text-align:center;margin:6px 0 2px}
      h3.dev{margin:14px 0 4px;font-size:11.5pt}
      table{border-collapse:collapse;width:100%;font-size:10pt}
      th,td{border:1px solid #333;padding:3px 6px;vertical-align:top;text-align:left}
      th{background:#eee;font-weight:bold;text-align:center}
      .total{text-align:right;margin:3px 0 10px;font-weight:bold}
      .grand{text-align:right;margin:12px 0 0;font-weight:bold}
      .foot{margin-top:22px;font-size:9pt;color:#555}
      @page{size:A4;margin:12mm}
    `;

    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(REPORT_LABEL)}</title><style>${style}</style></head>
      <body>
        <h2>${esc(REPORT_LABEL)}</h2>
        ${sections}
        ${grand}
        ${footer}
      </body></html>`;
  }

  const toggleCol = (key: ColumnKey) =>
    setCols((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  /* ==================== Разметка ==================== */

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Письменный отчёт</h1>
        <p className="text-sm opacity-70">
          Наличие оборудования на текущий момент: сформируйте отчёт, распечатайте или сохраните в Word
        </p>
      </div>

      {/* ===== Параметры ===== */}
      <div className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Тип отчёта</span>
            <input className="input" value={REPORT_LABEL} readOnly />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Категория оборудования</span>
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Все категории</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Отдел</span>
            <select className="input" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Все отделы</option>
              {departmentNames.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Ответственный</span>
            <select className="input" value={responsibleId} onChange={(e) => setResponsibleId(e.target.value)}>
              <option value="">Все сотрудники</option>
              {responsibles.map((r) => (
                <option key={r.id} value={r.id}>{r.fullName}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Модель</span>
            <select className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">Все модели</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Помещение (поиск)</span>
            <input
              className="input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Название помещения или отдела"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Группировка</span>
            <select className="input" value={groupMode} onChange={(e) => setGroupMode(e.target.value as GroupMode)}>
              {GROUP_MODES.map((g) => (
                <option key={g.id} value={g.id}>{g.label}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Устройство (поиск)</span>
            <input
              className="input"
              value={deviceQuery}
              onChange={(e) => setDeviceQuery(e.target.value)}
              placeholder="Название, серийный, инв. номер"
            />
          </label>
        </div>

        <div>
          <span className="mb-2 block text-xs opacity-60">Колонки отчёта</span>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {COLUMNS.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={cols.includes(c.key)}
                  onChange={() => toggleCol(c.key)}
                />
                {c.label}
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={generate}>
            <Eye size={15} />
            Сформировать отчёт
          </button>
          <button className="btn-secondary" onClick={printReport} disabled={!generatedAt}>
            <Printer size={15} />
            Печать
          </button>
          <button className="btn-secondary" onClick={downloadWord} disabled={!generatedAt}>
            <Download size={15} />
            Скачать Word
          </button>
          <button className="btn-secondary" onClick={resetFilters}>
            <RotateCcw size={15} />
            Сбросить
          </button>
        </div>
      </div>

      {/* ===== Предпросмотр ===== */}
      {generatedAt ? (
        rows.length === 0 ? (
          <div className="card flex flex-col items-center py-12 text-center">
            <FileText size={40} className="mb-3 opacity-20" />
            <p className="text-sm opacity-60">По выбранным условиям данных нет</p>
          </div>
        ) : (
          <div className="card">
            <div
              className="mx-auto max-w-[900px] rounded bg-white p-6 text-black shadow"
              style={{ fontFamily: "'Times New Roman', Times, serif" }}
            >
              <h2 className="text-center text-lg font-bold">{REPORT_LABEL}</h2>

              {groups.map((g, gi) => (
                <div key={gi} className="mb-4">
                  {g.title && (
                    <h3 className="mb-1 text-sm font-bold">
                      {g.title}
                      {g.subtitle ? ` (${g.subtitle})` : ''}
                    </h3>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          {activeCols.map((c) => (
                            <th
                              key={c.key}
                              className="border border-black bg-gray-200 px-1.5 py-1 text-left font-bold"
                            >
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {g.rows.map((r, ri) => (
                          <tr key={ri}>
                            {activeCols.map((c) => (
                              <td key={c.key} className="border border-black px-1.5 py-1 align-top">
                                {r[c.key]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-1 text-right text-sm font-bold">Единиц: {g.rows.length}</p>
                </div>
              ))}

              <p className="mt-2 text-right text-sm font-bold">
                Всего оборудования: {rows.length} ед.
              </p>

              <p className="mt-6 text-[11px] text-gray-600">
                Отчёт создан программой {APP_NAME} · {generatedAt}
              </p>
            </div>
          </div>
        )
      ) : (
        <div className="card flex flex-col items-center py-14 text-center">
          <FileText size={44} className="mb-3 opacity-20" />
          <p className="text-sm opacity-60">
            Настройте параметры и нажмите «Сформировать отчёт»
          </p>
        </div>
      )}
    </div>
  );
}
