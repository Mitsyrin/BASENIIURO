/**
 * Печатная карточка единицы техники: реквизиты + история операций.
 * Используется в EquipmentCardModal для предпросмотра, печати и экспорта в Word.
 * Данные только читаются — документ формируется из уже загруженного стора.
 */

import type { Consumable, Operation, Printer } from '@/types';
import { PRINTER_STATUS_LABELS } from '@/types';
import { APP_NAME } from '@/types';

export interface DeviceReportContext {
  printer: Printer;
  operations: Operation[];
  consumables: Consumable[];
  modelName: string;
  categoryName: string;
  departmentName: string;
}

const OP_TYPE_LABELS: Record<string, string> = {
  repair: 'Ремонт',
  consumption: 'Выдача',
  part_writeoff: 'Списание детали',
  stock_in: 'Поступление',
  return: 'Возврат',
  status_change: 'Смена статуса',
};

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU');
}

function money(v: number): string {
  return v.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Одна строка истории операций. */
export interface DeviceRow {
  date: string;
  type: string;
  subject: string;
  qty: string;
  performer: string;
  price: string;
}

/** Операции устройства, отсортированные по дате (новые сверху). */
export function buildDeviceRows({ printer, operations, consumables }: DeviceReportContext): DeviceRow[] {
  const priceById = new Map(consumables.map((c) => [c.id, c.price ?? 0]));

  return operations
    .filter((op) => op.printerId === printer.id)
    .sort((a, b) => (b.performedAt || '').localeCompare(a.performedAt || ''))
    .map((op) => {
      const subject = op.type === 'repair'
        ? [op.reason, op.repairNote].filter(Boolean).join(' ')
        : op.consumableName || op.reason || '';
      const price = op.type === 'consumption'
        ? (priceById.get(op.consumableId ?? '') ?? 0) * op.quantity
        : 0;
      return {
        date: fmtDate(op.performedAt),
        type: OP_TYPE_LABELS[op.type] ?? String(op.type),
        subject: subject || '—',
        qty: String(op.quantity),
        performer: op.performedBy ?? '',
        price: price > 0 ? money(price) : '',
      };
    });
}

/** Реквизиты карточки для отображения и печати. */
export function buildDeviceFields(ctx: DeviceReportContext): Array<{ label: string; value: string }> {
  const { printer, modelName, categoryName, departmentName } = ctx;
  return [
    { label: 'Наименование', value: printer.name },
    { label: 'Модель', value: modelName },
    { label: 'Категория', value: categoryName },
    { label: 'Статус', value: PRINTER_STATUS_LABELS[printer.status as keyof typeof PRINTER_STATUS_LABELS] ?? String(printer.status) },
    { label: 'Отдел', value: departmentName || '—' },
    { label: 'Ответственный', value: printer.responsiblePerson || '—' },
    { label: 'Местоположение', value: printer.location || '—' },
    { label: 'Инвентарный номер', value: printer.inventoryNumber || '—' },
    { label: 'Серийный номер', value: printer.serial || '—' },
    { label: 'IP-адрес', value: printer.ip || '—' },
    { label: 'Примечание', value: printer.notes || '—' },
  ];
}

/**
 * Тело документа (без <html>): шапка, реквизиты, история операций.
 * Один и тот же HTML идёт и в предпросмотр, и в печать/Word.
 */
export function buildDeviceCardBodyHtml(ctx: DeviceReportContext): string {
  const fields = buildDeviceFields(ctx);
  const rows = buildDeviceRows(ctx);
  const generated = new Date().toLocaleString('ru-RU');

  const infoRows = fields
    .map(
      (f) =>
        `<tr><th>${esc(f.label)}</th><td>${esc(f.value)}</td></tr>`
    )
    .join('');

  const historyRows = rows.length
    ? rows
        .map(
          (r) =>
            `<tr><td>${esc(r.date)}</td><td>${esc(r.type)}</td><td>${esc(r.subject)}</td>` +
            `<td class="c">${esc(r.qty)}</td><td>${esc(r.performer)}</td><td class="r">${esc(r.price)}</td></tr>`
        )
        .join('')
    : `<tr><td colspan="6" class="empty">Операций по данному оборудованию нет</td></tr>`;

  const total = rows.reduce((s, r) => s + (parseFloat(r.price.replace(/\s/g, '').replace(',', '.')) || 0), 0);

  return `
    <h2>Карточка учёта оборудования</h2>
    <p class="sub">${esc(ctx.printer.name)}</p>

    <h3>Реквизиты</h3>
    <table class="info">${infoRows}</table>

    <h3>История операций (${rows.length})</h3>
    <table class="hist">
      <thead>
        <tr>
          <th>Дата</th><th>Тип</th><th>Материал / вид работ</th>
          <th>Кол-во</th><th>Исполнитель</th><th>Сумма, ₽</th>
        </tr>
      </thead>
      <tbody>${historyRows}</tbody>
      ${total > 0 ? `<tfoot><tr><td colspan="5" class="r">Итого</td><td class="r">${money(total)}</td></tr></tfoot>` : ''}
    </table>

    <p class="foot">Документ создан программой ${esc(APP_NAME)} · ${esc(generated)}</p>
  `;
}

const DOC_CSS = `
  body{font-family:'Times New Roman',Times,serif;font-size:14px;color:#000;margin:0;padding:24px}
  h2{margin:0 0 4px;font-size:19px;text-align:center}
  h3{margin:18px 0 6px;font-size:15px}
  p.sub{text-align:center;margin:0 0 12px;font-size:13px}
  p.foot{margin-top:18px;font-size:11px;color:#444;text-align:center}
  table{border-collapse:collapse;width:100%;font-size:12.5px}
  th,td{border:1px solid #333;padding:3px 6px;vertical-align:top;text-align:left}
  table.info th{width:32%;background:#f0f0f0;font-weight:bold}
  table.hist thead th{background:#e8e8e8}
  td.c{text-align:center}
  td.r{text-align:right}
  td.empty{text-align:center;color:#666;font-style:italic}
  tfoot td{font-weight:bold;background:#f5f5f5}
  @media print{body{padding:0}}
`;

/** Полный HTML-документ для окна печати или файла .doc. */
export function buildDeviceCardDocumentHtml(ctx: DeviceReportContext): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<title>${esc(ctx.printer.name)} — карточка</title>
<style>${DOC_CSS}</style>
</head>
<body>${buildDeviceCardBodyHtml(ctx)}</body>
</html>`;
}
