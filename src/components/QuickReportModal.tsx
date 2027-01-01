import { useEffect, useMemo, useState } from 'react';
import { X, Printer as PrinterIcon, Download, FileText } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { APP_NAME, type Printer } from '@/types';

/**
 * Быстрый письменный отчёт по выделенным в списке позициям:
 * предпросмотр, печать и экспорт в Word. Данные только читаются.
 */

type QuickColumnKey =
  | 'device' | 'model' | 'category' | 'department' | 'keeper'
  | 'location' | 'inventory' | 'serial';

const COLUMNS: Array<{ key: QuickColumnKey; label: string }> = [
  { key: 'device',     label: 'Оборудование'  },
  { key: 'model',      label: 'Модель'        },
  { key: 'category',   label: 'Категория'     },
  { key: 'department', label: 'Отдел'         },
  { key: 'keeper',     label: 'Ответственный' },
  { key: 'location',   label: 'Помещение'     },
  { key: 'inventory',  label: 'Инв. номер'    },
  { key: 'serial',     label: 'Сер. номер'    },
];

type Row = Record<QuickColumnKey, string>;

const REPORT_TITLE = 'Письменный отчёт';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Полный HTML-документ отчёта: общий для печати и файла Word. */
function buildDocumentHtml(rows: Row[], generatedAt: string): string {
  const head = COLUMNS.map((c) => `<th>${esc(c.label)}</th>`).join('');
  const body = rows
    .map((r) => `<tr>${COLUMNS.map((c) => `<td>${esc(r[c.key])}</td>`).join('')}</tr>`)
    .join('');

  const style = `
    body{font-family:'Times New Roman',Times,serif;font-size:12pt;margin:12mm;color:#000}
    h2{text-align:center;margin:6px 0 2px}
    p.sub{text-align:center;margin:0 0 10px;font-size:11pt}
    table{border-collapse:collapse;width:100%;font-size:10pt}
    th,td{border:1px solid #333;padding:3px 6px;vertical-align:top;text-align:left}
    th{background:#eee;font-weight:bold;text-align:center}
    .grand{text-align:right;margin:10px 0 0;font-weight:bold}
    .foot{margin-top:22px;font-size:9pt;color:#555}
    @page{size:A4;margin:12mm}
  `;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(REPORT_TITLE)}</title><style>${style}</style></head>
    <body>
      <h2>${esc(REPORT_TITLE)}</h2>
      <p class="sub">Выбранное оборудование — ${rows.length} ед.</p>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      <p class="grand">Всего оборудования: ${rows.length} ед.</p>
      <p class="foot">Отчёт создан программой ${esc(APP_NAME)} · ${esc(generatedAt)}</p>
    </body></html>`;
}

export default function QuickReportModal({
  printers, onClose,
}: {
  printers: Printer[];
  onClose: () => void;
}) {
  const {
    getModelName, getCategoryName, printerCategoryId, printerDepartmentLabel,
  } = useStore();

  const [generatedAt] = useState(() => new Date().toLocaleString('ru-RU'));

  // Закрытие по Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rows = useMemo<Row[]>(
    () =>
      printers
        .map((p) => ({
          device: p.name,
          model: getModelName(p.modelId),
          category: getCategoryName(printerCategoryId(p)),
          department: printerDepartmentLabel(p),
          keeper: p.responsiblePerson ?? '',
          location: p.location ?? '',
          inventory: p.inventoryNumber ?? '',
          serial: p.serial ?? '',
        }))
        .sort((a, b) => a.device.localeCompare(b.device, 'ru')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [printers]
  );

  const print = () => {
    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) return;
    w.document.write(buildDocumentHtml(rows, generatedAt));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
  };

  const downloadWord = () => {
    const blob = new Blob(['\ufeff' + buildDocumentHtml(rows, generatedAt)], {
      type: 'application/msword;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${REPORT_TITLE} — выбранное оборудование.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="card flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Письменный отчёт по выбранному оборудованию"
      >
        <header className="flex items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          <div className="flex min-w-0 items-center gap-2">
            <FileText size={18} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold">Письменный отчёт</h2>
              <p className="truncate text-xs opacity-60">Выбранное оборудование — {rows.length} ед.</p>
            </div>
          </div>
          <button className="rounded-lg p-2 transition-colors hover:bg-white/10" onClick={onClose} title="Закрыть (Esc)">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <div
            className="my-3 rounded bg-white p-6 text-black"
            style={{ fontFamily: "'Times New Roman', Times, serif" }}
          >
            <h2 className="text-center text-lg font-bold">{REPORT_TITLE}</h2>
            <p className="mb-2 text-center text-sm">Выбранное оборудование — {rows.length} ед.</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th key={c.key} className="border border-black bg-gray-200 px-1.5 py-1 text-left font-bold">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => (
                    <tr key={ri}>
                      {COLUMNS.map((c) => (
                        <td key={c.key} className="border border-black px-1.5 py-1 align-top">
                          {r[c.key] || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-right text-sm font-bold">Всего оборудования: {rows.length} ед.</p>
            <p className="mt-6 text-[11px] text-gray-600">
              Отчёт создан программой {APP_NAME} · {generatedAt}
            </p>
          </div>
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <button className="btn-secondary" onClick={onClose}>
            Закрыть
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
