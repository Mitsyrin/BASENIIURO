/**
 * Общее хранилище учётных записей.
 *
 * Пользователи и справочник отделов одни и те же для ITINFONIIURO и
 * ITSCHEDULENIIURO, поэтому лежат в одном файле на диске:
 * %APPDATA%\ITNIIURO-accounts\accounts.json.
 *
 * Файлом управляет процесс Electron (IPC accounts:load / accounts:save).
 * В браузере (dev-режим) Electron нет, тогда используется localStorage —
 * база получается локальной для каждого приложения.
 */

import type { AppUser } from '@/types';

const LS_KEY = 'itniiuro_shared_accounts';

export interface SharedDepartment {
  id: string;
  name: string;
}

export interface SharedAccounts {
  users: AppUser[];
  departments: SharedDepartment[];
}

const EMPTY: SharedAccounts = { users: [], departments: [] };

/** Сведения о хранилище учётных записей (для настроек). */
export interface AccountsInfo {
  /** Текущий путь к accounts.json. */
  path: string;
  /** Выбранная папка общих данных (null — хранить только на этом компьютере). */
  sharedDir: string | null;
  /** Папка по умолчанию: %APPDATA%\ITNIIURO-accounts. */
  defaultDir: string;
}

export interface AccountsDirResult {
  ok: boolean;
  canceled?: boolean;
  info?: AccountsInfo;
  error?: string;
}

interface AccountsApi {
  accountsLoad?: () => Promise<{ ok: boolean; data?: SharedAccounts; error?: string }>;
  accountsSave?: (data: SharedAccounts) => Promise<{ ok: boolean; error?: string }>;
  accountsInfo?: () => Promise<{ ok: boolean; info?: AccountsInfo; error?: string }>;
  accountsPickDir?: () => Promise<AccountsDirResult>;
  accountsClearDir?: () => Promise<AccountsDirResult>;
}

function api(): AccountsApi | null {
  const w = (typeof window !== 'undefined' ? window.electronAPI : undefined) as AccountsApi | undefined;
  return w && typeof w.accountsLoad === 'function' ? w : null;
}

/** Общее файловое хранилище доступно (установленное приложение, Electron). */
export function accountsAvailable(): boolean {
  return api() !== null;
}

/** Сведения о хранилище учётных записей; null — в браузере или при ошибке. */
export async function getAccountsInfo(): Promise<AccountsInfo | null> {
  const a = api();
  if (!a || typeof a.accountsInfo !== 'function') return null;
  try {
    const res = await a.accountsInfo();
    return res?.ok && res.info ? res.info : null;
  } catch {
    return null;
  }
}

/**
 * Диалог выбора папки общих данных. Выбранная папка сохраняется,
 * учётные записи переносятся (если в папке ещё нет своего файла).
 */
export async function pickAccountsDir(): Promise<AccountsDirResult> {
  const a = api();
  if (!a || typeof a.accountsPickDir !== 'function') {
    return { ok: false, error: 'Доступно только в установленном приложении' };
  }
  try {
    return await a.accountsPickDir();
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

/** Вернуть хранение учётных записей только на этот компьютер. */
export async function clearAccountsDir(): Promise<AccountsDirResult> {
  const a = api();
  if (!a || typeof a.accountsClearDir !== 'function') {
    return { ok: false, error: 'Доступно только в установленном приложении' };
  }
  try {
    return await a.accountsClearDir();
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

/** Читает общее хранилище; null — если хранилище недоступно или ошибка чтения. */
export async function readSharedAccounts(): Promise<SharedAccounts | null> {
  const a = api();
  if (!a) return null;
  try {
    const res = await a.accountsLoad!();
    if (!res?.ok || !res.data) return null;
    return {
      users: Array.isArray(res.data.users) ? res.data.users : [],
      departments: Array.isArray(res.data.departments) ? res.data.departments : [],
    };
  } catch {
    return null;
  }
}

/** Читает хранилище из localStorage (резервный путь в браузере). */
export function readLocalAccounts(): SharedAccounts {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<SharedAccounts>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      departments: Array.isArray(parsed.departments) ? parsed.departments : [],
    };
  } catch {
    return { ...EMPTY };
  }
}

/**
 * Пишет список пользователей в общее хранилище.
 * Справочник отделов не затирается: читается текущее содержимое файла.
 */
export async function writeSharedUsers(users: AppUser[]): Promise<boolean> {
  const a = api();
  if (!a) return false;
  try {
    const current = await readSharedAccounts();
    const res = await a.accountsSave!({
      users,
      departments: current?.departments ?? readLocalAccounts().departments,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

/** Пишет справочник отделов в общее хранилище (пользователей не трогает). */
export async function writeSharedDepartments(departments: SharedDepartment[]): Promise<boolean> {
  const a = api();
  if (!a) return false;
  try {
    const current = await readSharedAccounts();
    const res = await a.accountsSave!({
      users: current?.users ?? readLocalAccounts().users,
      departments,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

/** Сохраняет хранилище в localStorage (резерв и кэш для браузера). */
export function saveLocalAccounts(data: SharedAccounts): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    /* переполнение хранилища — игнорируем */
  }
}
