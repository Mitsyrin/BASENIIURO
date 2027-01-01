import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'path';
import { autoUpdater } from 'electron-updater';

// Профиль данных отдельный: у объединённого приложения ITBASENIIURO своя папка,
// чтобы не мешать профильным данным других приложений.
// Путь фиксируем явно, т.к. по умолчанию Electron берёт имя из productName.
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'ITBASENIIURO'));
} catch (e) {
  console.error('userData path:', e);
}

let mainWindow: BrowserWindow | null = null;

/** Таблицы .udb, которые читает просмотрщик. */
const UDB_TABLES = [
  'Equipments', 'Staff', 'Departments', 'Models', 'Cartriges',
  'ItemActions', 'ItemStatuses', 'Repairs', 'Rooms', 'Firms', 'AppUsers',
  'AppRooms', 'AppBookings', 'AppNotifications', 'AppEditRequests', 'AppTasks',
];

function createWindow() {
  const isDev = !app.isPackaged;

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: 'ITBASENIIURO',
    backgroundColor: '#0b1626',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5174');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Перед закрытием окна дожидаемся, пока отложенные записи в базу .udb
  // (брони, заявки, задачи и т.п.) реально выполнятся — иначе запись,
  // сделанная за секунду до закрытия, могла потеряться.
  let closing = false;
  mainWindow.on('close', (e) => {
    if (closing) return;
    const win = mainWindow;
    if (!win) return;
    e.preventDefault();
    closing = true;
    const finish = () => {
      try { if (win && !win.isDestroyed()) win.close(); } catch { /* окно уже закрыто */ }
    };
    const timer = setTimeout(finish, 4000);
    win.webContents
      .executeJavaScript('window.__flushUdbQueue ? window.__flushUdbQueue() : null')
      .catch(() => null)
      .finally(() => { clearTimeout(timer); finish(); });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();
  setupUpdater();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// --- Автообновление (обязательное) ---
// При запуске приложение проверяет GitHub Releases (latest.yml). Если вышла
// новая версия — окно показывает блокирующий экран обновления, установщик
// скачивается и запускается, приложение перезапускается.

type UpdatePhase = 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';

interface UpdatePayload {
  phase: UpdatePhase;
  version?: string;
  percent?: number;
  message?: string;
}

let updateState: UpdatePayload = { phase: 'idle' };
let pendingVersion: string | undefined;

function sendUpdate(payload: UpdatePayload) {
  updateState = payload;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('updater:event', payload);
  }
}

function setupUpdater() {
  // В режиме разработки (npm start) обновления не проверяем: нет app-update.yml.
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => sendUpdate({ phase: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    pendingVersion = info.version;
    sendUpdate({ phase: 'available', version: info.version });
  });
  autoUpdater.on('update-not-available', () => sendUpdate({ phase: 'not-available' }));
  autoUpdater.on('download-progress', (p) => {
    sendUpdate({ phase: 'downloading', version: pendingVersion, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdate({ phase: 'downloaded', version: info.version });
  });
  autoUpdater.on('error', (err) => {
    sendUpdate({
      phase: 'error',
      version: pendingVersion,
      message: String((err as any)?.message ?? err),
    });
  });

  // Проверяем через пару секунд после старта, чтобы не тормозить запуск окна.
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      sendUpdate({ phase: 'error', message: String(err?.message ?? err) });
    });
  }, 2000);
}

ipcMain.handle('updater:get-version', async () => ({ version: app.getVersion() }));

ipcMain.handle('updater:get-state', async () => updateState);

ipcMain.handle('updater:check', async () => {
  if (!app.isPackaged) return { ok: false, error: 'Проверка обновлений доступна только в установленном приложении' };
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('updater:download', async () => {
  if (!app.isPackaged) return { ok: false, error: 'Загрузка обновлений доступна только в установленном приложении' };
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('updater:install', async () => {
  if (!app.isPackaged) return { ok: false, error: 'Установка обновлений доступна только в установленном приложении' };
  try {
    // Дожидаемся записи очереди в .udb, чтобы не потерять изменения.
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      try {
        await win.webContents.executeJavaScript('window.__flushUdbQueue ? window.__flushUdbQueue() : null');
      } catch { /* не критично */ }
    }
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 100);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

// --- IPC: подключение к базе .udb (только чтение) ---
// Каналов на запись в .udb здесь намеренно нет: приложение ничего не меняет.

ipcMain.handle('udb:pick-file', async () => {
  const { filePaths } = await dialog.showOpenDialog({
    title: 'Выберите базу .udb',
    properties: ['openFile'],
    filters: [{ name: 'UDB', extensions: ['udb', 'accdb', 'mdb'] }],
  });
  if (!filePaths || filePaths.length === 0) return { ok: false, cancelled: true };
  return { ok: true, path: filePaths[0] };
});

ipcMain.handle('udb:check', async (_e, { path: p, password }: { path: string; password: string }) => {
  try {
    const { udbCheck } = await import('./udb-bridge');
    return await udbCheck(p, password);
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('udb:read', async (_e, { path: p, password, tables }: { path: string; password: string; tables?: string[] }) => {
  try {
    const { udbRead } = await import('./udb-bridge');
    const list = Array.isArray(tables) && tables.length ? tables : UDB_TABLES;
    const data = await udbRead(p, password, list);
    return { ok: true, tables: data };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

/** Запись строки в App*-таблицу UDB (таблица «ID + Data(JSON)»). */
ipcMain.handle('udb:app-upsert', async (_e, { path: p, password, table, id, json }: { path: string; password: string; table: string; id: string; json: string }) => {
  try {
    if (!/^[A-Za-z0-9_]+$/.test(table)) return { ok: false, error: 'Недопустимое имя таблицы' };
    const { udbWrite } = await import('./udb-bridge');
    const t = table;
    const safeId = String(id ?? '').replace(/'/g, "''");
    const safeJson = String(json ?? '').replace(/'/g, "''");
    const sqls = [
      `CREATE TABLE [${t}] ([ID] TEXT(80), [Data] MEMO)`,
      `DELETE FROM [${t}] WHERE [ID]='${safeId}'`,
      `INSERT INTO [${t}] ([ID], [Data]) VALUES ('${safeId}', '${safeJson}')`,
    ];
    const res = await udbWrite(p, password, sqls, { backup: false });
    // Ошибка «таблица уже существует» — норма (создаётся один раз)
    const errors = res.errors.filter((e: string) => !/already exists|уже существует/i.test(e));
    return { ok: errors.length === 0, errors, applied: res.applied };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

/** Удаление строки из App*-таблицы UDB. */
ipcMain.handle('udb:app-delete', async (_e, { path: p, password, table, id }: { path: string; password: string; table: string; id: string }) => {
  try {
    if (!/^[A-Za-z0-9_]+$/.test(table)) return { ok: false, error: 'Недопустимое имя таблицы' };
    const { udbWrite } = await import('./udb-bridge');
    const safeId = String(id ?? '').replace(/'/g, "''");
    const sqls = [`DELETE FROM [${table}] WHERE [ID]='${safeId}'`];
    const res = await udbWrite(p, password, sqls, { backup: false });
    return { ok: res.errors.length === 0, errors: res.errors };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

/** Пакетная запись/удаление строк в App*-таблицах UDB (одним вызовом PowerShell). */
ipcMain.handle('udb:app-batch', async (_e, { path: p, password, ops }: { path: string; password: string; ops: Array<{ table: string; id: string; json?: string; del?: boolean }> }) => {
  try {
    if (!Array.isArray(ops) || ops.length === 0) return { ok: true, applied: 0, errors: [] };
    const { udbWrite } = await import('./udb-bridge');
    const sqls: string[] = [];
    const ensured = new Set<string>();
    for (const op of ops) {
      const table = String(op?.table ?? '');
      if (!/^[A-Za-z0-9_]+$/.test(table)) continue;
      const safeId = String(op.id ?? '').replace(/'/g, "''");
      if (!ensured.has(table)) {
        ensured.add(table);
        sqls.push(`CREATE TABLE [${table}] ([ID] TEXT(80), [Data] MEMO)`);
      }
      sqls.push(`DELETE FROM [${table}] WHERE [ID]='${safeId}'`);
      if (!op.del) {
        const safeJson = String(op.json ?? '').replace(/'/g, "''");
        sqls.push(`INSERT INTO [${table}] ([ID], [Data]) VALUES ('${safeId}', '${safeJson}')`);
      }
    }
    const res = await udbWrite(p, password, sqls, { backup: false });
    const errors = res.errors.filter((e: string) => !/already exists|уже существует/i.test(e));
    return { ok: errors.length === 0, applied: res.applied, errors };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

/** Запись в UDB: создание таблицы AppUsers (если нет) и вставка/обновление пользователя. */
ipcMain.handle('udb:save-user', async (_e, { path: p, password, user, isNew, oldLogin }: { path: string; password: string; user: any; isNew: boolean; oldLogin?: string }) => {
  try {
    const { udbWrite } = await import('./udb-bridge');
    const sqls: string[] = [];
    // Создаём таблицу, если её нет.
    // ВАЖНО: имена столбцов в квадратных скобках — в Access SQL часть имён
    // (Position, Role, Status и др.) зарезервированы, без скобок CREATE TABLE
    // падал с «Ошибка синтаксиса при определении поля», и таблица не создавалась.
    sqls.push(`CREATE TABLE [AppUsers] (
      [ID] COUNTER PRIMARY KEY,
      [Login] TEXT(50),
      [PasswordHash] TEXT(255),
      [PasswordSalt] TEXT(255),
      [Email] TEXT(100),
      [FullName] TEXT(200),
      [Position] TEXT(200),
      [DepartmentIds] MEMO,
      [DepartmentNames] MEMO,
      [Role] TEXT(20),
      [Status] TEXT(20),
      [CreatedAt] TEXT(50),
      [UpdatedAt] TEXT(50),
      [ApprovedAt] TEXT(50),
      [ApprovedBy] TEXT(200),
      [MustChangePassword] YESNO,
      [ResetRequestedAt] TEXT(50),
      [ResetStatus] TEXT(20),
      [TempPasswordPlain] TEXT(100),
      [TempPasswordIssuedAt] TEXT(50)
    )`);
    const bool = (v: any) => (v ? 'True' : 'False');
    const cols = [
      'Login', 'PasswordHash', 'PasswordSalt', 'Email', 'FullName', 'Position',
      'DepartmentIds', 'DepartmentNames', 'Role', 'Status', 'CreatedAt', 'UpdatedAt',
      'ApprovedAt', 'ApprovedBy', 'MustChangePassword', 'ResetRequestedAt', 'ResetStatus',
      'TempPasswordPlain', 'TempPasswordIssuedAt',
    ];
    const vals = [
      `'${esc(user.login)}'`,
      `'${esc(user.passwordHash)}'`,
      `'${esc(user.passwordSalt)}'`,
      `'${esc(user.email)}'`,
      `'${esc(user.fullName)}'`,
      `'${esc(user.position)}'`,
      `'${esc((user.departmentIds || []).join(','))}'`,
      `'${esc((user.departmentNames || []).join(','))}'`,
      `'${esc(user.role)}'`,
      `'${esc(user.status)}'`,
      `'${esc(user.createdAt || '')}'`,
      `'${esc(user.updatedAt || '')}'`,
      `'${esc(user.approvedAt || '')}'`,
      `'${esc(user.approvedBy || '')}'`,
      bool(user.mustChangePassword),
      `'${esc(user.resetRequestedAt || '')}'`,
      `'${esc(user.resetStatus || '')}'`,
      `'${esc(user.tempPasswordPlain || '')}'`,
      `'${esc(user.tempPasswordIssuedAt || '')}'`,
    ];
    if (isNew) {
      sqls.push(`INSERT INTO [AppUsers] (${cols.map((c) => '[' + c + ']').join(', ')}) VALUES (${vals.join(', ')})`);
    } else {
      const set = cols.map((c, i) => `[${c}]=${vals[i]}`).join(', ');
      const whereLogin = esc(oldLogin || user.login);
      sqls.push(`UPDATE [AppUsers] SET ${set} WHERE [Login]='${whereLogin}'`);
    }
    const res = await udbWrite(p, password, sqls, { backup: false });
    // Ошибка «таблица уже существует» — норма (создаётся один раз)
    const errors = res.errors.filter((e: string) => !/already exists|уже существует/i.test(e));
    return { ok: errors.length === 0, errors, applied: res.applied };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

/** Удаление пользователя из UDB. */
ipcMain.handle('udb:delete-user', async (_e, { path: p, password, login }: { path: string; password: string; login: string }) => {
  try {
    const { udbWrite } = await import('./udb-bridge');
    const sqls = [`DELETE FROM [AppUsers] WHERE [Login]='${esc(login)}'`];
    const res = await udbWrite(p, password, sqls, { backup: false });
    return { ok: res.errors.length === 0, errors: res.errors };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

function esc(s: string): string {
  return (s || '').replace(/'/g, "''");
}

// --- IPC: отправка писем (временный пароль после «Забыли пароль») ---

ipcMain.handle('mail:send', async (_e, payload: { smtp: any; to: string; subject: string; text: string }) => {
  try {
    const { sendMail } = await import('./mailer');
    await sendMail({
      smtp: payload?.smtp,
      to: String(payload?.to ?? ''),
      subject: String(payload?.subject ?? ''),
      text: String(payload?.text ?? ''),
    });
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('shell:open-external', async (_e, url: string) => {
  try {
    if (!/^(mailto:|https?:)/i.test(String(url))) return { ok: false, error: 'Недопустимая ссылка' };
    await shell.openExternal(String(url));
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

// --- IPC: общее хранилище учётных записей (общий с ITSCHEDULENIIURO файл) ---

ipcMain.handle('accounts:load', async () => {
  try {
    const { loadAccounts } = await import('./accounts-store');
    return { ok: true, data: loadAccounts() };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('accounts:save', async (_e, patch: { users?: any[]; departments?: any[] }) => {
  try {
    const { saveAccounts } = await import('./accounts-store');
    return { ok: saveAccounts(patch ?? {}) };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('accounts:path', async () => {
  try {
    const { accountsPathForUser } = await import('./accounts-store');
    return { ok: true, path: accountsPathForUser() };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

// --- IPC: общая папка учётных записей (несколько компьютеров) ---

ipcMain.handle('accounts:info', async () => {
  try {
    const { getAccountsInfo } = await import('./accounts-store');
    return { ok: true, info: getAccountsInfo() };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('accounts:pick-dir', async () => {
  try {
    const { setSharedDir } = await import('./accounts-store');
    const options = {
      title: 'Папка общих данных (учётные записи)',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (res.canceled || !res.filePaths?.length) return { ok: false, canceled: true };
    return setSharedDir(res.filePaths[0]);
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('accounts:set-dir', async (_e, dir: string | null) => {
  try {
    const { setSharedDir } = await import('./accounts-store');
    return setSharedDir(typeof dir === 'string' ? dir : null);
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

ipcMain.handle('accounts:clear-dir', async () => {
  try {
    const { setSharedDir } = await import('./accounts-store');
    return setSharedDir(null);
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});

// --- IPC: удаление приложения ---

/**
 * Удаление приложения: запускаем штатный деинсталлятор из папки установки
 * и закрываемся. Данные на устройстве НЕ удаляются — при переустановке
 * можно заново подключить базу и использовать существующие учётные записи.
 */
ipcMain.handle('app:uninstall', async () => {
  try {
    const fs = await import('fs');
    const { spawn } = await import('child_process');
    const exeDir = path.dirname(app.getPath('exe'));
    if (!fs.existsSync(exeDir)) {
      return { ok: false, error: 'Не удалось определить папку установки приложения' };
    }
    const uninstaller = fs
      .readdirSync(exeDir)
      .filter((name) => /^Uninstall.*\.exe$/i.test(name))
      .map((name) => path.join(exeDir, name))[0];
    if (!uninstaller) {
      return { ok: false, error: 'Деинсталлятор не найден рядом с приложением. Удалите программу через «Установка и удаление программ».' };
    }

    // Сбрасываем сохранённое подключение к базе: после переустановки приложение
    // должно попросить подключить базу заново (сам файл .udb и данные в нём
    // не трогаем). Чистим только ключи подключения и сессию входа.
    try {
      const win = BrowserWindow.getAllWindows()[0];
      if (win && !win.isDestroyed()) {
        await win.webContents.executeJavaScript(
          "(() => { try { Object.keys(localStorage).filter((k) => k.indexOf('ps_udb_') === 0 || k === 'ps_auth_user_id').forEach((k) => localStorage.removeItem(k)); return true; } catch (e) { return false; } })()"
        );
        win.webContents.session.flushStorageData();
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (err) {
      console.error('uninstall: reset udb connection failed:', err);
    }

    // Данные базы (файл .udb) НЕ удаляем — при переустановке подключается заново.
    spawn(uninstaller, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => {
      app.quit();
    }, 300);
    return { ok: true, uninstaller };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
});
