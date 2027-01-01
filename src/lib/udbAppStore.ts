/**
 * Хранение данных приложения (расписание, уведомления, заявки, задачи)
 * в таблицах .udb (MS Access).
 *
 * Каждая App*-таблица устроена просто: ID TEXT(80) + Data MEMO (JSON строки).
 * Так не нужно менять структуру базы при добавлении полей.
 *
 * Запись идёт в фоне (очередь, без блокировки интерфейса): основной источник
 * для чтения — локальная IndexedDB, а при импорте из .udb локальные данные
 * заменяются данными из UDB.
 */

export const UDB_PATH_KEY = 'ps_udb_path';
export const UDB_PASS_KEY = 'ps_udb_pass';

interface UdbAppApi {
  udbRead?: (path: string, password: string, tables?: string[]) => Promise<{ ok: boolean; tables?: Record<string, any[]>; error?: string }>;
  udbAppUpsert?: (path: string, password: string, table: string, id: string, json: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
  udbAppDelete?: (path: string, password: string, table: string, id: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
  udbAppBatch?: (path: string, password: string, ops: Array<{ table: string; id: string; json?: string; del?: boolean }>) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
}

function api(): UdbAppApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.electronAPI ? (w.electronAPI as UdbAppApi) : null;
}

/** Подключена ли UDB и доступна ли запись. */
export function udbAppReady(): boolean {
  const a = api();
  if (!a || !a.udbRead) return false;
  return !!localStorage.getItem(UDB_PATH_KEY);
}

function udbPath(): string {
  return localStorage.getItem(UDB_PATH_KEY) || '';
}
function udbPass(): string {
  return localStorage.getItem(UDB_PASS_KEY) || 'fhnfvjy';
}

/** Последовательная очередь: операции записи выполняются строго по одной. */
let chain: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.then(() => undefined, () => undefined);
  return p;
}

/** Дождаться, пока все отложенные записи в UDB выполнятся (перед импортом). */
export function flushUdbQueue(): Promise<void> {
  return chain.then(() => undefined, () => undefined);
}

// Electron перед закрытием окна вызывает эту функцию, чтобы дождаться записи
// в базу (см. main.ts → событие 'close').
if (typeof window !== 'undefined') {
  (window as any).__flushUdbQueue = () => flushUdbQueue();
}

/** Сохранить/обновить строку в App*-таблице UDB (в фоне, не бросает). */
export function udbAppUpsert(table: string, id: string, obj: unknown): Promise<void> {
  const a = api();
  if (!a || !a.udbAppUpsert || !udbAppReady() || !id) return Promise.resolve();
  const json = JSON.stringify(obj);
  return enqueue(async () => {
    try {
      await a.udbAppUpsert!(udbPath(), udbPass(), table, id, json);
    } catch {
      // запись в UDB не должна ломать работу приложения
    }
  });
}

/** Удалить строку из App*-таблицы UDB (в фоне, не бросает). */
export function udbAppDelete(table: string, id: string): Promise<void> {
  const a = api();
  if (!a || !a.udbAppDelete || !udbAppReady() || !id) return Promise.resolve();
  return enqueue(async () => {
    try {
      await a.udbAppDelete!(udbPath(), udbPass(), table, id);
    } catch {
      // запись в UDB не должна ломать работу приложения
    }
  });
}

/** Пакетная запись в UDB одним вызовом (для миграции/массовой замены). */
export function udbAppBatch(ops: Array<{ table: string; id: string; json?: string; del?: boolean }>): Promise<void> {
  const a = api();
  if (!a || !a.udbAppBatch || !udbAppReady() || !ops.length) return Promise.resolve();
  return enqueue(async () => {
    try {
      await a.udbAppBatch!(udbPath(), udbPass(), ops);
    } catch {
      // запись в UDB не должна ломать работу приложения
    }
  });
}

/** Заменить содержимое App*-таблицы UDB: удалить отсутствующие, записать все. */
export async function udbAppReplaceAll(table: string, items: Array<{ id: string }>, existingIds: string[]): Promise<void> {
  if (!udbAppReady()) return;
  const nextIds = new Set(items.map((i) => i.id));
  const ops: Array<{ table: string; id: string; json?: string; del?: boolean }> = [];
  for (const id of existingIds) {
    if (!nextIds.has(id)) ops.push({ table, id, del: true });
  }
  for (const item of items) {
    ops.push({ table, id: item.id, json: JSON.stringify(item) });
  }
  await udbAppBatch(ops);
}

/** Прочитать App*-таблицу UDB: возвращает массив объектов (из колонки Data). */
export async function udbAppReadTable<T = any>(table: string): Promise<T[] | null> {
  const a = api();
  if (!a || !a.udbRead || !udbAppReady()) return null;
  try {
    const res = await a.udbRead(udbPath(), udbPass(), [table]);
    if (!res?.ok || !res.tables) return null;
    const rows = res.tables[table];
    if (!Array.isArray(rows)) return [];
    const out: T[] = [];
    for (const row of rows) {
      const data = row?.Data ?? row?.DATA ?? row?.data;
      if (typeof data !== 'string' || !data.trim()) continue;
      try {
        out.push(JSON.parse(data) as T);
      } catch {
        // битую строку пропускаем
      }
    }
    return out;
  } catch {
    return null;
  }
}
