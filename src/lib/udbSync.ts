/**
 * Импорт из базы .udb (MS Access) в приложение просмотра.
 *
 * Режим ТОЛЬКО ЧТЕНИЕ: данные из .udb забираются в локальное хранилище
 * (IndexedDB), обратная выгрузка отсутствует — приложение ничего не меняет
 * ни в базе, ни в своих записях через интерфейс.
 *
 * Соответствие id: импортированные сущности хранят id UDB в своём id
 * (e<N>=Equipments, m<N>=Models, c<N>/c-<N>=Cartriges, r<N>=Repairs, a<N>=ItemActions).
 */

import {
  PrinterDb, PrinterModelDb, ConsumableDb, OperationDb, DepartmentDb, ResponsibleDb, UserDb, flushLocalStore,
  clearUdbImportedData,
} from './db';
import * as scheduleDb from './scheduleDb';
import * as notificationsDb from './notificationsDb';
import * as editRequestsDb from './editRequestsDb';
import * as tasksDb from './tasksDb';
import { flushUdbQueue } from './udbAppStore';
import { useStore } from '@/store/useStore';
import { setAutoSyncError, setAutoSyncStage } from './autoSyncBus';
import { AUTH_SESSION_KEY, DEFAULT_ADMIN_LOGIN, DEFAULT_ADMIN_PASSWORD, HAS_CREATOR_CREDENTIALS } from '@/types';
import { generateSalt, hashPassword, normalizeName } from '@/lib/auth';
import type { Consumable, Department, Operation, Printer, PrinterStatus, AppUser, EditRequest, Task } from '@/types';

// ---- Конфигурация в localStorage ----

export const UDB_PATH_KEY = 'ps_udb_path';
export const UDB_PASS_KEY = 'ps_udb_pass';
export const UDB_MAP_KEY = 'ps_udb_map_v1';
export const UDB_LAST_SYNC_KEY = 'ps_udb_last_sync';
export const UDB_SKIP_SETUP_KEY = 'ps_udb_skip_setup';
/** Автосинхронизация: флаг включения, задержка покоя (мс) и день последнего бэкапа. */
export const UDB_AUTO_KEY = 'ps_udb_auto';
export const UDB_AUTO_DELAY_KEY = 'ps_udb_auto_delay';
/** Интервал периодической автосинхронизации (мс) — работает и без изменений. */
export const UDB_AUTO_INTERVAL_KEY = 'ps_udb_auto_interval';
export const UDB_LAST_BACKUP_DAY_KEY = 'ps_udb_last_backup_day';
/** Полная двусторонняя синхронизация автоматически при запуске приложения. */
export const UDB_SYNC_ON_START_KEY = 'ps_udb_sync_on_start';

export function getUdbPath(): string {
  return localStorage.getItem(UDB_PATH_KEY) || '';
}
export function getUdbPass(): string {
  return localStorage.getItem(UDB_PASS_KEY) || 'fhnfvjy';
}
export function setUdbConfig(path: string, pass: string) {
  localStorage.setItem(UDB_PATH_KEY, path);
  localStorage.setItem(UDB_PASS_KEY, pass);
}
export function getLastSync(): string {
  return localStorage.getItem(UDB_LAST_SYNC_KEY) || '';
}

export function udbAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.electronAPI?.udbRead;
}

// ---- Типы таблиц UDB (только нужные поля) ----

interface UdbTables {
  Equipments: any[];
  Staff: any[];
  Departments: any[];
  Models: any[];
  Cartriges: any[];
  ItemActions: any[];
  ItemStatuses: any[];
  Repairs: any[];
  Rooms: any[];
  Firms: any[];
  AppUsers?: any[];
  AppRooms?: any[];
  AppBookings?: any[];
  AppNotifications?: any[];
  AppEditRequests?: any[];
  AppTasks?: any[];
}

/** Разбирает строки App*-таблицы (ID + Data JSON) в массив объектов. */
function parseAppRows<T>(rows: any[] | undefined): T[] {
  const out: T[] = [];
  for (const r of rows ?? []) {
    const data = r?.Data ?? r?.DATA ?? r?.data;
    if (typeof data === 'string' && data.trim()) {
      try { out.push(JSON.parse(data) as T); } catch { /* битую строку пропускаем */ }
    }
  }
  return out;
}

async function readUdb(): Promise<UdbTables> {
  const api = window.electronAPI;
  if (!api?.udbRead) throw new Error('Синхронизация UDB доступна только в приложении ITBASENIIURO (Electron)');
  const res = await api.udbRead(getUdbPath(), getUdbPass());
  if (!res.ok || !res.tables) throw new Error(res.error || 'Не удалось прочитать .udb');
  return res.tables as unknown as UdbTables;
}

function num(v: any): number {
  const n = parseInt(String(v ?? '').trim(), 10);
  return Number.isFinite(n) ? n : 0;
}
function str(v: any): string {
  return v === null || v === undefined ? '' : String(v).trim();
}
// ==================== ИМПОРТ: UDB → локальное хранилище ====================

export interface ImportReport {
  printersAdded: number;
  printersUpdated: number;
  modelsAdded: number;
  consumablesAdded: number;
  consumablesUpdated: number;
  opsAdded: number;
  departmentsAdded: number;
  staffAdded: number;
  usersAdded: number;
  errors: string[];
}

/**
 * Сливает данные из .udb в локальную базу.
 * Существующие локальные операции и созданные вручную принтеры не удаляются.
 *
 * Все сущности собираются в массивы и пишутся в хранилище ОДНОЙ операцией на
 * таблицу (createMany/replaceAll): поштучные create() на ~10 000 записях
 * перезаписывали весь localStorage и полностью блокировали окно приложения.
 * Между этапами управление возвращается событийному циклу, поэтому интерфейс
 * остаётся живым и показывает прогресс.
 */
export async function importFromUdb(onProgress?: (stage: string) => void): Promise<ImportReport> {
  const report: ImportReport = {
    printersAdded: 0, printersUpdated: 0, modelsAdded: 0, consumablesAdded: 0,
    consumablesUpdated: 0, opsAdded: 0, departmentsAdded: 0, staffAdded: 0, usersAdded: 0, errors: [],
  };
  const say = (stage: string) => { try { onProgress?.(stage); } catch { /* прогресс не критичен */ } };
  const yieldUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const fail = (stage: string, err: any) => {
    report.errors.push(stage + ': ' + String(err?.message ?? err));
  };

  say('Чтение .udb...');
  // Дожидаемся отложенных записей в UDB, чтобы не прочитать устаревшие данные
  await flushUdbQueue();
  const tables = await readUdb();
  await yieldUi();

  // ---- Отделы: справочник полностью повторяет UDB ----
  // Отделы должны черпаться из UDB, поэтому справочник не «дополняется»,
  // а заменяется актуальным списком из базы. Id существующих отделов
  // сохраняются (сверка по названию), чтобы не сломать привязки пользователей.
  say('Отделы и сотрудники...');
  const localDepts = await DepartmentDb.getAll();
  const deptByNorm = new Map(localDepts.map((d) => [d.name.toLowerCase().trim(), d]));
  const deptIds = new Set(localDepts.map((d) => d.id));
  const udbDeptById = new Map<number, { id: number; name: string }>();
  const deptNameToUdbId = new Map<string, number>();
  const nextDepts: Department[] = [];
  const seenDepts = new Set<string>();
  const tsNow = new Date().toISOString();
  for (const row of tables.Departments) {
    const name = str(row.Name);
    const id = num(row.ID);
    if (!name) continue;
    udbDeptById.set(id, { id, name });
    deptNameToUdbId.set(name.toLowerCase(), id);
    const key = name.toLowerCase().trim();
    if (seenDepts.has(key)) continue;
    seenDepts.add(key);
    const existing = deptByNorm.get(key);
    if (existing) {
      nextDepts.push(existing);
      continue;
    }
    let newId = `d${id}`;
    if (deptIds.has(newId)) newId = `d${id}-${Math.random().toString(36).slice(2, 8)}`;
    deptIds.add(newId);
    nextDepts.push({ id: newId, name, notes: '', createdAt: tsNow, updatedAt: tsNow });
  }
  try {
    await DepartmentDb.replaceAll(nextDepts);
    deptByNorm.clear();
    for (const d of nextDepts) {
      deptByNorm.set(d.name.toLowerCase().trim(), d);
      if (!localDepts.some((x) => x.id === d.id)) report.departmentsAdded++;
    }
  } catch (err) { fail('отделы', err); }

  // ---- Сотрудники: сверка по ФИО ----
  const localStaff = await ResponsibleDb.getAll();
  const staffByNorm = new Map(localStaff.map((s) => [s.fullName.toLowerCase().replace(/\s+/g, ' ').trim(), s]));
  const udbStaffById = new Map<number, string>();
  const staffNameToUdbId = new Map<string, number>();
  const newStaff: { fullName: string; position: string; role: 'staff'; notes: string }[] = [];
  const pendingStaff = new Set<string>();
  for (const row of tables.Staff) {
    const fullName = str(row.NameFull);
    const id = num(row.ID);
    if (!fullName) continue;
    udbStaffById.set(id, fullName);
    staffNameToUdbId.set(fullName.toLowerCase(), id);
    const key = fullName.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!staffByNorm.has(key) && !pendingStaff.has(key)) {
      pendingStaff.add(key);
      newStaff.push({ fullName, position: '', role: 'staff', notes: '' });
    }
  }
  try {
    for (const created of await ResponsibleDb.createMany(newStaff)) {
      staffByNorm.set(created.fullName.toLowerCase().replace(/\s+/g, ' ').trim(), created);
      report.staffAdded++;
    }
  } catch (err) { fail('сотрудники', err); }
  await yieldUi();

  // ---- Модели: id = m{ID} ----
  say(`Модели оборудования (${tables.Models.length})...`);
  const localModels = await PrinterModelDb.getAll();
  const modelIds = new Set(localModels.map((m) => m.id));
  const modelNameById = new Map<number, string>();
  const newModels: { id: string; name: string; brand: string; notes: string }[] = [];
  for (const row of tables.Models) {
    const id = num(row.ID);
    if (!id) continue;
    const name = str(row.Name) || `Модель ${id}`;
    modelNameById.set(id, name);
    const ourId = `m${id}`;
    if (!modelIds.has(ourId)) {
      modelIds.add(ourId);
      newModels.push({ id: ourId, name, brand: '', notes: str(row.Description) });
    }
  }
  try {
    report.modelsAdded += (await PrinterModelDb.createMany(newModels)).length;
  } catch (err) { fail('модели', err); }
  await yieldUi();

  // ---- Помещения ----
  const roomById = new Map<number, string>();
  for (const row of tables.Rooms) roomById.set(num(row.ID), str(row.Name));

  // ---- Оборудование: id = e{ID}, UDB главнее по полям карточки ----
  say(`Оборудование (${tables.Equipments.length})...`);
  const localPrinters = await PrinterDb.getAll();
  const printerById = new Map(localPrinters.map((p) => [p.id, p]));
  const newPrinters: Array<Omit<Printer, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Printer, 'id' | 'createdAt' | 'updatedAt'>>> = [];
  const pendingNewPrinters = new Set<string>();
  const printerPatches: { id: string; patch: Partial<Printer> }[] = [];
  for (const row of tables.Equipments) {
    const id = num(row.ID);
    if (!id) continue;
    const ourId = `e${id}`;
    const serial = str(row.SerialNumber);
    const inventory = str(row.InventoryNumber);
    const ip = str(row.IP);
    const keeper = num(row.StaffID) > 0 ? udbStaffById.get(num(row.StaffID)) || '' : '';
    const dept = num(row.DepartmentID) > 0 ? udbDeptById.get(num(row.DepartmentID))?.name || '' : '';
    const room = num(row.RoomID) > 0 ? roomById.get(num(row.RoomID)) || '' : '';
    const location = [room, dept].filter(Boolean).join(' : ') + (keeper ? ` — ${keeper}` : '');
    const writtenOff = Boolean(str(row.WriteOffDate));
    const modelId = num(row.ModelID) > 0 && modelIds.has(`m${num(row.ModelID)}`) ? `m${num(row.ModelID)}` : '';
    const existing = printerById.get(ourId);

    if (existing) {
      // UDB главнее по справочным полям; операционный статус локальный (кроме списания)
      const patch: Partial<Printer> = {};
      if (serial && existing.serial !== serial) patch.serial = serial;
      if (inventory && (existing.inventoryNumber || '') !== inventory) patch.inventoryNumber = inventory;
      if (ip && (existing.ip || '') !== ip) patch.ip = ip;
      if (keeper && (existing.responsiblePerson || '') !== keeper) patch.responsiblePerson = keeper;
      if (dept && (existing.location || '') !== location) patch.location = location;
      if (modelId && !existing.modelId) patch.modelId = modelId;
      const localStatus = existing.status as PrinterStatus;
      if (writtenOff && localStatus !== 'written_off') patch.status = 'written_off';
      if (!writtenOff && localStatus === 'written_off') patch.status = 'active';
      if (Object.keys(patch).length > 0) {
        printerPatches.push({ id: ourId, patch });
        // В памяти обновляем сразу: дальше это используется при сопоставлении операций
        printerById.set(ourId, { ...existing, ...patch });
      }
    } else {
      if (pendingNewPrinters.has(ourId)) continue;
      pendingNewPrinters.add(ourId);
      const name = str(row.LocalName) || str(row.Description) ||
        `${modelNameById.get(num(row.ModelID)) || 'Оборудование'}${serial ? ` (${serial})` : ''}`;
      newPrinters.push({
        id: ourId,
        name,
        modelId,
        serial,
        inventoryNumber: inventory || undefined,
        responsiblePerson: keeper || undefined,
        ip,
        location,
        status: writtenOff ? 'written_off' : 'active',
        notes: str(row.Description),
        departmentId: num(row.DepartmentID) > 0 ? deptByNorm.get(dept.toLowerCase().trim())?.id : undefined,
        createdAt: str(row.Added) || undefined,
        updatedAt: str(row.Updated) || undefined,
      });
    }
  }
  try {
    const created = await PrinterDb.createMany(newPrinters);
    report.printersAdded += created.length;
    for (const p of created) printerById.set(p.id, p);
    // Изменённые карточки обычно единичны — правим поштучно
    for (const { id, patch } of printerPatches) {
      const updated = await PrinterDb.update(id, patch);
      printerById.set(id, updated);
      report.printersUpdated++;
    }
  } catch (err) { fail('оборудование', err); }
  await yieldUi();

  // ---- Расходники: id = c{ID} (отрицательные id дают c-<N>) ----
  say(`Расходники (${tables.Cartriges.length})...`);
  const localConsumables = await ConsumableDb.getAll();
  const consById = new Map(localConsumables.map((c) => [c.id, c]));
  const newConsumables: Array<Omit<Consumable, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Consumable, 'id' | 'createdAt' | 'updatedAt'>>> = [];
  const pendingNewConsumables = new Set<string>();
  const consRenames: { id: string; name: string }[] = [];
  // В UDB поле Name у картриджа нередко содержит имя совместимого принтера или
  // список моделей, а не название расходника. Такие значения не годятся на роль
  // названия — предпочитаем NameLocal/Description и не перезаписываем ими
  // уже нормальное локальное название.
  const isMachineName = (s: string): boolean => {
    const t = (s || '').trim();
    return !t || (!t.includes(':') && !/\sдля\s/i.test(t));
  };
  const pickConsumableName = (row: any): string => {
    const candidates = [str(row.NameLocal), str(row.Description), str(row.Name), str(row.PartNumber)]
      .filter(Boolean);
    return candidates.find((c) => !isMachineName(c)) || candidates[0] || '';
  };
  for (const row of tables.Cartriges) {
    const id = num(row.ID);
    const ourId = `c${id}`;
    const rawName = str(row.Name) || str(row.PartNumber);
    if (!rawName) continue;
    const name = pickConsumableName(row);
    const existing = consById.get(ourId);
    if (existing) {
      if (name && name !== existing.name && isMachineName(existing.name) && !isMachineName(name)) {
        consRenames.push({ id: ourId, name });
      }
    } else {
      if (pendingNewConsumables.has(ourId)) continue;
      pendingNewConsumables.add(ourId);
      newConsumables.push({
        id: ourId, name: name || rawName, type: 'other', compatibleModels: [],
        stock: num(row.SumQuantity), minStock: 0, supplier: '', price: 0,
      });
    }
  }
  try {
    const created = await ConsumableDb.createMany(newConsumables);
    report.consumablesAdded += created.length;
    for (const c of created) consById.set(c.id, c);
    for (const { id, name } of consRenames) {
      await ConsumableDb.update(id, { name });
      report.consumablesUpdated++;
    }
  } catch (err) { fail('расходники', err); }
  await yieldUi();

  // ---- Операции: только отсутствующие (PrintStore главнее) ----
  const localOps = await OperationDb.getAll();
  const opIds = new Set(localOps.map((o) => o.id));

  // ActionID → тип операции по справочнику ItemStatuses
  const actionType = new Map<number, 'consumption' | 'stock_in' | 'return'>();
  for (const row of tables.ItemStatuses) {
    const id = num(row.ID);
    const label = `${str(row.Name)} ${str(row.ActionName)}`.toLowerCase();
    if (!id) continue;
    if (/возврат/.test(label)) actionType.set(id, 'return');
    else if (/приход|поступ|оприход|закуп/.test(label)) actionType.set(id, 'stock_in');
    else if (/выдач|списан|установ/.test(label)) actionType.set(id, 'consumption');
  }

  const newOps: Array<Omit<Operation, 'id'> & { id: string }> = [];

  for (const row of tables.Repairs) {
    const id = num(row.ID);
    const ourId = `r${id}`;
    if (!id || opIds.has(ourId)) continue;
    const printerId = `e${num(row.EquipmentID)}`;
    const printer = printerById.get(printerId);
    opIds.add(ourId);
    newOps.push({
      id: ourId,
      type: 'repair',
      printerId,
      printerName: printer?.name || str(row.Description).slice(0, 80),
      quantity: 1,
      reason: str(row.Description),
      performedAt: str(row.DateEnd) || str(row.DateBegin) || new Date().toISOString(),
      performedBy: num(row.StaffID) > 0 ? udbStaffById.get(num(row.StaffID)) || '' : '',
      repairStartedAt: str(row.DateBegin) || undefined,
      repairFinishedAt: str(row.DateEnd) || undefined,
    });
  }

  say(`Операции (${tables.ItemActions.length + tables.Repairs.length})...`);
  for (const row of tables.ItemActions) {
    const id = num(row.ID);
    const ourId = `a${id}`;
    if (!id || opIds.has(ourId)) continue;
    const type = actionType.get(num(row.ActionID)) || 'consumption';
    const itemId = num(row.ItemID);
    const consumable = itemId !== 0 ? consById.get(`c${itemId}`) : undefined;
    opIds.add(ourId);
    newOps.push({
      id: ourId,
      type,
      printerId: '',
      printerName: str(row.Description).slice(0, 100),
      consumableId: itemId !== 0 ? `c${itemId}` : undefined,
      consumableName: consumable?.name || str(row.Description).slice(0, 120),
      quantity: Math.max(1, num(row.Quantity)),
      reason: str(row.Description),
      performedAt: str(row.DateStamp) || new Date().toISOString(),
      performedBy: num(row.StaffID) > 0 ? udbStaffById.get(num(row.StaffID)) || '' : '',
    });
  }

  // Пишем частями: один JSON на ~1500 операций, чтобы не блокировать интерфейс
  const CHUNK = 1500;
  try {
    for (let i = 0; i < newOps.length; i += CHUNK) {
      const part = newOps.slice(i, i + CHUNK);
      report.opsAdded += (await OperationDb.createMany(part)).length;
      say(`Операции: ${Math.min(i + CHUNK, newOps.length)} из ${newOps.length}`);
      await yieldUi();
    }
  } catch (err) { fail('операции', err); }
  await yieldUi();

  // ---- Учётные записи: импортируем из UDB ----
  say('Учётные записи...');
  const udbUsers = tables.AppUsers ?? [];

  // ---- Миграция старой учётной записи создателя ----
  // Если в базе ещё остался прежний создатель (логин admin), переименовываем его
  // в новый логин и задаём новый пароль. Только если новый логин ещё не занят.
  // Делается прямо в UDB, поэтому изменение переживает повторные импорты и
  // работает на любом компьютере, подключающем эту базу.
  // Выполняется только если логин и пароль создателя заданы в .env.
  if (HAS_CREATOR_CREDENTIALS) {
    const legacy = udbUsers.find(
      (r: any) =>
        str(r.Login).toLowerCase() === 'admin' &&
        (str(r.Role) === 'developer' || str(r.Role) === 'admin'),
    );
    const hasNewLogin = udbUsers.some(
      (r: any) => str(r.Login).toLowerCase() === normalizeName(DEFAULT_ADMIN_LOGIN),
    );
    if (legacy && !hasNewLogin) {
      try {
        const api = window.electronAPI as any;
        const salt = generateSalt();
        const passwordHash = await hashPassword(DEFAULT_ADMIN_PASSWORD, salt);
        const ts = new Date().toISOString();
        if (api?.udbDeleteUser) {
          await api.udbDeleteUser(getUdbPath(), getUdbPass(), str(legacy.Login));
        }
        if (api?.udbSaveUser) {
          await api.udbSaveUser(getUdbPath(), getUdbPass(), {
            login: DEFAULT_ADMIN_LOGIN,
            passwordHash,
            passwordSalt: salt,
            email: str(legacy.Email),
            fullName: str(legacy.FullName),
            position: str(legacy.Position),
            departmentIds: legacy.DepartmentIds ? String(legacy.DepartmentIds).split(',').filter(Boolean) : [],
            departmentNames: legacy.DepartmentNames ? String(legacy.DepartmentNames).split(',').filter(Boolean) : [],
            role: 'developer',
            status: str(legacy.Status) || 'approved',
            createdAt: str(legacy.CreatedAt) || ts,
            updatedAt: ts,
          }, true);
        }
        // Обновляем копию таблицы в памяти, чтобы импорт не вернул старый логин
        const idx = udbUsers.indexOf(legacy);
        if (idx >= 0) {
          udbUsers[idx] = {
            ...legacy,
            Login: DEFAULT_ADMIN_LOGIN,
            PasswordHash: passwordHash,
            PasswordSalt: salt,
            Role: 'developer',
            UpdatedAt: ts,
          };
        }
      } catch (err) {
        fail('миграция учётной записи создателя', err);
      }
    }
  }

  if (udbUsers.length > 0) {
    // Учётные записи — из UDB: локальный кэш полностью заменяется списком из базы.
    // Иначе пользователи, удалённые в одной базе, оставались в кэше и
    // «переезжали» в другую базу при переключении.
    const fromUdb: AppUser[] = [];
    const tsNowUsers = new Date().toISOString();
    for (const row of udbUsers) {
      const login = str(row.Login);
      if (!login) continue;
      const rs = str(row.ResetStatus);
      fromUdb.push({
        id: String(row.ID ?? row.Login ?? ''),
        login,
        passwordHash: str(row.PasswordHash),
        passwordSalt: str(row.PasswordSalt),
        email: str(row.Email),
        fullName: str(row.FullName),
        position: str(row.Position),
        departmentIds: row.DepartmentIds ? String(row.DepartmentIds).split(',').filter(Boolean) : [],
        departmentNames: row.DepartmentNames ? String(row.DepartmentNames).split(',').filter(Boolean) : [],
        role: (str(row.Role) || 'user') as AppUser['role'],
        status: (str(row.Status) || 'approved') as AppUser['status'],
        createdAt: str(row.CreatedAt) || tsNowUsers,
        updatedAt: str(row.UpdatedAt) || tsNowUsers,
        approvedAt: str(row.ApprovedAt) || undefined,
        approvedBy: str(row.ApprovedBy) || undefined,
        mustChangePassword: row.MustChangePassword === true || row.MustChangePassword === 1,
        resetRequestedAt: str(row.ResetRequestedAt) || undefined,
        resetStatus: rs === 'pending' || rs === 'sent' ? rs : undefined,
        tempPasswordPlain: str(row.TempPasswordPlain) || undefined,
        tempPasswordIssuedAt: str(row.TempPasswordIssuedAt) || undefined,
      });
    }
    UserDb.replaceUsers(fromUdb);
    report.usersAdded = fromUdb.length;
  } else {
    // Таблица AppUsers в UDB пуста — пользователей в этой базе нет.
    // Локальный кэш очищаем (раньше локальные пользователи прошлой базы
    // выгружались в новую базу — это и было причиной «общих» учёток).
    // Создатель будет создан заново и записан в UDB при входе.
    UserDb.replaceUsers([]);
  }

  // ---- Данные приложения: расписание, уведомления, заявки, задачи ----
  say('Расписание, уведомления, заявки, задачи...');
  await syncAppData(tables);

  // Перезагружаем стор
  say('Обновление интерфейса...');
  await useStore.getState().loadAll();

  // Данные должны осесть в IndexedDB до возможного закрытия окна
  await flushLocalStore();

  // Отмечаем факт обмена, чтобы бейдж последней синхронизации показывал это время
  localStorage.setItem(UDB_LAST_SYNC_KEY, new Date().toISOString());
  window.dispatchEvent(new Event('ps-udb-synced'));

  return report;
}

/**
 * Синхронизирует данные приложения с UDB (App*-таблицы).
 * Источник истины — база .udb: локальный кэш (расписание, помещения, брони,
 * уведомления, заявки, задачи) полностью заменяется её содержимым, в том числе
 * очищается, если таблица в базе пуста.
 */
async function syncAppData(tables: UdbTables): Promise<void> {
  const sync = async <T extends { id: string }>(
    udbRows: any[] | undefined,
    replaceLocal: (list: T[]) => Promise<void>,
  ) => {
    try {
      const fromUdb = parseAppRows<T>(udbRows);
      // Источник истины — база .udb: локальный кэш полностью заменяется её
      // содержимым (в том числе очищается, если таблица в базе пуста).
      // Раньше при пустой таблице локальные данные выгружались в базу — из-за
      // этого записи от одной базы «переезжали» в другую при переключении.
      await replaceLocal(fromUdb);
    } catch {
      // сбой по одной таблице не должен останавливать импорт
    }
  };

  await sync<any>(tables.AppRooms, (l) => scheduleDb.replaceRooms(l));
  await sync<any>(tables.AppBookings, (l) => scheduleDb.replaceBookings(l));
  await sync<any>(tables.AppNotifications, (l) => notificationsDb.replaceNotifications(l));
  await sync<EditRequest>(tables.AppEditRequests, (l) => editRequestsDb.replaceRequests(l));
  await sync<Task>(tables.AppTasks, (l) => tasksDb.replaceTasks(l));
}

// ==================== АВТОИМПОРТ ИЗ .UDB ====================
//
// Приложение только читает базу, поэтому вместо двусторонней синхронизации здесь
// два режима импорта: при запуске и по таймеру. Стадия и ошибки показываются в
// бейдже «Последняя синхронизация», всплывающих окон нет.

let importRunning = false;

/** Импорт с отражением стадии в бейдже. Ошибку возвращает в бейдж и бросает далее. */
export async function runImport(onProgress?: (stage: string) => void): Promise<ImportReport> {
  importRunning = true;
  try {
    const report = await importFromUdb((stage) => {
      setAutoSyncStage('Импорт: ' + stage);
      onProgress?.(stage);
    });
    setAutoSyncError(report.errors.length > 0 ? report.errors[0] : '');
    return report;
  } catch (err: any) {
    setAutoSyncError(String(err?.message ?? err));
    throw err;
  } finally {
    setAutoSyncStage('');
    importRunning = false;
  }
}

/**
 * Автосинхронизация — общий выключатель всех фоновых импортов
 * (при запуске, по таймеру и при возврате окна в фокус). По умолчанию включена.
 */
export function isAutoSyncEnabled(): boolean {
  return localStorage.getItem(UDB_AUTO_KEY) !== '0';
}
export function setAutoSyncEnabled(on: boolean) {
  localStorage.setItem(UDB_AUTO_KEY, on ? '1' : '0');
  if (on) {
    startPeriodicImport();
    startAutoSyncOnFocus();
  } else {
    stopPeriodicImport();
    stopAutoSyncOnFocus();
  }
}

/** Импорт из .udb автоматически при запуске (по умолчанию включён). */
export function isImportOnStartEnabled(): boolean {
  return isAutoSyncEnabled()
    && localStorage.getItem(UDB_SYNC_ON_START_KEY) !== '0'
    && !!getUdbPath() && udbAvailable();
}
export function setImportOnStartEnabled(on: boolean) {
  localStorage.setItem(UDB_SYNC_ON_START_KEY, on ? '1' : '0');
}

let startImportRunning = false;

/** Фоновый импорт через несколько секунд после старта приложения. */
export function autoImportOnStart(delayMs = 3000): void {
  if (!isImportOnStartEnabled() || startImportRunning) return;
  startImportRunning = true;
  setTimeout(() => {
    void runImport().finally(() => { startImportRunning = false; });
  }, delayMs);
}

/** Интервал периодического импорта, мс. 0 — выключен. По умолчанию 5 минут. */
export function getAutoImportIntervalMs(): number {
  const raw = localStorage.getItem(UDB_AUTO_INTERVAL_KEY);
  if (raw === null) return 300000;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 300000;
}
export function setAutoImportIntervalMs(ms: number) {
  localStorage.setItem(UDB_AUTO_INTERVAL_KEY, String(ms));
  startPeriodicImport();
}

let periodicTimer: ReturnType<typeof setInterval> | null = null;
let periodicRunning = false;

async function runPeriodicImport(): Promise<void> {
  if (periodicRunning || importRunning || startImportRunning || focusImportRunning) return;
  if (!isAutoSyncEnabled() || getAutoImportIntervalMs() <= 0 || !getUdbPath() || !udbAvailable()) return;
  periodicRunning = true;
  try {
    await runImport((stage) => setAutoSyncStage('Авто: ' + stage));
  } finally {
    periodicRunning = false;
    setAutoSyncStage('');
  }
}

/** Перезапускает интервальный таймер под текущий интервал. */
export function startPeriodicImport(): void {
  stopPeriodicImport();
  if (!isAutoSyncEnabled()) return;
  const interval = getAutoImportIntervalMs();
  if (interval <= 0 || !getUdbPath() || !udbAvailable()) return;
  periodicTimer = setInterval(() => { void runPeriodicImport(); }, interval);
}

export function stopPeriodicImport(): void {
  if (periodicTimer) { clearInterval(periodicTimer); periodicTimer = null; }
}

// ---- Импорт при возврате окна в фокус ----
//
// Если приложение висит открытым, а данные в .udb меняются другими
// пользователями, окно само подтягивает изменения, как только пользователь
// в него возвращается. Порог: с последней загрузки должно пройти не меньше
// половины интервала периодической синхронизации (но не меньше минуты).

/** Минимальный «возраст» данных, после которого возврат фокуса вызывает импорт. */
export function getStaleAfterMs(): number {
  const interval = getAutoImportIntervalMs();
  if (interval <= 0) return 60000;
  return Math.max(60000, Math.floor(interval / 2));
}

let focusImportRunning = false;
let focusListener: (() => void) | null = null;

/** Импорт, если данные устарели. Возвращает true, если импорт запущен. */
export function syncIfStale(maxAgeMs = getStaleAfterMs()): boolean {
  if (focusImportRunning || importRunning || startImportRunning || periodicRunning) return false;
  if (!isAutoSyncEnabled() || !getUdbPath() || !udbAvailable()) return false;

  const last = localStorage.getItem(UDB_LAST_SYNC_KEY);
  const age = last ? Date.now() - new Date(last).getTime() : Number.POSITIVE_INFINITY;
  if (Number.isNaN(age) ? false : age < maxAgeMs) return false;

  focusImportRunning = true;
  void runImport((stage) => setAutoSyncStage('Авто: ' + stage))
    .finally(() => { focusImportRunning = false; });
  return true;
}

/** Включает импорт при возврате окна в фокус. */
export function startAutoSyncOnFocus(): void {
  stopAutoSyncOnFocus();
  if (!isAutoSyncEnabled() || typeof document === 'undefined') return;
  focusListener = () => {
    if (document.visibilityState === 'visible') syncIfStale();
  };
  document.addEventListener('visibilitychange', focusListener);
  window.addEventListener('focus', focusListener);
}

export function stopAutoSyncOnFocus(): void {
  if (!focusListener) return;
  document.removeEventListener('visibilitychange', focusListener);
  window.removeEventListener('focus', focusListener);
  focusListener = null;
}

/**
 * Отключает приложение от базы .udb: стирает путь и пароль, выключает
 * автосинхронизацию и очищает данные, загруженные из UDB (справочник отделов,
 * оборудование, модели, расходники, операции, ответственных).
 * Расписание, помещения и учётные записи остаются.
 */
export async function disconnectUdb(): Promise<void> {
  stopPeriodicImport();
  stopAutoSyncOnFocus();
  localStorage.setItem(UDB_AUTO_KEY, '0');
  for (const key of [
    UDB_PATH_KEY, UDB_PASS_KEY, UDB_MAP_KEY, UDB_LAST_SYNC_KEY,
    UDB_AUTO_DELAY_KEY, UDB_LAST_BACKUP_DAY_KEY, UDB_SYNC_ON_START_KEY,
  ]) {
    localStorage.removeItem(key);
  }
  // Завершаем сеанс: после повторного подключения база должна показать экран
  // входа, а не ранее вошедшую учётную запись.
  localStorage.removeItem(AUTH_SESSION_KEY);
  useStore.setState({ currentUser: null });
  try {
    await clearUdbImportedData();
  } catch (err) {
    console.error('Не удалось очистить данные из UDB при отключении:', err);
  }
  try {
    await DepartmentDb.replaceAll([]);
  } catch (err) {
    console.error('Не удалось очистить отделы при отключении от UDB:', err);
  }
  try {
    // Учётные записи живут только в базе .udb — локальный кэш очищаем
    UserDb.replaceUsers([]);
  } catch (err) {
    console.error('Не удалось очистить учётные записи при отключении от UDB:', err);
  }
  // Расписание, помещения, брони, уведомления, заявки и задачи тоже живут в .udb —
  // локальные копии очищаем, чтобы данные одной базы не «переехали» в другую.
  try {
    await scheduleDb.replaceRooms([]);
    await scheduleDb.replaceBookings([]);
  } catch (err) {
    console.error('Не удалось очистить расписание при отключении от UDB:', err);
  }
  try {
    await notificationsDb.replaceNotifications([]);
  } catch (err) {
    console.error('Не удалось очистить уведомления при отключении от UDB:', err);
  }
  try {
    await editRequestsDb.replaceRequests([]);
  } catch (err) {
    console.error('Не удалось очистить заявки при отключении от UDB:', err);
  }
  try {
    await tasksDb.replaceTasks([]);
  } catch (err) {
    console.error('Не удалось очистить задачи при отключении от UDB:', err);
  }
  try {
    await useStore.getState().loadAll();
  } catch (err) {
    console.error('Не удалось обновить данные после отключения от UDB:', err);
  }
  // Сообщаем приложению, что база отключена — нужно показать экран подключения
  window.dispatchEvent(new Event('ps-udb-disconnected'));
}
