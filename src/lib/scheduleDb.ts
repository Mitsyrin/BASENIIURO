/**
 * IndexedDB-хранилище для ITSCHEDULENIIURO.
 * ДвеObject Store: rooms (помещения) и bookings (бронирования).
 *
 * Помещения и брони дублируются в .udb (таблицы AppRooms и AppBookings):
 * при каждом сохранении/удалении строка пишется в UDB, а при импорте
 * локальные данные заменяются данными из UDB.
 */

import { udbAppUpsert, udbAppDelete } from './udbAppStore';

const DB_NAME = 'ITSCHEDULE_NIIURO_DB';
const DB_VERSION = 1;

interface ScheduleDB extends IDBDatabase {}

function openDB(): Promise<ScheduleDB> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Помещения
      if (!db.objectStoreNames.contains('rooms')) {
        db.createObjectStore('rooms', { keyPath: 'id' });
      }
      // Бронирования
      if (!db.objectStoreNames.contains('bookings')) {
        const bookingStore = db.createObjectStore('bookings', { keyPath: 'id' });
        bookingStore.createIndex('roomId', 'roomId', { unique: false });
        bookingStore.createIndex('date', 'date', { unique: false });
        bookingStore.createIndex('roomIdDate', ['roomId', 'date'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/* ==================== Помещения ==================== */

export async function getRooms(): Promise<any[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('rooms', 'readonly');
    const store = tx.objectStore('rooms');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveRoom(room: any): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('rooms', 'readwrite');
    const store = tx.objectStore('rooms');
    const req = store.put(room);
    req.onsuccess = () => {
      void udbAppUpsert('AppRooms', room.id, room);
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRoom(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('rooms', 'readwrite');
    const store = tx.objectStore('rooms');
    const req = store.delete(id);
    req.onsuccess = () => {
      void udbAppDelete('AppRooms', id);
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

/** Заменить все помещения (при синхронизации с UDB). */
export async function replaceRooms(rooms: any[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('rooms', 'readwrite');
    const store = tx.objectStore('rooms');
    store.clear();
    for (const r of rooms) store.put(r);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ==================== Бронирования ==================== */

export async function getBookings(): Promise<any[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readonly');
    const store = tx.objectStore('bookings');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBooking(booking: any): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readwrite');
    const store = tx.objectStore('bookings');
    const req = store.put(booking);
    req.onsuccess = () => {
      void udbAppUpsert('AppBookings', booking.id, booking);
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBooking(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readwrite');
    const store = tx.objectStore('bookings');
    const req = store.delete(id);
    req.onsuccess = () => {
      void udbAppDelete('AppBookings', id);
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

/** Заменить все брони (при синхронизации с UDB). */
export async function replaceBookings(bookings: any[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readwrite');
    const store = tx.objectStore('bookings');
    store.clear();
    for (const b of bookings) store.put(b);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Получить бронирования по дате. */
export async function getBookingsByDate(date: string): Promise<any[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readonly');
    const store = tx.objectStore('bookings');
    const index = store.index('date');
    const req = index.getAll(date);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Получить бронирования по помещению и дате. */
export async function getBookingsByRoomAndDate(roomId: string, date: string): Promise<any[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bookings', 'readonly');
    const store = tx.objectStore('bookings');
    const index = store.index('roomIdDate');
    const req = index.getAll([roomId, date]);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Проверить пересечение бронирований для помещения и даты. */
export async function hasConflict(roomId: string, date: string, startTime: string, endTime: string, excludeId?: string): Promise<boolean> {
  const bookings = await getBookingsByRoomAndDate(roomId, date);
  for (const b of bookings) {
    if (excludeId && b.id === excludeId) continue;
    if (b.status === 'cancelled') continue;
    const s1 = timeToMinutes(startTime);
    const e1 = timeToMinutes(endTime);
    const s2 = timeToMinutes(b.startTime);
    const e2 = timeToMinutes(b.endTime);
    if (s1 < e2 && s2 < e1) return true;
  }
  return false;
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
