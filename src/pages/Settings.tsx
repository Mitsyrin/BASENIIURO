import { useEffect, useState } from 'react';
import {
  Database, Plug, CheckCircle, Loader2, FileCode, Info, RefreshCw, Eye, Mail, Send, Save, Trash2, Unplug, ExternalLink, AlertTriangle,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import { confirmBox, alertBox } from '@/components/ConfirmDialog';
import {
  getUdbPath, getUdbPass, setUdbConfig, getLastSync, udbAvailable, runImport,
  isImportOnStartEnabled, setImportOnStartEnabled,
  getAutoImportIntervalMs, setAutoImportIntervalMs,
  isAutoSyncEnabled, setAutoSyncEnabled, disconnectUdb,
} from '@/lib/udbSync';
import {
  getSmtpSettings, saveSmtpSettings, isSmtpConfigured, sendMailViaApp, openExternalLink,
  type SmtpSettings,
} from '@/lib/mailer';
import { APP_NAME, APP_AUTHOR, APP_REPO_URL, canAdminister } from '@/types';

/** Варианты периода автоимпорта, мс. */
const INTERVALS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Выключено' },
  { value: 60000, label: 'Каждую минуту' },
  { value: 300000, label: 'Каждые 5 минут' },
  { value: 600000, label: 'Каждые 10 минут' },
  { value: 1800000, label: 'Каждые 30 минут' },
  { value: 3600000, label: 'Каждый час' },
];

export default function Settings() {
  const { printers, operations, models, departments, responsibles, currentUser } = useStore();

  const [path, setPath] = useState(() => getUdbPath());
  const [pass, setPass] = useState(() => getUdbPass());
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [importOnStart, setImportOnStart] = useState(() => isImportOnStartEnabled());
  const [autoSync, setAutoSync] = useState(() => isAutoSyncEnabled());
  const [intervalMs, setIntervalMs] = useState(() => getAutoImportIntervalMs());
  const [lastSync, setLastSync] = useState(() => getLastSync());
  // Версия приложения — из package.json через app.getVersion() (обновляется вместе с приложением).
  const [appVersion, setAppVersion] = useState('');
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.updaterGetVersion) return;
    let cancelled = false;
    api.updaterGetVersion().then((r) => { if (!cancelled && r?.version) setAppVersion(r.version); });
    return () => { cancelled = true; };
  }, []);

  // ---- Проверка обновлений из настроек ----
  const [updatePhase, setUpdatePhase] = useState<
    'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error'
  >('idle');
  const [updateVersion, setUpdateVersion] = useState('');
  const [updatePercent, setUpdatePercent] = useState(0);
  const [updateError, setUpdateError] = useState('');

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onUpdaterEvent) return;
    const off = api.onUpdaterEvent((ev) => {
      setUpdatePhase(ev.phase);
      if (ev.version) setUpdateVersion(ev.version);
      if (typeof ev.percent === 'number') setUpdatePercent(ev.percent);
      if (ev.phase === 'error') setUpdateError(ev.message || 'Не удалось проверить обновления');
    });
    return () => { off?.(); };
  }, []);

  const checkUpdates = async () => {
    const api = window.electronAPI;
    setUpdateError('');
    if (!api?.updaterCheck) {
      setUpdatePhase('error');
      setUpdateError('Проверка обновлений доступна только в установленном приложении');
      return;
    }
    setUpdatePhase('checking');
    try {
      const res = await api.updaterCheck();
      if (!res?.ok) {
        setUpdatePhase('error');
        setUpdateError(res?.error || 'Не удалось проверить обновления');
      }
    } catch {
      setUpdatePhase('error');
      setUpdateError('Не удалось проверить обновления');
    }
  };
  const updateBusy = updatePhase === 'checking' || updatePhase === 'downloading';

  // ---- Почта (SMTP) для временных паролей ----
  const [smtp, setSmtp] = useState<SmtpSettings>(() => getSmtpSettings());
  const [smtpStatus, setSmtpStatus] = useState('');
  const [smtpBusy, setSmtpBusy] = useState(false);
  const isAdmin = canAdminister(currentUser);

  // ---- Удаление приложения ----
  const [uninstalling, setUninstalling] = useState(false);
  const [uninstallMessage, setUninstallMessage] = useState('');

  const uninstallApplication = async () => {
    const api = window.electronAPI;
    setUninstallMessage('');
    if (!api?.uninstallApp) {
      await alertBox({
        title: 'Удаление доступно в приложении',
        message:
          'Удалить программу можно только из установленного приложения ' + APP_NAME + '.\n\n' +
          'В браузере эта кнопка ничего не удаляет.',
        tone: 'info',
      });
      return;
    }

    const ok = await confirmBox({
      title: 'Удалить приложение?',
      message:
        'Программа будет удалена с этого компьютера, ярлыки и файлы приложения — тоже.\n\n' +
        'Данные (база, настройки, учётные записи) останутся на компьютере. ' +
        'При переустановке можно будет заново подключить базу и использовать существующие учётные записи.',
      confirmText: 'Удалить приложение',
    });
    if (!ok) return;

    setUninstalling(true);
    const res = await api.uninstallApp();
    if (!res.ok) {
      setUninstalling(false);
      setUninstallMessage(res.error || 'Не удалось запустить удаление');
    }
  };

  const patchSmtp = (patch: Partial<SmtpSettings>) => {
    setSmtp((cur) => ({ ...cur, ...patch }));
    setSmtpStatus('');
  };

  const saveSmtp = () => {
    saveSmtpSettings(smtp);
    setSmtpStatus(
      isSmtpConfigured(smtp)
        ? 'Настройки почты сохранены.'
        : 'Настройки сохранены, но сервер или адрес отправителя не заполнены.'
    );
  };

  const testSmtp = async () => {
    saveSmtpSettings(smtp);
    if (!isSmtpConfigured(smtp)) {
      setSmtpStatus('Ошибка: заполните SMTP-сервер и адрес отправителя');
      return;
    }
    const target = smtp.from.trim();
    setSmtpBusy(true);
    setSmtpStatus('Отправка тестового письма на ' + target + '...');
    const res = await sendMailViaApp({
      to: target,
      subject: `${APP_NAME} — проверка настроек почты`,
      text: [
        'Это тестовое письмо от программы ' + APP_NAME + '.',
        '',
        'Если вы его получили, отправка временных паролей пользователям работает.',
        '',
        '— Служба поддержки ' + APP_NAME,
      ].join('\n'),
    });
    setSmtpBusy(false);
    if (res.ok) setSmtpStatus('Письмо отправлено на ' + target + '. Проверьте почту.');
    else if (res.skipped) setSmtpStatus('Автоотправка доступна только в установленном приложении');
    else setSmtpStatus('Ошибка: ' + (res.error || 'не удалось отправить письмо'));
  };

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

  const save = () => {
    setUdbConfig(path, pass);
    setImportOnStart(isImportOnStartEnabled());
    setStatus('Путь к базе сохранён.');
  };

  const check = async () => {
    const api = window.electronAPI;
    if (!api?.udbCheck) return;
    setUdbConfig(path, pass);
    setStatus('Проверка соединения...');
    setLoading(true);
    try {
      const res = await api.udbCheck(path, pass);
      setStatus(res?.ok ? `OK — провайдер: ${res.provider}` : 'Ошибка: ' + res.error);
    } catch (err: any) {
      setStatus('Ошибка: ' + String(err?.message ?? err));
    }
    setLoading(false);
  };

  const doImport = async () => {
    setUdbConfig(path, pass);
    setLoading(true);
    setStatus('Импорт данных из UDB...');
    try {
      const report = await runImport((stage) => setStatus('Импорт: ' + stage));
      setStatus(
        `Импорт завершён. Оборудование: +${report.printersAdded} / обновлено ${report.printersUpdated}, ` +
        `моделей: +${report.modelsAdded}, операций: +${report.opsAdded}, ошибок: ${report.errors.length}`
      );
      setLastSync(getLastSync());
    } catch (err: any) {
      setStatus('Ошибка: ' + String(err?.message ?? err));
    }
    setLoading(false);
  };

  const toggleAutoSync = (on: boolean) => {
    setAutoSyncEnabled(on);
    setAutoSync(on);
    // Состояние «при запуске» зависит от общего выключателя
    setImportOnStart(isImportOnStartEnabled());
  };

  const toggleStart = (on: boolean) => {
    setImportOnStartEnabled(on);
    setImportOnStart(on);
  };

  /** Отключиться от базы: путь и пароль удаляются, приложение просит подключить базу заново. */
  const disconnect = async () => {
    const ok = await confirmBox({
      title: 'Отключиться от базы UDB?',
      message:
        'Связь с файлом .udb будет разорвана:\n' +
        '• путь и пароль базы будут удалены;\n' +
        '• автосинхронизация будет выключена;\n' +
        '• загруженные из UDB данные (оборудование, отделы, расписание, ' +
        'уведомления, заявки и задачи) будут очищены.\n\n' +
        'После этого приложение попросит подключить базу заново — ' +
        'при следующем запуске появится экран подключения. ' +
        'Учётные записи хранятся в самой базе .udb и не удаляются.',
      confirmText: 'Отключиться',
    });
    if (!ok) return;
    setLoading(true);
    try {
      await disconnectUdb();
      setPath('');
      setPass('');
      setLastSync('');
      setAutoSync(isAutoSyncEnabled());
      setImportOnStart(isImportOnStartEnabled());
      setStatus('Отключено от базы UDB. Данные из UDB очищены.');
    } catch (err: any) {
      setStatus('Ошибка: ' + String(err?.message ?? err));
    }
    setLoading(false);
  };

  const changeInterval = (ms: number) => {
    setAutoImportIntervalMs(ms);
    setIntervalMs(ms);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* ===== Подключение к базе ===== */}
      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <Database size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-semibold">Подключение к базе UDB</h2>
        </div>
        <p className="flex items-start gap-2 text-sm opacity-70">
          <Eye size={15} className="mt-0.5 shrink-0" />
          В базе .udb хранятся оборудование, расписание, помещения, брони, заявки, задачи
          и учётные записи. Работа с приложением возможна только при подключённой базе.
        </p>

        {!udbAvailable() ? (
          <p className="text-sm opacity-60">
            Импорт из .udb доступен только в установленном приложении {APP_NAME} (Electron).
          </p>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                className="input flex-1 font-mono text-xs"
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
                  color: status.startsWith('OK') || status.startsWith('Импорт завершён') || status === 'Путь к базе сохранён.'
                    ? 'var(--success)'
                    : status.startsWith('Ошибка') ? 'var(--danger)' : 'var(--text-secondary)',
                }}
              >
                {status}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={doImport} disabled={!path || loading}>
                {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                Импортировать сейчас
              </button>
              <button className="btn-secondary" onClick={check} disabled={!path || loading}>
                <Plug size={15} />
                Проверить
              </button>
              <button className="btn-secondary" onClick={save} disabled={!path}>
                <CheckCircle size={15} />
                Сохранить путь
              </button>
              <button className="btn-danger" onClick={() => { void disconnect(); }} disabled={loading}>
                <Unplug size={15} />
                Отключиться от UDB
              </button>
            </div>

            <p className="text-xs opacity-60">
              Последняя загрузка данных: {lastSync ? new Date(lastSync).toLocaleString('ru-RU') : 'ещё не выполнялась'}
            </p>
          </>
        )}
      </section>

      {/* ===== Автосинхронизация ===== */}
      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <RefreshCw size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-semibold">Автосинхронизация</h2>
        </div>

        <label className="flex items-center justify-between gap-4">
          <span className="text-sm">
            Автоматически обновлять данные из UDB
            <span className="block text-xs opacity-60">
              Импорт при запуске, по таймеру и при возврате окна в фокус
            </span>
          </span>
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={autoSync}
            onChange={(e) => toggleAutoSync(e.target.checked)}
          />
        </label>

        <label className="flex items-center justify-between gap-4">
          <span className="text-sm">
            Импортировать базу при запуске
            <span className="block text-xs opacity-60">Через несколько секунд после открытия приложения</span>
          </span>
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={importOnStart}
            disabled={!autoSync}
            onChange={(e) => toggleStart(e.target.checked)}
          />
        </label>

        <label className="block">
          <span className="label">Период автосинхронизации</span>
          <select
            className="input max-w-xs"
            value={intervalMs}
            disabled={!autoSync}
            onChange={(e) => changeInterval(Number(e.target.value))}
          >
            {INTERVALS.map((i) => (
              <option key={i.value} value={i.value}>{i.label}</option>
            ))}
          </select>
        </label>
      </section>

      {/* ===== Локальные данные ===== */}
      <section className="card space-y-2">
        <div className="flex items-center gap-2">
          <FileCode size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-semibold">Загруженные данные</h2>
        </div>
        <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <li className="opacity-70">Оборудование: <b className="text-[var(--text)]">{printers.length}</b></li>
          <li className="opacity-70">Модели: <b className="text-[var(--text)]">{models.length}</b></li>
          <li className="opacity-70">Операции: <b className="text-[var(--text)]">{operations.length}</b></li>
          <li className="opacity-70">Отделы: <b className="text-[var(--text)]">{departments.length}</b></li>
          <li className="opacity-70">Ответственные: <b className="text-[var(--text)]">{responsibles.length}</b></li>
        </ul>
      </section>

      {/* ===== Почта (SMTP) ===== */}
      {isAdmin && (
        <section className="card space-y-3">
          <div className="flex items-center gap-2">
            <Mail size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="text-lg font-semibold">Почта (SMTP)</h2>
          </div>
          <p className="text-xs opacity-70">
            Через этот сервер пользователям отправляются временные пароли после запроса
            «Забыли пароль». Если сервер не настроен, администратор передаёт пароль вручную
            (письмо можно скопировать или открыть в почтовом клиенте).
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">SMTP-сервер</span>
              <input
                className="input"
                value={smtp.host}
                onChange={(e) => patchSmtp({ host: e.target.value })}
                placeholder="smtp.nmicr.ru"
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="label">Порт и шифрование</span>
              <div className="flex gap-2">
                <input
                  className="input w-24"
                  type="number"
                  value={smtp.port}
                  onChange={(e) => patchSmtp({ port: Number(e.target.value) || 0 })}
                  placeholder="587"
                />
                <select
                  className="input flex-1"
                  value={smtp.secure}
                  onChange={(e) => patchSmtp({ secure: e.target.value as SmtpSettings['secure'] })}
                >
                  <option value="starttls">STARTTLS (587)</option>
                  <option value="tls">TLS (465)</option>
                  <option value="none">Без шифрования (25)</option>
                </select>
              </div>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Логин</span>
              <input
                className="input"
                value={smtp.user}
                onChange={(e) => patchSmtp({ user: e.target.value })}
                placeholder="it-support@nmicr.ru"
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="label">Пароль</span>
              <input
                className="input"
                type="password"
                value={smtp.pass}
                onChange={(e) => patchSmtp({ pass: e.target.value })}
                placeholder="Пароль почтового ящика"
                autoComplete="new-password"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Адрес отправителя</span>
              <input
                className="input"
                type="email"
                value={smtp.from}
                onChange={(e) => patchSmtp({ from: e.target.value })}
                placeholder="it-support@nmicr.ru"
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="label">Имя отправителя</span>
              <input
                className="input"
                value={smtp.fromName}
                onChange={(e) => patchSmtp({ fromName: e.target.value })}
                placeholder={APP_NAME}
              />
            </label>
          </div>

          {smtpStatus && (
            <p
              className="text-xs"
              style={{
                color: smtpStatus.startsWith('Ошибка')
                  ? 'var(--danger)'
                  : smtpStatus.includes('сохранены') || smtpStatus.includes('отправлено')
                    ? 'var(--success)'
                    : 'var(--text-secondary)',
              }}
            >
              {smtpStatus}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={saveSmtp}>
              <Save size={15} />
              Сохранить настройки
            </button>
            <button className="btn-secondary" onClick={testSmtp} disabled={smtpBusy}>
              {smtpBusy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              Проверить отправку
            </button>
          </div>
          <p className="text-[11px] opacity-60">
            «Проверить отправку» отправит тестовое письмо на адрес отправителя.
            Отправка работает в установленном приложении; в браузере недоступна.
          </p>
        </section>
      )}

      {/* ===== О программе ===== */}
      <section className="card">
        <div className="mb-2 flex items-center gap-2">
          <Info size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-semibold">О программе</h2>
        </div>
        <div className="space-y-1 text-sm opacity-70">
          <p>{APP_NAME} — просмотр учёта техники и письменных отчётов</p>
          <p>Данные хранятся в базе .udb</p>
          <p>Версия {appVersion || '—'}</p>
          <p>Платформа: {window.electronAPI?.platform ?? 'браузер'}</p>
          <p>© {APP_AUTHOR}</p>
        </div>
        <button
          className="mt-3 inline-flex items-center gap-1.5 text-sm underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: 'var(--accent)' }}
          onClick={() => openExternalLink(APP_REPO_URL)}
          title="Открыть репозиторий проекта на GitHub"
        >
          <ExternalLink size={14} />
          Репозиторий проекта на GitHub
        </button>
        <p className="mt-1 text-[11px] opacity-50">
          Исходный код и установщик: {APP_REPO_URL.replace(/^https?:\/\//, '')}
        </p>
      </section>

      {/* ===== Обновления ===== */}
      <section className="card">
        <div className="mb-2 flex items-center gap-2">
          <RefreshCw size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-semibold">Обновления</h2>
        </div>
        <p className="text-sm opacity-70">
          Текущая версия: <span className="font-medium">{appVersion || '—'}</span>
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={() => { void checkUpdates(); }} disabled={updateBusy}>
            {updatePhase === 'checking' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <RefreshCw size={16} />
            )}
            {updatePhase === 'checking' ? 'Проверяем…' : 'Проверить обновления'}
          </button>
          {updatePhase === 'not-available' && (
            <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--success)' }}>
              <CheckCircle size={14} />
              Установлена последняя версия.
            </span>
          )}
          {updatePhase === 'available' && (
            <span className="text-xs" style={{ color: 'var(--accent)' }}>
              Доступна версия {updateVersion || '…'} — открывается экран обновления.
            </span>
          )}
          {updatePhase === 'downloading' && (
            <span className="text-xs" style={{ color: 'var(--accent)' }}>
              Загружается версия {updateVersion || '…'}: {updatePercent}%
            </span>
          )}
          {updatePhase === 'downloaded' && (
            <span className="text-xs" style={{ color: 'var(--success)' }}>
              Версия {updateVersion || ''} загружена — перезапустите приложение для установки.
            </span>
          )}
          {updatePhase === 'error' && (
            <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={14} />
              {updateError || 'Не удалось проверить обновления'}
            </span>
          )}
        </div>
        {updatePhase === 'error' && (
          <p className="mt-2 text-[11px] opacity-50">
            Проверьте подключение к интернету и попробуйте ещё раз.
          </p>
        )}
      </section>

      {/* ===== Удаление приложения ===== */}
      <section className="card" style={{ borderColor: 'color-mix(in srgb, var(--danger) 35%, var(--border))' }}>
        <div className="mb-4 flex items-center gap-3">
          <Trash2 size={20} style={{ color: 'var(--danger)' }} />
          <h2 className="text-lg font-semibold">Удаление приложения</h2>
        </div>
        <div className="space-y-3">
          <p className="text-sm opacity-70">
            Программа будет удалена с этого компьютера. Данные (база, настройки, учётные записи) останутся —
            при переустановке можно заново подключить базу и использовать существующие учётные записи.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="btn-danger"
              onClick={() => { void uninstallApplication(); }}
              disabled={uninstalling}
            >
              <Trash2 size={16} />
              {uninstalling ? 'Запуск удаления…' : 'Удалить приложение'}
            </button>
            {uninstallMessage && (
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {uninstallMessage}
              </span>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
