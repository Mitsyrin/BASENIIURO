/**
 * Абстрактный слой данных.
 *
 * Работает с Firebase (Firestore) по умолчанию.
 * При отсутствии конфигурации Firebase автоматически переходит на localStorage.
 *
 * Чтобы подключить DLL вместо/вместе с Firebase,
 * замените реализацию в классах PrinterDb и ConsumableDb
 * на вызовы через electronAPI.dllCall.
 */

import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  query,
  orderBy,
} from 'firebase/firestore';

import { firebaseConfig } from './firebase';
import { accountsAvailable, writeSharedDepartments } from './accounts';
import { getUdbPath, getUdbPass, udbAvailable } from './udbSync';
import { CAT_PRINTERS } from '../types';
import type {
  AppUser, Printer, Consumable, ConsumableTypeItem, PrinterModel, Operation, Category, Department, SparePart,
  ResponsiblePerson, ResponsibleRole,
} from '../types';

// ---- Утилиты ----

function now(): string {
  return new Date().toISOString();
}

function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- Локальное хранилище: IndexedDB + синхронный кэш ----
//
// У localStorage квота ~10 МБ в UTF-16: полная база (≈5 000 операций и
// ≈1 000 единиц оборудования) её превышает — setItem начинал бросать
// QuotaExceededError и импорт из .udb «зависал» на середине. Таблицы поэтому
// лежат в IndexedDB (квота — гигабайты), а синхронный кэш сохраняет привычный
// синхронный API lsGet/lsSet: чтение всегда из кэша, запись в IndexedDB
// асинхронная с коротким дебаунсом (и принудительный flush перед reload).

const IDB_NAME = 'printstore';
const IDB_STORE = 'kv';
/** Табличные ключи, переносимые из localStorage в IndexedDB при первом запуске. */
const TABLE_KEYS = [
  'printerModels', 'printers', 'consumables', 'spareParts', 'operations',
  'categories', 'departments', 'responsibles', 'consumableTypes',
] as const;

const memCache = new Map<string, string>();
const dirtyKeys = new Set<string>();
let idb: IDBDatabase | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(): Promise<Array<[string, string]>> {
  return new Promise((resolve, reject) => {
    const tx = idb!.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const keysReq = store.getAllKeys();
    const valsReq = store.getAll();
    tx.oncomplete = () => {
      const keys = keysReq.result as IDBValidKey[];
      const vals = valsReq.result as string[];
      const out: Array<[string, string]> = [];
      for (let i = 0; i < keys.length; i++) {
        if (typeof vals[i] === 'string') out.push([String(keys[i]), vals[i] as string]);
      }
      resolve(out);
    };
    tx.onerror = () => reject(tx.error);
  });
}

function idbPut(key: string, value: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = idb!.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Загружает таблицы из IndexedDB в кэш и переносит старые данные из localStorage.
 * Вызывается ОДИН раз до рендера приложения (main.tsx).
 */
export async function initLocalStore(): Promise<void> {
  try {
    idb = await openIdb();
    for (const [k, v] of await idbGetAll()) memCache.set(k, v);
    for (const key of TABLE_KEYS) {
      const lsKey = `ps_${key}`;
      const raw = localStorage.getItem(lsKey);
      if (raw === null) continue;
      if (!memCache.has(lsKey)) {
        memCache.set(lsKey, raw);
        await idbPut(lsKey, raw);
      }
      // Данные в IndexedDB — освобождаем квоту localStorage
      localStorage.removeItem(lsKey);
    }
  } catch (err) {
    console.error('IndexedDB недоступен, продолжаем на localStorage:', err);
    idb = null;
  }
  window.addEventListener('beforeunload', () => { void flushLocalStore(); });
}

/** Принудительно пишет изменённые таблицы в IndexedDB (перед reload/закрытием). */
export async function flushLocalStore(): Promise<void> {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  const keys = [...dirtyKeys];
  if (keys.length === 0) return;
  for (const key of keys) {
    const raw = memCache.get(key);
    if (raw === undefined) continue;
    if (idb) {
      try { await idbPut(key, raw); dirtyKeys.delete(key); }
      catch (err) { console.error('Не удалось сохранить ' + key + ' в IndexedDB:', err); }
    } else {
      // Аварийный путь: IndexedDB недоступен — пишем в localStorage как раньше
      try { localStorage.setItem(key, raw); dirtyKeys.delete(key); } catch { /* квота */ }
    }
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; void flushLocalStore(); }, 80);
}

// ---- Общее хранилище справочника отделов ----

/**
 * Справочник отделов в общем файле (accounts.json) НЕ источник истины:
 * в ITBASENIIURO отделы приходят только из базы .udb. Локальные отделы
 * по-прежнему выгружаются в общий файл (для ITSTOREVIEWER).
 * Учётные записи хранятся ТОЛЬКО в базе .udb (таблица AppUsers) —
 * локальных копий и общего файла для пользователей больше нет.
 */
function pushSharedDepartments(): void {
  if (!accountsAvailable()) return;
  void writeSharedDepartments(lsGet<Department>('departments'));
}

function lsGet<T>(key: string): T[] {
  try {
    const raw = memCache.get(`ps_${key}`) ?? localStorage.getItem(`ps_${key}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function lsSet<T>(key: string, items: T[]) {
  const raw = JSON.stringify(items);
  memCache.set(`ps_${key}`, raw);
  dirtyKeys.add(`ps_${key}`);
  scheduleFlush();
}

/** Есть ли хоть какие-то сохранённые данные (для автоимпорта встроенной базы). */
export function hasLocalData(): boolean {
  return memCache.has('ps_printers') || localStorage.getItem('ps_printers') !== null;
}

/**
 * Стирает таблицы, которые наполняются импортом из базы .udb: оборудование,
 * модели, расходники, операции и ответственных. Справочник отделов чистится
 * отдельно (DepartmentDb.replaceAll), чтобы обновить общий файл аккаунтов.
 * Расписание, помещения, категории, типы расходников и учётные записи не трогает.
 */
export async function clearUdbImportedData(): Promise<void> {
  for (const key of ['printerModels', 'printers', 'consumables', 'operations', 'responsibles']) {
    lsSet(key, []);
  }
  await flushLocalStore();
}

/**
 * Пакетное добавление в localStorage: список читается и пишется ОДИН раз.
 * replaceAll-подобный вызов на каждую запись давал O(n²) и полностью
 * вешал окно приложения при импорте тысяч записей из .udb.
 */
function lsAddMany<T extends { id: string }>(key: string, list: T[], prepend = false) {
  if (list.length === 0) return;
  const items = lsGet<T>(key);
  if (prepend) items.unshift(...list);
  else items.push(...list);
  lsSet(key, items);
}

// ---- Firebase-клиент ----

let db: ReturnType<typeof getFirestore> | null = null;

function getDb() {
  if (!db && firebaseConfig.projectId) {
    const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
    db = getFirestore(app);
  }
  return db;
}

// ===================== PRINTER MODELS =====================

export const PrinterModelDb = {
  async getAll(): Promise<PrinterModel[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'printerModels'), orderBy('name')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as PrinterModel));
    }
    return lsGet<PrinterModel>('printerModels');
  },

  async create(data: Omit<PrinterModel, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<PrinterModel, 'id' | 'createdAt' | 'updatedAt'>>): Promise<PrinterModel> {
    const item: PrinterModel = { ...data, id: data.id || genId(), createdAt: data.createdAt || now(), updatedAt: data.updatedAt || now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'printerModels', item.id), item);
    } else {
      const items = lsGet<PrinterModel>('printerModels');
      items.push(item);
      lsSet('printerModels', items);
    }
    return item;
  },

  /** Пакетное создание (импорт из .udb): одна запись в хранилище вместо N. */
  async createMany(list: Array<Omit<PrinterModel, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<PrinterModel, 'id' | 'createdAt' | 'updatedAt'>>>): Promise<PrinterModel[]> {
    if (list.length === 0) return [];
    const ts = now();
    const items: PrinterModel[] = list.map((data) => ({
      ...data, id: data.id || genId(), createdAt: data.createdAt || ts, updatedAt: data.updatedAt || ts,
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'printerModels', item.id), item);
    } else {
      lsAddMany('printerModels', items);
    }
    return items;
  },

  async update(id: string, data: Partial<PrinterModel>): Promise<PrinterModel> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'printerModels', id), updated);
      const snap = await getDoc(doc(d, 'printerModels', id));
      return { id, ...snap.data() } as PrinterModel;
    }
    const items = lsGet<PrinterModel>('printerModels');
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...data, updatedAt: now() };
      lsSet('printerModels', items);
    }
    return items[idx] || ({} as PrinterModel);
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'printerModels', id));
    } else {
      const items = lsGet<PrinterModel>('printerModels');
      lsSet('printerModels', items.filter((i) => i.id !== id));
    }
  },

  /** Переносит все модели из одной категории в другую одной записью. */
  async reassignCategory(fromId: string, toId: string): Promise<void> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(collection(d, 'printerModels'));
      for (const ref of snap.docs) {
        if ((ref.data().categoryId || CAT_PRINTERS) === fromId) {
          await updateDoc(ref.ref, { categoryId: toId, updatedAt: now() });
        }
      }
      return;
    }
    const items = lsGet<PrinterModel>('printerModels');
    let changed = false;
    for (const item of items) {
      if ((item.categoryId || CAT_PRINTERS) === fromId) {
        item.categoryId = toId;
        changed = true;
      }
    }
    if (changed) lsSet('printerModels', items);
  },

  /**
   * Полная перезапись списка одной операцией.
   * Нужна для атомарной миграции: повторный вызов не создаёт дублей.
   */
  async replaceAll(items: PrinterModel[]): Promise<PrinterModel[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'printerModels', item.id), item);
      return items;
    }
    lsSet('printerModels', items);
    return items;
  },
};

// ===================== PRINTERS =====================

export const PrinterDb = {
  async getAll(): Promise<Printer[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'printers'), orderBy('updatedAt', 'desc')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Printer));
    }
    return lsGet<Printer>('printers');
  },

  async get(id: string): Promise<Printer | null> {
    const d = getDb();
    if (d) {
      const snap = await getDoc(doc(d, 'printers', id));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as Printer) : null;
    }
    const items = lsGet<Printer>('printers');
    return items.find((i) => i.id === id) ?? null;
  },

  async create(data: Omit<Printer, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Printer, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Printer> {
    const item: Printer = { ...data, id: data.id || genId(), createdAt: data.createdAt || now(), updatedAt: data.updatedAt || now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'printers', item.id), item);
    } else {
      const items = lsGet<Printer>('printers');
      items.push(item);
      lsSet('printers', items);
    }
    return item;
  },

  /** Пакетное создание (импорт из .udb): одна запись в хранилище вместо N. */
  async createMany(list: Array<Omit<Printer, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Printer, 'id' | 'createdAt' | 'updatedAt'>>>): Promise<Printer[]> {
    if (list.length === 0) return [];
    const ts = now();
    const items: Printer[] = list.map((data) => ({
      ...data, id: data.id || genId(), createdAt: data.createdAt || ts, updatedAt: data.updatedAt || ts,
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'printers', item.id), item);
    } else {
      lsAddMany('printers', items);
    }
    return items;
  },

  async update(id: string, data: Partial<Printer>): Promise<Printer> {
    const item = await this.get(id);
    if (!item) throw new Error('Printer not found');
    const updated = { ...item, ...data, updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'printers', id), updated);
    } else {
      const items = lsGet<Printer>('printers');
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) { items[idx] = updated; lsSet('printers', items); }
    }
    return updated;
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'printers', id));
    } else {
      const items = lsGet<Printer>('printers');
      lsSet('printers', items.filter((i) => i.id !== id));
    }
  },

  /** Переносит всё оборудование из одной категории в другую одной записью. */
  async reassignCategory(fromId: string, toId: string): Promise<void> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(collection(d, 'printers'));
      for (const ref of snap.docs) {
        if ((ref.data().categoryId || CAT_PRINTERS) === fromId) {
          await updateDoc(ref.ref, { categoryId: toId, updatedAt: now() });
        }
      }
      return;
    }
    const items = lsGet<Printer>('printers');
    let changed = false;
    for (const item of items) {
      if ((item.categoryId || CAT_PRINTERS) === fromId) {
        item.categoryId = toId;
        changed = true;
      }
    }
    if (changed) lsSet('printers', items);
  },

  /** Снимает привязку к отделу у всего оборудования этого отдела. */
  async clearDepartment(departmentId: string): Promise<void> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(collection(d, 'printers'));
      for (const ref of snap.docs) {
        if (ref.data().departmentId === departmentId) {
          await updateDoc(ref.ref, { departmentId: '', updatedAt: now() });
        }
      }
      return;
    }
    const items = lsGet<Printer>('printers');
    let changed = false;
    for (const item of items) {
      if (item.departmentId === departmentId) {
        item.departmentId = '';
        changed = true;
      }
    }
    if (changed) lsSet('printers', items);
  },

  /**
   * Полная перезапись списка одной операцией.
   * Нужна для атомарной миграции: повторный вызов не создаёт дублей.
   */
  async replaceAll(items: Printer[]): Promise<Printer[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'printers', item.id), item);
      return items;
    }
    lsSet('printers', items);
    return items;
  },
};

// ===================== CONSUMABLES =====================

export const ConsumableDb = {
  async getAll(): Promise<Consumable[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'consumables'), orderBy('updatedAt', 'desc')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Consumable));
    }
    return lsGet<Consumable>('consumables');
  },

  async get(id: string): Promise<Consumable | null> {
    const d = getDb();
    if (d) {
      const snap = await getDoc(doc(d, 'consumables', id));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as Consumable) : null;
    }
    const items = lsGet<Consumable>('consumables');
    return items.find((i) => i.id === id) ?? null;
  },

  async create(data: Omit<Consumable, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Consumable, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Consumable> {
    const item: Consumable = { ...data, id: data.id || genId(), createdAt: data.createdAt || now(), updatedAt: data.updatedAt || now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'consumables', item.id), item);
    } else {
      const items = lsGet<Consumable>('consumables');
      items.push(item);
      lsSet('consumables', items);
    }
    return item;
  },

  /** Пакетное создание (импорт из .udb): одна запись в хранилище вместо N. */
  async createMany(list: Array<Omit<Consumable, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Consumable, 'id' | 'createdAt' | 'updatedAt'>>>): Promise<Consumable[]> {
    if (list.length === 0) return [];
    const ts = now();
    const items: Consumable[] = list.map((data) => ({
      ...data, id: data.id || genId(), createdAt: data.createdAt || ts, updatedAt: data.updatedAt || ts,
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'consumables', item.id), item);
    } else {
      lsAddMany('consumables', items);
    }
    return items;
  },

  async update(id: string, data: Partial<Consumable>): Promise<Consumable> {
    const item = await this.get(id);
    if (!item) throw new Error('Consumable not found');
    const updated = { ...item, ...data, updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'consumables', id), updated);
    } else {
      const items = lsGet<Consumable>('consumables');
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) { items[idx] = updated; lsSet('consumables', items); }
    }
    return updated;
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'consumables', id));
    } else {
      const items = lsGet<Consumable>('consumables');
      lsSet('consumables', items.filter((i) => i.id !== id));
    }
  },

  /**
   * Полная перезапись списка одной операцией.
   * Нужна для атомарной миграции: повторный вызов не создаёт дублей.
   */
  async replaceAll(items: Consumable[]): Promise<Consumable[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'consumables', item.id), item);
      return items;
    }
    lsSet('consumables', items);
    return items;
  },

  /** Переносит все расходники из одного типа в другой. */
  async reassignType(fromId: string, toId: string): Promise<void> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(collection(d, 'consumables'));
      for (const ref of snap.docs) {
        if (ref.data().type === fromId) {
          await updateDoc(ref.ref, { type: toId, updatedAt: now() });
        }
      }
      return;
    }
    const items = lsGet<Consumable>('consumables');
    let changed = false;
    for (const item of items) {
      if (item.type === fromId) {
        item.type = toId;
        changed = true;
      }
    }
    if (changed) lsSet('consumables', items);
  },
};

// ===================== SPARE PARTS =====================

export const SparePartDb = {
  async getAll(): Promise<SparePart[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'spareParts'), orderBy('updatedAt', 'desc')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as SparePart));
    }
    return lsGet<SparePart>('spareParts');
  },

  async get(id: string): Promise<SparePart | null> {
    const d = getDb();
    if (d) {
      const snap = await getDoc(doc(d, 'spareParts', id));
      return snap.exists() ? ({ id: snap.id, ...snap.data() } as SparePart) : null;
    }
    const items = lsGet<SparePart>('spareParts');
    return items.find((i) => i.id === id) ?? null;
  },

  async create(data: Omit<SparePart, 'id' | 'createdAt' | 'updatedAt'>): Promise<SparePart> {
    const item: SparePart = { ...data, id: genId(), createdAt: now(), updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'spareParts', item.id), item);
    } else {
      const items = lsGet<SparePart>('spareParts');
      items.push(item);
      lsSet('spareParts', items);
    }
    return item;
  },

  async update(id: string, data: Partial<SparePart>): Promise<SparePart> {
    const item = await this.get(id);
    if (!item) throw new Error('Spare part not found');
    const updated = { ...item, ...data, updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'spareParts', id), updated);
    } else {
      const items = lsGet<SparePart>('spareParts');
      const idx = items.findIndex((i) => i.id === id);
      if (idx >= 0) { items[idx] = updated; lsSet('spareParts', items); }
    }
    return updated;
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'spareParts', id));
    } else {
      const items = lsGet<SparePart>('spareParts');
      lsSet('spareParts', items.filter((i) => i.id !== id));
    }
  },

  /** Полная перезапись списка одной операцией (миграции). */
  async replaceAll(items: SparePart[]): Promise<SparePart[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'spareParts', item.id), item);
      return items;
    }
    lsSet('spareParts', items);
    return items;
  },
};

// ===================== CONSUMABLE TYPES =====================

export const ConsumableTypeDb = {
  async getAll(): Promise<ConsumableTypeItem[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'consumableTypes'), orderBy('name')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as ConsumableTypeItem));
    }
    return lsGet<ConsumableTypeItem>('consumableTypes');
  },

  async ensureDefaults(
    defaults: Array<Pick<ConsumableTypeItem, 'id' | 'name'>>
  ): Promise<ConsumableTypeItem[]> {
    const existing = await this.getAll();
    if (existing.length > 0) return existing;
    const items = defaults.map((d) => ({
      ...d,
      createdAt: now(),
      updatedAt: now(),
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'consumableTypes', item.id), item);
    } else {
      lsSet('consumableTypes', items);
    }
    return items;
  },

  /** Полная перезапись списка одной операцией (автоимпорт встроенной базы). */
  async replaceAll(items: ConsumableTypeItem[]): Promise<ConsumableTypeItem[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'consumableTypes', item.id), item);
      return items;
    }
    lsSet('consumableTypes', items);
    return items;
  },

  async create(data: Omit<ConsumableTypeItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<ConsumableTypeItem> {
    const item: ConsumableTypeItem = { ...data, id: genId(), createdAt: now(), updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'consumableTypes', item.id), item);
    } else {
      const items = lsGet<ConsumableTypeItem>('consumableTypes');
      items.push(item);
      lsSet('consumableTypes', items);
    }
    return item;
  },

  async update(id: string, data: Partial<ConsumableTypeItem>): Promise<ConsumableTypeItem> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'consumableTypes', id), updated);
      const snap = await getDoc(doc(d, 'consumableTypes', id));
      return { id, ...snap.data() } as ConsumableTypeItem;
    }
    const items = lsGet<ConsumableTypeItem>('consumableTypes');
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...data, updatedAt: now() };
      lsSet('consumableTypes', items);
    }
    return items[idx] || ({} as ConsumableTypeItem);
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'consumableTypes', id));
    } else {
      const items = lsGet<ConsumableTypeItem>('consumableTypes');
      lsSet('consumableTypes', items.filter((i) => i.id !== id));
    }
  },
};

// ===================== OPERATIONS =====================

export const OperationDb = {
  async getAll(): Promise<Operation[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'operations'), orderBy('performedAt', 'desc')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Operation));
    }
    return lsGet<Operation>('operations');
  },

  async getByPrinter(printerId: string): Promise<Operation[]> {
    const all = await this.getAll();
    return all.filter((op) => op.printerId === printerId);
  },

  async create(data: Omit<Operation, 'id'> & { id?: string }): Promise<Operation> {
    const item: Operation = { ...data, id: data.id || genId() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'operations', item.id), item);
    } else {
      const items = lsGet<Operation>('operations');
      items.unshift(item);
      lsSet('operations', items);
    }
    return item;
  },

  /** Пакетное создание операций (импорт из .udb): одна запись в хранилище вместо N. */
  async createMany(list: Array<Omit<Operation, 'id'> & { id?: string }>): Promise<Operation[]> {
    if (list.length === 0) return [];
    const items: Operation[] = list.map((data) => ({ ...data, id: data.id || genId() }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'operations', item.id), item);
    } else {
      // Как и поштучное создание: свежие операции в начале списка
      lsAddMany('operations', items.slice().reverse(), true);
    }
    return items;
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'operations', id));
    } else {
      const items = lsGet<Operation>('operations');
      lsSet('operations', items.filter((i) => i.id !== id));
    }
  },

  /** Полная перезапись списка одной операцией (автоимпорт встроенной базы). */
  async replaceAll(items: Operation[]): Promise<Operation[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'operations', item.id), item);
      return items;
    }
    lsSet('operations', items);
    return items;
  },

  async update(id: string, data: Partial<Operation>): Promise<Operation> {
    const d = getDb();
    if (d) {
      await updateDoc(doc(d, 'operations', id), data);
      // Возвращаем обновлённый документ из Firestore
      const snap = await getDoc(doc(d, 'operations', id));
      if (snap.exists()) return { id: snap.id, ...snap.data() } as Operation;
      // Fallback — пересоздаём из данных
    }
    const items = lsGet<Operation>('operations');
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error(`Operation ${id} not found`);
    items[idx] = { ...items[idx], ...data };
    lsSet('operations', items);
    return items[idx];
  },
};

// ===================== CATEGORIES =====================

export const CategoryDb = {
  async getAll(): Promise<Category[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'categories'), orderBy('name')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Category));
    }
    return lsGet<Category>('categories');
  },

  async ensureDefaults(
    defaults: Array<Pick<Category, 'id' | 'name' | 'kind'>>
  ): Promise<Category[]> {
    const existing = await this.getAll();
    if (existing.length > 0) return existing;
    const items = defaults.map((d) => ({
      ...d,
      createdAt: now(),
      updatedAt: now(),
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'categories', item.id), item);
    } else {
      lsSet('categories', items);
    }
    return items;
  },

  /**
   * Добавляет недостающие категории с фиксированными id, не трогая существующие.
   * Нужна для автоматического создания категорий из примечаний моделей.
   */
  async ensureMany(
    defaults: Array<Pick<Category, 'id' | 'name' | 'kind'>>
  ): Promise<Category[]> {
    const existing = await this.getAll();
    const known = new Set(existing.map((c) => c.id));
    const missing = defaults.filter((d) => !known.has(d.id));
    if (missing.length === 0) return existing;
    const timestamp = now();
    const created: Category[] = missing.map((d) => ({
      ...d,
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    const d = getDb();
    if (d) {
      for (const item of created) await setDoc(doc(d, 'categories', item.id), item);
    } else {
      lsSet('categories', [...existing, ...created]);
    }
    return [...existing, ...created];
  },

  /** Полная перезапись списка одной операцией (автоимпорт встроенной базы). */
  async replaceAll(items: Category[]): Promise<Category[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'categories', item.id), item);
      return items;
    }
    lsSet('categories', items);
    return items;
  },

  async create(data: Omit<Category, 'id' | 'createdAt' | 'updatedAt'>): Promise<Category> {
    const item: Category = { ...data, id: genId(), createdAt: now(), updatedAt: now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'categories', item.id), item);
    } else {
      const items = lsGet<Category>('categories');
      items.push(item);
      lsSet('categories', items);
    }
    return item;
  },

  async update(id: string, data: Partial<Category>): Promise<Category> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'categories', id), updated);
      const snap = await getDoc(doc(d, 'categories', id));
      return { id, ...snap.data() } as Category;
    }
    const items = lsGet<Category>('categories');
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...data, updatedAt: now() };
      lsSet('categories', items);
    }
    return items[idx] || ({} as Category);
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'categories', id));
    } else {
      const items = lsGet<Category>('categories');
      lsSet('categories', items.filter((i) => i.id !== id));
    }
  },
};

// ===================== DEPARTMENTS =====================

export const DepartmentDb = {
  async getAll(): Promise<Department[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'departments'), orderBy('name')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Department));
    }
    return lsGet<Department>('departments');
  },

  async create(data: Omit<Department, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Department, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Department> {
    const item: Department = { ...data, id: data.id || genId(), createdAt: data.createdAt || now(), updatedAt: data.updatedAt || now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'departments', item.id), item);
    } else {
      const items = lsGet<Department>('departments');
      items.push(item);
      lsSet('departments', items);
      pushSharedDepartments();
    }
    return item;
  },

  /** Пакетное создание отделов (импорт из .udb). */
  async createMany(list: Array<Omit<Department, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Department, 'id' | 'createdAt' | 'updatedAt'>>>): Promise<Department[]> {
    if (list.length === 0) return [];
    const ts = now();
    const items: Department[] = list.map((data) => ({
      ...data, id: data.id || genId(), createdAt: data.createdAt || ts, updatedAt: data.updatedAt || ts,
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'departments', item.id), item);
    } else {
      lsAddMany('departments', items);
      pushSharedDepartments();
    }
    return items;
  },

  /**
   * Полная перезапись справочника одной операцией.
   * Нужна для атомарной миграции: повторный вызов не создаёт дублей.
   */
  async replaceAll(items: Department[]): Promise<Department[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'departments', item.id), item);
      return items;
    }
    lsSet('departments', items);
    pushSharedDepartments();
    return items;
  },

  /** Создаёт отделы из списка названий (миграция импортированной базы). */
  async seedFromNames(names: string[]): Promise<Department[]> {
    const timestamp = now();
    const items: Department[] = names.map((name) => ({
      id: genId(),
      name,
      notes: '',
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    return this.replaceAll(items);
  },

  async update(id: string, data: Partial<Department>): Promise<Department> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'departments', id), updated);
      const snap = await getDoc(doc(d, 'departments', id));
      return { id, ...snap.data() } as Department;
    }
    const items = lsGet<Department>('departments');
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...data, updatedAt: now() };
      lsSet('departments', items);
      pushSharedDepartments();
    }
    return items[idx] || ({} as Department);
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'departments', id));
    } else {
      const items = lsGet<Department>('departments');
      lsSet('departments', items.filter((i) => i.id !== id));
      pushSharedDepartments();
    }
  },
};

// ===================== RESPONSIBLES =====================

export const ResponsibleDb = {
  async getAll(): Promise<ResponsiblePerson[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(query(collection(d, 'responsibles'), orderBy('fullName')));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as ResponsiblePerson));
    }
    return lsGet<ResponsiblePerson>('responsibles');
  },

  async create(data: Omit<ResponsiblePerson, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<ResponsiblePerson, 'id' | 'createdAt' | 'updatedAt'>>): Promise<ResponsiblePerson> {
    const item: ResponsiblePerson = { ...data, id: data.id || genId(), createdAt: data.createdAt || now(), updatedAt: data.updatedAt || now() };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'responsibles', item.id), item);
    } else {
      const items = lsGet<ResponsiblePerson>('responsibles');
      items.push(item);
      lsSet('responsibles', items);
    }
    return item;
  },

  /** Пакетное создание сотрудников (импорт из .udb). */
  async createMany(list: Array<Omit<ResponsiblePerson, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<ResponsiblePerson, 'id' | 'createdAt' | 'updatedAt'>>>): Promise<ResponsiblePerson[]> {
    if (list.length === 0) return [];
    const ts = now();
    const items: ResponsiblePerson[] = list.map((data) => ({
      ...data, id: data.id || genId(), createdAt: data.createdAt || ts, updatedAt: data.updatedAt || ts,
    }));
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'responsibles', item.id), item);
    } else {
      lsAddMany('responsibles', items);
    }
    return items;
  },

  async replaceAll(items: ResponsiblePerson[]): Promise<ResponsiblePerson[]> {
    const d = getDb();
    if (d) {
      for (const item of items) await setDoc(doc(d, 'responsibles', item.id), item);
      return items;
    }
    lsSet('responsibles', items);
    return items;
  },

  async seedFromEntries(entries: { fullName: string; role: ResponsibleRole }[]): Promise<ResponsiblePerson[]> {
    const timestamp = now();
    const items: ResponsiblePerson[] = entries.map(({ fullName, role }) => ({
      id: genId(),
      fullName,
      position: '',
      role,
      notes: '',
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    return this.replaceAll(items);
  },

  async update(id: string, data: Partial<ResponsiblePerson>): Promise<ResponsiblePerson> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'responsibles', id), updated);
      const snap = await getDoc(doc(d, 'responsibles', id));
      return { id, ...snap.data() } as ResponsiblePerson;
    }
    const items = lsGet<ResponsiblePerson>('responsibles');
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...data, updatedAt: now() };
      lsSet('responsibles', items);
    }
    return items[idx] || ({} as ResponsiblePerson);
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'responsibles', id));
    } else {
      const items = lsGet<ResponsiblePerson>('responsibles');
      lsSet('responsibles', items.filter((i) => i.id !== id));
    }
  },
};

// ===================== USERS (АВТОРИЗАЦИЯ) =====================

export const UserDb = {
  /**
   * Учётные записи читаются ТОЛЬКО из базы .udb (таблица AppUsers).
   * Локальный кэш ('users') источником не является: он общий для всех баз
   * и приводил к тому, что пользователи «переезжали» из одной базы в другую.
   */
  async getAll(): Promise<AppUser[]> {
    const d = getDb();
    if (d) {
      const snap = await getDocs(collection(d, 'users'));
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as AppUser));
    }
    if (udbAvailable() && window.electronAPI?.udbRead) {
      try {
        const path = getUdbPath();
        const pass = getUdbPass();
        const res = await window.electronAPI.udbRead(path, pass, ['AppUsers']);
        const rows = (res as any)?.tables?.AppUsers ?? [];
        if (rows.length > 0) {
          return rows.map((r: any) => ({
            id: String(r.ID ?? r.Login ?? ''),
            login: r.Login ?? '',
            passwordHash: r.PasswordHash ?? '',
            passwordSalt: r.PasswordSalt ?? '',
            email: r.Email ?? '',
            fullName: r.FullName ?? '',
            position: r.Position ?? '',
            departmentIds: r.DepartmentIds ? String(r.DepartmentIds).split(',').filter(Boolean) : [],
            departmentNames: r.DepartmentNames ? String(r.DepartmentNames).split(',').filter(Boolean) : [],
            role: (r.Role ?? 'user') as AppUser['role'],
            status: (r.Status ?? 'approved') as AppUser['status'],
            createdAt: r.CreatedAt ?? now(),
            updatedAt: r.UpdatedAt ?? now(),
            approvedAt: r.ApprovedAt || undefined,
            approvedBy: r.ApprovedBy || undefined,
            mustChangePassword: r.MustChangePassword === true || r.MustChangePassword === 1,
            resetRequestedAt: r.ResetRequestedAt || undefined,
            resetStatus: r.ResetStatus || undefined,
            tempPasswordPlain: r.TempPasswordPlain || undefined,
            tempPasswordIssuedAt: r.TempPasswordIssuedAt || undefined,
          }));
        }
        // Таблица AppUsers пуста — пользователей в базе нет
        return [];
      } catch {
        // Если не удалось прочитать базу — пользователей нет (без UDB работа невозможна)
        return [];
      }
    }
    return [];
  },

  /** Заменяет локальный кэш учётных записей списком из UDB (кэш не источник истины). */
  replaceUsers(list: AppUser[]): void {
    lsSet('users', list);
  },

  async create(data: Omit<AppUser, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<AppUser, 'id' | 'createdAt' | 'updatedAt'>>): Promise<AppUser> {
    const item: AppUser = {
      ...data,
      id: data.id || genId(),
      createdAt: data.createdAt || now(),
      updatedAt: data.updatedAt || now(),
    };
    const d = getDb();
    if (d) {
      await setDoc(doc(d, 'users', item.id), item);
    } else {
      // Если подключена UDB — пишем туда
      if (udbAvailable() && (window.electronAPI as any)?.udbSaveUser) {
        try {
          const path = getUdbPath();
          const pass = getUdbPass();
          const res = await (window.electronAPI as any).udbSaveUser(path, pass, item, true);
          if (res && res.ok === false) {
            console.error('Не удалось записать учётную запись в базу .udb:', res.error || res.errors);
          }
        } catch (err) {
          console.error('Ошибка записи учётной записи в базу .udb:', err);
        }
      }
      const items = lsGet<AppUser>('users');
      items.push(item);
      lsSet('users', items);
    }
    return item;
  },

  async update(id: string, data: Partial<AppUser>): Promise<AppUser> {
    const d = getDb();
    if (d) {
      const updated = { ...data, updatedAt: now() };
      await updateDoc(doc(d, 'users', id), updated);
      const snap = await getDoc(doc(d, 'users', id));
      return { id, ...snap.data() } as AppUser;
    }
    // Источник истины — база .udb: берём текущую запись оттуда, а не из кэша.
    const current = (await UserDb.getAll()).find((u) => u.id === id);
    if (!current) return {} as AppUser;
    const updated: AppUser = { ...current, ...data, updatedAt: now() };
    if (udbAvailable() && (window.electronAPI as any)?.udbSaveUser) {
      try {
        const path = getUdbPath();
        const pass = getUdbPass();
        // oldLogin нужен, чтобы найти строку в базе, даже если логин меняется
        const res = await (window.electronAPI as any).udbSaveUser(path, pass, updated, false, current.login);
        if (res && res.ok === false) {
          console.error('Не удалось обновить учётную запись в базе .udb:', res.error || res.errors);
        }
      } catch (err) {
        console.error('Ошибка обновления учётной записи в базе .udb:', err);
      }
    }
    // Обновляем локальный кэш (он не источник истины)
    const cached = lsGet<AppUser>('users');
    const idx = cached.findIndex((i) => i.id === id);
    if (idx >= 0) {
      cached[idx] = updated;
      lsSet('users', cached);
    }
    return updated;
  },

  async delete(id: string): Promise<void> {
    const d = getDb();
    if (d) {
      await deleteDoc(doc(d, 'users', id));
    } else {
      // Источник истины — база .udb: логин удаляемой записи берём оттуда.
      const all = await UserDb.getAll();
      const user = all.find((i) => i.id === id) ?? lsGet<AppUser>('users').find((i) => i.id === id);
      // Если подключена UDB — удаляем оттуда
      if (udbAvailable() && (window.electronAPI as any)?.udbDeleteUser && user?.login) {
        try {
          const path = getUdbPath();
          const pass = getUdbPass();
          const res = await (window.electronAPI as any).udbDeleteUser(path, pass, user.login);
          if (res && res.ok === false) {
            console.error('Не удалось удалить учётную запись из базы .udb:', res.error || res.errors);
          }
        } catch (err) {
          console.error('Ошибка удаления учётной записи из базы .udb:', err);
        }
      }
      lsSet('users', lsGet<AppUser>('users').filter((i) => i.id !== id));
    }
  },
};
