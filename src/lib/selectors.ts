// Вычисляемые показатели для панели управления и списков.

import type { Consumable, OperationType, Printer, PrinterModel } from '@/types';

/** Человеческие названия типов операций для списков и панели управления. */
export const operationLabels: Record<OperationType, string> = {
  consumption: 'Выдача картриджа',
  part_writeoff: 'Списание детали',
  repair: 'Ремонт',
  return: 'Возврат',
  stock_in: 'Поступление',
  status_change: 'Смена статуса',
};

export function modelLabel(model?: PrinterModel | null): string {
  if (!model) return 'Неизвестно';
  return `${model.brand} ${model.name}`.trim() || model.name;
}

// ===== ФИЛЬТР ПО ДАТАМ =====

export type DateRangePreset = 'all' | 'day' | 'week' | 'month' | 'year' | 'custom';

export interface DateRange {
  from?: string; // ISO-дата начала (включительно)
  to?: string;   // ISO-дата конца (включительно)
}

/** Возвращает границы периода для пресета. */
export function resolveDateRange(
  preset: DateRangePreset,
  custom?: DateRange,
  now = new Date()
): DateRange {
  if (preset === 'all') return {};
  if (preset === 'custom') return custom ?? {};

  const from = new Date(now);
  let to = new Date(now);
  if (preset === 'day') {
    // Текущий день: с 00:00 сегодня
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
  } else if (preset === 'week') {
    // Неделя считается с пятницы по воскресенье текущей недели
    const sinceFriday = (now.getDay() - 5 + 7) % 7; // Fri=0, Sat=1, Sun=2, Mon=3 ...
    from.setDate(from.getDate() - sinceFriday);
    from.setHours(0, 0, 0, 0);
    to = new Date(from);
    to.setDate(to.getDate() + 2); // воскресенье этой же недели
    to.setHours(23, 59, 59, 999);
  } else if (preset === 'month') {
    // Текущий месяц: с 1-го числа
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
  } else if (preset === 'year') {
    // Текущий год: с 1 января
    from.setMonth(0, 1);
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
  }

  return { from: from.toISOString(), to: to.toISOString() };
}

/** Проверяет, попадает ли ISO-дата в диапазон. */
export function inDateRange(value: string, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return true;
  if (range.from && t < new Date(range.from).getTime()) return false;
  if (range.to) {
    const end = new Date(range.to);
    end.setHours(23, 59, 59, 999);
    if (t > end.getTime()) return false;
  }
  return true;
}

/** Человеческое описание выбранного периода. */
export function dateRangeLabel(preset: DateRangePreset, custom?: DateRange): string {
  switch (preset) {
    case 'all': return 'За всё время';
    case 'day': return 'За день';
    case 'week': return 'За неделю';
    case 'month': return 'За месяц';
    case 'year': return 'За год';
    case 'custom': {
      const fmt = (v?: string) => (v ? new Date(v).toLocaleDateString('ru-RU') : '…');
      return `${fmt(custom?.from)} — ${fmt(custom?.to)}`;
    }
    default: return '';
  }
}

/** Нормализованный ключ для сопоставления названий моделей. */
export function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Индекс «название модели → id» для миграции строк совместимости. */
export function buildModelNameIndex(models: PrinterModel[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const m of models) {
    const full = normalizeName(`${m.brand} ${m.name}`);
    const bare = normalizeName(m.name);
    if (full && !index.has(full)) index.set(full, m.id);
    if (bare && !index.has(bare)) index.set(bare, m.id);
  }
  return index;
}

/** Ищет модель по строке совместимости: название с брендом или без. */
export function resolveModelId(index: Map<string, string>, entry: string): string | undefined {
  const value = normalizeName(entry);
  if (!value) return undefined;
  return index.get(value);
}

/**
 * Сопоставляет запись совместимости с моделью: сначала как идентификатор
 * (импорт старой базы уже хранил id), затем по названию.
 */
export function resolveCompatibilityEntry(
  modelIds: Set<string>,
  index: Map<string, string>,
  entry: string
): string | undefined {
  const value = String(entry).trim();
  if (!value) return undefined;
  if (modelIds.has(value)) return value;
  return resolveModelId(index, value);
}

/** Порог минимального запаса считается только если он задан. */
export function isLowStock(c: { stock: number; minStock: number }): boolean {
  return c.minStock > 0 && c.stock <= c.minStock;
}

/**
 * Расходник подходит модели, если в списке совместимости указан
 * идентификатор модели, либо её название (с брендом или без).
 */
export function consumableMatchesModel(consumable: Consumable, model: PrinterModel): boolean {
  if (!consumable.compatibleModels?.length) return false;
  const full = `${model.brand} ${model.name}`.trim().toLowerCase();
  const bare = model.name.trim().toLowerCase();
  return consumable.compatibleModels.some((entry) => {
    const v = String(entry).trim().toLowerCase();
    if (!v) return false;
    return v === model.id || v === full || v === bare;
  });
}

/**
 * Оборудование, которому нечего установить: для модели найдены
 * совместимые расходники (картриджи, барабаны, печки, фильтры),
 * но весь их остаток равен нулю. Модели без справочника
 * совместимости и прочие позиции типа «другое» не учитываются.
 */
export function printersNeedingCartridge(
  printers: Printer[],
  consumables: Consumable[],
  models: PrinterModel[]
): Printer[] {
  const cartridgeTypes: Consumable['type'][] = ['toner', 'drum', 'fuser', 'filter'];
  const byId = new Map(models.map((m) => [m.id, m]));
  const byKey = new Map<string, string>();
  for (const m of models) {
    byKey.set(`${m.brand} ${m.name}`.trim().toLowerCase(), m.id);
    const bare = m.name.trim().toLowerCase();
    if (!byKey.has(bare)) byKey.set(bare, m.id);
  }

  const stockByModel = new Map<string, number>();
  const knownModels = new Set<string>();
  for (const c of consumables) {
    if (!cartridgeTypes.includes(c.type)) continue;
    for (const entry of c.compatibleModels || []) {
      const value = String(entry).trim().toLowerCase();
      const modelId = byId.has(String(entry)) ? String(entry) : byKey.get(value);
      if (!modelId) continue;
      knownModels.add(modelId);
      stockByModel.set(modelId, (stockByModel.get(modelId) ?? 0) + Math.max(0, c.stock));
    }
  }

  return printers.filter(
    (p) =>
      p.status === 'active' &&
      knownModels.has(p.modelId) &&
      (stockByModel.get(p.modelId) ?? 0) <= 0
  );
}
