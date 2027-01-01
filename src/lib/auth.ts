/**
 * Авторизация: хэширование паролей и нормализация ФИО/названий отделов.
 * Пароли не хранятся в открытом виде: в учётной записи лежат случайная соль
 * и SHA-256 от «соль + пароль».
 */

/** Приводит ФИО или название отдела к виду для сравнения. */
export function normalizeName(value: string | undefined | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ');
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Случайная соль (16 байт в hex). */
export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 от соли и пароля. При отсутствии Web Crypto — простой детерминированный хэш. */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`itinfo:${salt}:${password}`);
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', data);
      return toHex(digest);
    } catch {
      /* переходим к резервному варианту */
    }
  }
  let h = 0x811c9dc5;
  for (const b of data) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export async function verifyPassword(password: string, salt: string, hash: string): Promise<boolean> {
  return (await hashPassword(password, salt)) === hash;
}

/**
 * Проверка адреса почты. Требует «локальную часть», «собачку», домен с точкой
 * и не менее двух букв в зоне: «name@nmicr.ru» — да, «name@ru», «1@2»,
 * «name@@nmicr.ru», «name@nmicr..ru», «name @nmicr.ru» — нет.
 */
export function isValidEmail(email: string): boolean {
  const value = email.trim();
  if (!/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9]([A-Za-z0-9\-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9\-]*[A-Za-z0-9])?)+$/.test(value)) return false;
  // В зоне (последней части после точки) не меньше двух букв: отсекает «name@nmicr.c»
  const zone = value.slice(value.lastIndexOf('.') + 1);
  return /^[A-Za-z]{2,}$/.test(zone);
}

/**
 * Проверка логина: не короче 5 символов, латиница/цифры/точка/дефис/подчёркивание,
 * не только цифры (одна цифра или набор цифр — не логин), начинается с буквы,
 * без двух точек и дефисов подряд, не длиннее 32 символов.
 */
export function isValidLogin(login: string): boolean {
  const value = login.trim();
  if (value.length < 5 || value.length > 32) return false;
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(value)) return false;
  if (/^\d+$/.test(value)) return false; // только цифры
  if (/[._-]{2}/.test(value)) return false; // «a..b», «a__b», «a--b»
  return true;
}

/** Минимальная длина логина — используется в подсказках интерфейса. */
export const MIN_LOGIN_LENGTH = 5;

/** Алфавит временного пароля без похожих символов (0/O, 1/l/I). */
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** Временный пароль для восстановления доступа: 10 случайных символов. */
export function generateTempPassword(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => TEMP_ALPHABET[b % TEMP_ALPHABET.length]).join('');
}
