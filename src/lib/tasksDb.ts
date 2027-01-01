import type { Task } from '@/types';
import { udbAppUpsert, udbAppDelete } from './udbAppStore';

/**
 * Локальная база задач (заметок) администратора.
 * Хранится отдельно от основного хранилища (printstore).
 * Дублируется в .udb (таблица AppTasks).
 */
const DB_NAME = 'ITBASE_TASKS_DB';
const DB_VERSION = 1;
const STORE = 'tasks';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('priority', 'priority', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('dueDate', 'dueDate', { unique: false });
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

/** Все задачи, сортировка: просроченные и срочные сверху. */
export async function getTasks(): Promise<Task[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as Task[]) ?? [];
      // Сортировка: сначала выполненные (в конце), затем по дате срока (ближайшие сверху),
      // затем по приоритету (срочные сверху), затем по дате создания (новые сверху).
      const priorityOrder: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
      const now = new Date().toISOString().slice(0, 10);
      all.sort((a, b) => {
        // Выполненные — в конец
        const aDone = a.status === 'done' ? 1 : 0;
        const bDone = b.status === 'done' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        // Просроченные (dueDate < today) — выше
        const aOverdue = a.dueDate && a.dueDate < now && a.status !== 'done' ? 1 : 0;
        const bOverdue = b.dueDate && b.dueDate < now && b.status !== 'done' ? 1 : 0;
        if (aOverdue !== bOverdue) return bOverdue - aOverdue;
        // По дате срока (ближайшие сверху)
        const aDue = a.dueDate || '9999-12-31';
        const bDue = b.dueDate || '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);
        // По приоритету
        const ap = priorityOrder[a.priority] ?? 2;
        const bp = priorityOrder[b.priority] ?? 2;
        if (ap !== bp) return ap - bp;
        // По дате создания (новые сверху)
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      resolve(all);
    };
    req.onerror = () => reject(req.error);
  });
}

/** Сохранить задачу (создать или обновить). */
export async function saveTask(task: Task): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(task);
    tx.oncomplete = () => {
      void udbAppUpsert('AppTasks', task.id, task);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/** Удалить задачу. */
export async function deleteTask(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => {
      void udbAppDelete('AppTasks', id);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/** Заменить все задачи (при синхронизации с UDB). */
export async function replaceTasks(list: Task[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.clear();
    for (const t of list) store.put(t);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Сгенерировать ID задачи. */
export function generateTaskId(): string {
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
