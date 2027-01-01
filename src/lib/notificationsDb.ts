import type { AppNotification } from '@/types';
import { udbAppUpsert, udbAppDelete } from './udbAppStore';

/**
 * Локальная база уведомлений о бронированиях.
 * Хранится отдельно от расписания (ITSCHEDULE_NIIURO_DB), чтобы не менять
 * формат базы помещений и броней.
 * Дублируется в .udb (таблица AppNotifications).
 */
const DB_NAME = 'ITBASE_NOTIFICATIONS_DB';
const DB_VERSION = 1;
const STORE = 'notifications';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

/** Все уведомления, новые сверху. */
export async function getNotifications(): Promise<AppNotification[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readonly');
    const req = t.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as AppNotification[]) ?? [];
      resolve([...all].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Создать или обновить уведомление. */
export async function saveNotification(n: AppNotification): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(n);
    t.oncomplete = () => {
      void udbAppUpsert('AppNotifications', n.id, n);
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

/** Удалить уведомления по списку id. */
export async function deleteNotifications(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const store = t.objectStore(STORE);
    for (const id of ids) store.delete(id);
    t.oncomplete = () => {
      for (const id of ids) void udbAppDelete('AppNotifications', id);
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

/** Заменить все уведомления (при синхронизации с UDB). */
export async function replaceNotifications(list: AppNotification[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const store = t.objectStore(STORE);
    store.clear();
    for (const n of list) store.put(n);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
