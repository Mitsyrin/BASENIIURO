/**
 * Общее файловое хранилище учётных записей ITINFONIIURO / ITSCHEDULENIIURO.
 *
 * По умолчанию файл один на оба приложения:
 * %APPDATA%\ITNIIURO-accounts\accounts.json.
 * userData у приложений разные (ITINFONIIURO и ITSCHEDULENIIURO), поэтому
 * путь считается от appData, а не от userData.
 *
 * Чтобы учётные записи были общими для нескольких компьютеров, администратор
 * может указать «папку общих данных» (например, папку на общем диске в сети).
 * Тогда accounts.json хранится в ней, и все компьютеры с той же папкой видят
 * одни и те же учётные записи. Выбранная папка запоминается локально в
 * settings.json рядом с папкой по умолчанию.
 */

import { app } from 'electron';
import fs from 'fs';
import path from 'path';

export interface AccountsFile {
  users: any[];
  departments: any[];
}

export interface AccountsSettings {
  /** Папка общих данных (сетевая папка). Пусто — хранить локально. */
  sharedDir?: string;
}

export interface AccountsInfo {
  /** Текущий путь к accounts.json. */
  path: string;
  /** Выбранная папка общих данных (null — локально, по умолчанию). */
  sharedDir: string | null;
  /** Папка по умолчанию: %APPDATA%\ITNIIURO-accounts. */
  defaultDir: string;
}

/** Папка по умолчанию для учётных записей. */
function defaultDir(): string {
  return path.join(app.getPath('appData'), 'ITNIIURO-accounts');
}

function settingsFilePath(): string {
  return path.join(defaultDir(), 'settings.json');
}

function readSettings(): AccountsSettings {
  try {
    const file = settingsFilePath();
    if (!fs.existsSync(file)) return {};
    const raw = fs.readFileSync(file, 'utf-8');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw) as AccountsSettings;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(settings: AccountsSettings): boolean {
  try {
    fs.mkdirSync(defaultDir(), { recursive: true });
    fs.writeFileSync(settingsFilePath(), JSON.stringify(settings, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('accounts: settings save failed', err);
    return false;
  }
}

/** Выбранная папка общих данных; null — хранить локально (по умолчанию). */
export function getSharedDir(): string | null {
  const dir = readSettings().sharedDir;
  return dir && dir.trim() ? dir.trim() : null;
}

/** Текущий путь к файлу учётных записей. */
export function accountsFilePath(): string {
  const shared = getSharedDir();
  return shared ? path.join(shared, 'accounts.json') : path.join(defaultDir(), 'accounts.json');
}

/** Путь для показа пользователю (Настройки → данные). */
export function accountsPathForUser(): string {
  return accountsFilePath();
}

/** Сведения о хранилище для настроек. */
export function getAccountsInfo(): AccountsInfo {
  const shared = getSharedDir();
  return {
    path: accountsFilePath(),
    sharedDir: shared,
    defaultDir: defaultDir(),
  };
}

/**
 * Меняет папку общих данных (null — вернуть локальное хранение).
 * Учётные записи переносятся, чтобы не потерялись:
 * - при переходе на папку, где файла ещё нет, текущий файл копируется туда;
 * - при возврате к локальному хранению локальный файл обновляется общей версией.
 * Если в новой общей папке уже есть accounts.json (с другого компьютера),
 * он становится основным — существующие там учётные записи сохраняются.
 */
export function setSharedDir(dir: string | null): { ok: boolean; error?: string; info?: AccountsInfo } {
  const target = dir && dir.trim() ? dir.trim() : null;
  const oldPath = accountsFilePath();
  const newPath = target
    ? path.join(target, 'accounts.json')
    : path.join(defaultDir(), 'accounts.json');

  try {
    if (newPath !== oldPath) {
      fs.mkdirSync(path.dirname(newPath), { recursive: true });
      const hasNew = fs.existsSync(newPath);
      const hasOld = fs.existsSync(oldPath);
      if (hasOld && (!hasNew || target === null)) {
        fs.copyFileSync(oldPath, newPath);
      }
    }
  } catch (err: any) {
    return { ok: false, error: 'Не удалось открыть папку: ' + String(err?.message ?? err) };
  }

  const settings = readSettings();
  const next: AccountsSettings = { ...settings };
  if (target) next.sharedDir = target;
  else delete next.sharedDir;
  if (!writeSettings(next)) {
    return { ok: false, error: 'Не удалось сохранить настройку' };
  }
  return { ok: true, info: getAccountsInfo() };
}

function readFileSync(): AccountsFile | null {
  try {
    const file = accountsFilePath();
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as Partial<AccountsFile>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      departments: Array.isArray(parsed.departments) ? parsed.departments : [],
    };
  } catch (err) {
    console.error('accounts: read failed', err);
    return null;
  }
}

export function loadAccounts(): AccountsFile {
  return readFileSync() ?? { users: [], departments: [] };
}

/**
 * Пишет файл. Передавать можно только те секции, которые нужно заменить:
 * отсутствующая секция (undefined) остаётся как есть.
 */
export function saveAccounts(patch: { users?: any[]; departments?: any[] }): boolean {
  try {
    const current = readFileSync() ?? { users: [], departments: [] };
    const next: AccountsFile = {
      users: Array.isArray(patch.users) ? patch.users : current.users,
      departments: Array.isArray(patch.departments) ? patch.departments : current.departments,
    };
    const file = accountsFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('accounts: save failed', err);
    return false;
  }
}
