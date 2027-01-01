import { contextBridge, ipcRenderer } from 'electron';

// Безопасный API для рендер-процесса. Методов записи в .udb нет намеренно:
// приложение работает в режиме только чтения.
contextBridge.exposeInMainWorld('electronAPI', {
  udbPickFile: () => ipcRenderer.invoke('udb:pick-file'),
  udbCheck: (path: string, password: string) => ipcRenderer.invoke('udb:check', { path, password }),
  udbRead: (path: string, password: string, tables?: string[]) => ipcRenderer.invoke('udb:read', { path, password, tables }),
  udbSaveUser: (path: string, password: string, user: any, isNew: boolean, oldLogin?: string) => ipcRenderer.invoke('udb:save-user', { path, password, user, isNew, oldLogin }),
  udbDeleteUser: (path: string, password: string, login: string) => ipcRenderer.invoke('udb:delete-user', { path, password, login }),
  udbAppUpsert: (path: string, password: string, table: string, id: string, json: string) =>
    ipcRenderer.invoke('udb:app-upsert', { path, password, table, id, json }),
  udbAppDelete: (path: string, password: string, table: string, id: string) =>
    ipcRenderer.invoke('udb:app-delete', { path, password, table, id }),
  udbAppBatch: (path: string, password: string, ops: Array<{ table: string; id: string; json?: string; del?: boolean }>) =>
    ipcRenderer.invoke('udb:app-batch', { path, password, ops }),
  mailSend: (payload: {
    smtp: {
      host: string; port: number; secure: 'tls' | 'starttls' | 'none';
      user: string; pass: string; from: string; fromName?: string;
    };
    to: string;
    subject: string;
    text: string;
  }) => ipcRenderer.invoke('mail:send', payload),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  accountsLoad: () => ipcRenderer.invoke('accounts:load'),
  accountsSave: (patch: { users?: any[]; departments?: any[] }) =>
    ipcRenderer.invoke('accounts:save', patch),
  accountsPath: () => ipcRenderer.invoke('accounts:path'),
  accountsInfo: () => ipcRenderer.invoke('accounts:info'),
  accountsPickDir: () => ipcRenderer.invoke('accounts:pick-dir'),
  accountsSetDir: (dir: string | null) => ipcRenderer.invoke('accounts:set-dir', dir),
  accountsClearDir: () => ipcRenderer.invoke('accounts:clear-dir'),
  uninstallApp: () => ipcRenderer.invoke('app:uninstall'),
  updaterGetVersion: () => ipcRenderer.invoke('updater:get-version'),
  updaterGetState: () => ipcRenderer.invoke('updater:get-state'),
  updaterCheck: () => ipcRenderer.invoke('updater:check'),
  updaterDownload: () => ipcRenderer.invoke('updater:download'),
  updaterInstall: () => ipcRenderer.invoke('updater:install'),
  onUpdaterEvent: (cb: (payload: any) => void) => {
    const listener = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('updater:event', listener);
    return () => { ipcRenderer.removeListener('updater:event', listener); };
  },
  platform: process.platform,
  // Установленное приложение: resources лежит рядом с exe (без node_modules).
  // Раньше проверяли только execPath.includes('app.asar') — у установленного
  // приложения exe не в app.asar, и флаг ошибочно был false.
  isPackaged: process.resourcesPath
    ? !process.resourcesPath.includes('node_modules')
    : process.execPath.includes('app.asar'),
});
