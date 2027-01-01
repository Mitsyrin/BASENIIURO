import { useEffect, useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import { useStore } from '@/store/useStore';
import Layout from '@/components/Layout';
import AuthScreen from '@/pages/AuthScreen';
import ForcePasswordChange from '@/pages/ForcePasswordChange';
import UpdateScreen, { type UpdateEvent } from '@/components/UpdateScreen';
import {
  getUdbPath, getUdbPass, setUdbConfig, runImport,
  autoImportOnStart, startPeriodicImport, startAutoSyncOnFocus,
  stopPeriodicImport, stopAutoSyncOnFocus,
} from '@/lib/udbSync';

declare global {
  interface Window {
    electronAPI?: {
      udbPickFile?: () => Promise<{ ok: boolean; path?: string; cancelled?: boolean }>;
      udbCheck?: (path: string, password: string) => Promise<{ ok: boolean; provider?: string; error?: string }>;
      udbRead?: (path: string, password: string, tables?: string[]) => Promise<{ ok: boolean; tables?: Record<string, any[]>; error?: string }>;
      mailSend?: (payload: {
        smtp: {
          host: string; port: number; secure: 'tls' | 'starttls' | 'none';
          user: string; pass: string; from: string; fromName?: string;
        };
        to: string;
        subject: string;
        text: string;
      }) => Promise<{ ok: boolean; error?: string }>;
      openExternal?: (url: string) => Promise<{ ok: boolean; error?: string }>;
      accountsLoad?: () => Promise<{ ok: boolean; data?: { users: any[]; departments: any[] }; error?: string }>;
      accountsSave?: (patch: { users?: any[]; departments?: any[] }) => Promise<{ ok: boolean; error?: string }>;
      accountsPath?: () => Promise<{ ok: boolean; path?: string; error?: string }>;
      accountsInfo?: () => Promise<{ ok: boolean; info?: { path: string; sharedDir: string | null; defaultDir: string }; error?: string }>;
      accountsPickDir?: () => Promise<{ ok: boolean; canceled?: boolean; info?: { path: string; sharedDir: string | null; defaultDir: string }; error?: string }>;
      accountsClearDir?: () => Promise<{ ok: boolean; info?: { path: string; sharedDir: string | null; defaultDir: string }; error?: string }>;
      udbSaveUser?: (path: string, password: string, user: any, isNew: boolean, oldLogin?: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
      udbDeleteUser?: (path: string, password: string, login: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
      udbAppUpsert?: (path: string, password: string, table: string, id: string, json: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
      udbAppDelete?: (path: string, password: string, table: string, id: string) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
      udbAppBatch?: (path: string, password: string, ops: Array<{ table: string; id: string; json?: string; del?: boolean }>) => Promise<{ ok: boolean; errors?: string[]; error?: string }>;
      uninstallApp?: () => Promise<{ ok: boolean; uninstaller?: string; error?: string }>;
      updaterGetVersion?: () => Promise<{ version: string }>;
      updaterGetState?: () => Promise<UpdateEvent>;
      updaterCheck?: () => Promise<{ ok: boolean; error?: string }>;
      updaterDownload?: () => Promise<{ ok: boolean; error?: string }>;
      updaterInstall?: () => Promise<{ ok: boolean; error?: string }>;
      onUpdaterEvent?: (cb: (event: UpdateEvent) => void) => () => void;
      platform: string;
      isPackaged: boolean;
    };
  }
}

/** Состояние подключения к базе .udb: проверяем → не подключена → подключена. */
type UdbState = 'checking' | 'needConnect' | 'ready';

function App() {
  const { theme, loadAll, authReady, currentUser } = useStore();

  // ---- Подключение к .udb (обязательно: без базы работа невозможна) ----
  const [udbState, setUdbState] = useState<UdbState>('checking');
  const [canGoBack, setCanGoBack] = useState(false);
  const [path, setPath] = useState(() => getUdbPath());
  const [pass, setPass] = useState(() => getUdbPass());
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  // ---- Автообновление (обязательное) ----
  const [update, setUpdate] = useState<UpdateEvent | null>(null);
  const [appVersion, setAppVersion] = useState('');

  useEffect(() => {
    const api = window.electronAPI;
    // В режиме разработки (без установленного приложения) главный процесс сам
    // не запускает проверку и не присылает события — подписка безопасна.
    if (!api?.onUpdaterEvent) return;
    let cancelled = false;
    api.updaterGetVersion?.().then((r) => { if (!cancelled) setAppVersion(r?.version ?? ''); });
    // Если проверка уже прошла до загрузки окна — подхватываем состояние.
    api.updaterGetState?.().then((s) => {
      if (cancelled || !s) return;
      if (s.phase === 'available' || s.phase === 'downloading' || s.phase === 'downloaded') setUpdate(s);
    });
    const off = api.onUpdaterEvent((ev) => setUpdate(ev));
    return () => { cancelled = true; off?.(); };
  }, []);

  // Как только стало известно о новой версии — сразу начинаем скачивание.
  useEffect(() => {
    if (update?.phase === 'available') {
      void window.electronAPI?.updaterDownload?.();
    }
  }, [update?.phase]);

  const retryUpdateDownload = () => {
    setUpdate((u) => (u ? { ...u, phase: 'downloading', percent: 0, message: undefined } : u));
    void window.electronAPI?.updaterDownload?.();
  };

  const installUpdate = () => {
    void window.electronAPI?.updaterInstall?.();
  };

  // При запуске проверяем, что сохранённая база доступна
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const api = window.electronAPI;
      const savedPath = getUdbPath();
      if (!api?.udbCheck || !savedPath) {
        if (!cancelled) setUdbState('needConnect');
        return;
      }
      try {
        const res = await api.udbCheck(savedPath, getUdbPass());
        if (cancelled) return;
        if (res?.ok) {
          setUdbState('ready');
        } else {
          setStatus(res?.error ? 'База недоступна: ' + res.error : 'База недоступна — выберите файл заново');
          setUdbState('needConnect');
        }
      } catch (err: any) {
        if (!cancelled) {
          setStatus('Ошибка: ' + String(err?.message ?? err));
          setUdbState('needConnect');
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const pickFile = async () => {
    const api = window.electronAPI;
    if (!api?.udbPickFile) return;
    const res = await api.udbPickFile();
    if (res?.ok && res.path) {
      setPath(res.path);
      if (!pass) setPass('fhnfvjy');
      setStatus('');
    }
  };

  const check = async () => {
    const api = window.electronAPI;
    if (!api?.udbCheck) return;
    setStatus('Проверка соединения...');
    setLoading(true);
    try {
      const res = await api.udbCheck(path.trim(), pass);
      setStatus(res?.ok ? `OK — провайдер: ${res.provider}` : 'Ошибка: ' + res.error);
    } catch (err: any) {
      setStatus('Ошибка: ' + String(err?.message ?? err));
    }
    setLoading(false);
  };

  const apply = async () => {
    const api = window.electronAPI;
    if (!api?.udbCheck || !path.trim()) return;
    setLoading(true);
    setStatus('Проверка базы...');
    try {
      const checked = await api.udbCheck(path.trim(), pass);
      if (!checked?.ok) {
        setStatus('Ошибка: ' + (checked?.error || 'не удалось открыть базу'));
        setLoading(false);
        return;
      }
      setUdbConfig(path.trim(), pass);
      setStatus('Импорт данных из UDB...');
      const report = await runImport((stage) => setStatus('Импорт: ' + stage));
      // После подключения базы всегда показываем экран входа: не авторизуемся
      // автоматически ни в какую учётную запись — ни после переустановки,
      // ни при подключении базы на другом компьютере.
      useStore.getState().logout();
      setCanGoBack(false);
      setStatus(
        `Готово! Оборудование: +${report.printersAdded} (обновлено ${report.printersUpdated}), ` +
        `моделей: +${report.modelsAdded}, операций: +${report.opsAdded}. Ошибок: ${report.errors.length}`
      );
      setUdbState('ready');
    } catch (err: any) {
      setStatus('Ошибка: ' + String(err?.message ?? err));
    }
    setLoading(false);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Данные загружаем только после подключения к базе
  useEffect(() => {
    if (udbState !== 'ready') return;
    let cancelled = false;
    (async () => {
      await loadAll();
      if (cancelled) return;
    })();
    return () => { cancelled = true; };
  }, [udbState, loadAll]);

  // Слушаем событие отключения от базы — возвращаемся на экран подключения
  useEffect(() => {
    const onDisconnected = () => {
      setUdbState('needConnect');
      setCanGoBack(false);
      setPath('');
      setPass('');
      setStatus('');
    };
    window.addEventListener('ps-udb-disconnected', onDisconnected);
    return () => window.removeEventListener('ps-udb-disconnected', onDisconnected);
  }, []);

  // Запрос с экрана входа открыть экран подключения к базе (сменить базу)
  useEffect(() => {
    const onConnectRequest = () => {
      if (udbState === 'ready') setCanGoBack(true);
      setUdbState('needConnect');
      setPath(getUdbPath());
      setPass(getUdbPass());
      setStatus('');
    };
    window.addEventListener('ps-udb-connect-request', onConnectRequest);
    return () => window.removeEventListener('ps-udb-connect-request', onConnectRequest);
  }, [udbState]);

  // Фоновая автосинхронизация из .udb — только после входа в систему.
  useEffect(() => {
    if (!authReady || !currentUser) return;
    autoImportOnStart();
    startPeriodicImport();
    startAutoSyncOnFocus();
    return () => {
      stopPeriodicImport();
      stopAutoSyncOnFocus();
    };
  }, [authReady, currentUser?.id]);

  // Обязательное обновление: пока новая версия не установлена — работать нельзя.
  const mustUpdate = !!update && (
    update.phase === 'available' ||
    update.phase === 'downloading' ||
    update.phase === 'downloaded' ||
    (update.phase === 'error' && !!update.version)
  );
  if (mustUpdate && update) {
    return (
      <UpdateScreen
        state={update}
        currentVersion={appVersion}
        onRetry={retryUpdateDownload}
        onInstall={installUpdate}
      />
    );
  }

  // Проверка подключения к базе
  if (udbState === 'checking') {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-3"
        style={{ background: 'var(--bg)' }}
      >
        <span className="brand text-2xl">
          <span className="brand__it">IT</span>
          <span className="brand__store">BASE</span>
          <span className="brand__niiuro">NIIURO</span>
        </span>
        <p className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 size={14} className="animate-spin" />
          Проверка подключения к базе...
        </p>
      </div>
    );
  }

  // Без подключения к UDB работа с приложением невозможна
  if (udbState === 'needConnect') {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <div className="card max-w-lg w-full mx-4 space-y-4">
          <div className="flex items-center gap-2">
            <Database size={22} style={{ color: 'var(--accent)' }} />
            <h2 className="text-xl font-semibold">Подключение к базе UDB</h2>
          </div>
          <p className="text-sm opacity-70">
            Работа с приложением возможна только при подключённой базе .udb: в ней хранятся
            оборудование, расписание, помещения, брони, заявки, задачи и учётные записи.
            Локальное хранение данных не используется.
          </p>
          <div className="flex gap-2">
            <input
              className="input font-mono text-xs flex-1"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="C:\path\to\database.udb"
            />
            <button className="btn-secondary shrink-0" onClick={pickFile}>
              Обзор...
            </button>
          </div>
          <input
            className="input text-xs"
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="Пароль базы (если есть)"
          />
          {status && (
            <p
              className="text-xs"
              style={{
                color: status.startsWith('OK') || status.startsWith('Готово') || status.startsWith('Импорт')
                  ? 'var(--success)'
                  : status.startsWith('Ошибка') || status.startsWith('База')
                    ? 'var(--danger)'
                    : 'var(--warning)',
              }}
            >
              {status}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={apply} disabled={!path.trim() || loading}>
              {loading ? 'Выполняется...' : 'Подключиться и войти'}
            </button>
            <button className="btn-secondary" onClick={check} disabled={!path.trim() || loading}>
              Проверить
            </button>
            {canGoBack && (
              <button
                className="btn-secondary"
                onClick={() => {
                  setCanGoBack(false);
                  setStatus('');
                  setUdbState('ready');
                }}
                disabled={loading}
              >
                Вернуться ко входу
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Проверка сессии и загрузка данных ещё идут
  if (!authReady) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-3"
        style={{ background: 'var(--bg)' }}
      >
        <span className="brand text-2xl">
          <span className="brand__it">IT</span>
          <span className="brand__store">BASE</span>
          <span className="brand__niiuro">NIIURO</span>
        </span>
        <p className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 size={14} className="animate-spin" />
          Загрузка данных...
        </p>
      </div>
    );
  }

  // Доступ к приложению — только после входа
  if (!currentUser) {
    return <AuthScreen />;
  }

  // Вход по временному паролю: сначала обязательная смена на постоянный
  if (currentUser.mustChangePassword) {
    return <ForcePasswordChange />;
  }

  return <Layout />;
}

export default App;
