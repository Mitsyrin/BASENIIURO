import type { EditRequest } from '@/types';
import { udbAppUpsert, udbAppDelete } from './udbAppStore';

/**
 * Локальная база заявок на редактирование данных об оборудовании.
 * Хранится отдельно от основного хранилища (printstore).
 * Дублируется в .udb (таблица AppEditRequests).
 */
const DB_NAME = 'ITBASE_EDIT_REQUESTS_DB';
const DB_VERSION = 1;
const STORE = 'requests';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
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

/** Все заявки, сортировка по дате создания (новые сверху). */
export async function getRequests(): Promise<EditRequest[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as EditRequest[]) ?? [];
      resolve([...all].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Заявки пользователя. */
export async function getRequestsByUser(userId: string): Promise<EditRequest[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('userId');
    const req = index.getAll(userId);
    req.onsuccess = () => {
      const all = (req.result as EditRequest[]) ?? [];
      resolve([...all].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Заявки со статусом pending (для админки). */
export async function getPendingRequests(): Promise<EditRequest[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('status');
    const req = index.getAll('pending');
    req.onsuccess = () => {
      const all = (req.result as EditRequest[]) ?? [];
      resolve([...all].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
    };
    req.onerror = () => reject(req.error);
  });
}

/** Создать или обновить заявку. */
export async function saveRequest(request: EditRequest): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(request);
    tx.oncomplete = () => {
      void udbAppUpsert('AppEditRequests', request.id, request);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/** Удалить заявку. */
export async function deleteRequest(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => {
      void udbAppDelete('AppEditRequests', id);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/** Заменить все заявки (при синхронизации с UDB). */
export async function replaceRequests(list: EditRequest[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.clear();
    for (const r of list) store.put(r);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Сгенерировать номер заявки (REQ-001, REQ-002, ...). */
export async function generateRequestNumber(): Promise<string> {
  const requests = await getRequests();
  const maxNum = requests.reduce((max, r) => {
    const match = r.number?.match(/REQ-(\d+)/);
    if (match) {
      const num = parseInt(match[1], 10);
      return Math.max(max, num);
    }
    return max;
  }, 0);
  const nextNum = maxNum + 1;
  return `REQ-${nextNum.toString().padStart(3, '0')}`;
}
