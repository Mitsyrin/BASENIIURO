import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle, Briefcase, Building2, CheckCircle2, KeyRound, LogIn, Mail,
  User as UserIcon, UserPlus,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import PasswordInput from '@/components/PasswordInput';
import SearchableSelect from '@/components/SearchableSelect';
import { APP_NAME } from '@/types';
import { isValidEmail, isValidLogin, MIN_LOGIN_LENGTH, normalizeName } from '@/lib/auth';

type Mode = 'login' | 'register' | 'forgot';

/** Экран входа, регистрации и восстановления пароля. Показывается до доступа к данным приложения. */
export default function AuthScreen() {
  const { users, departments, login, register, requestPasswordReset } = useStore();

  const [mode, setMode] = useState<Mode>('login');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  // ---- Вход ----
  const [loginValue, setLoginValue] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // ---- Регистрация ----
  const [regLogin, setRegLogin] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPassword2, setRegPassword2] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regPosition, setRegPosition] = useState('');
  const [regDepartment, setRegDepartment] = useState('');

  // ---- Забыли пароль ----
  const [forgotValue, setForgotValue] = useState('');

  /** Отделы для выбора при регистрации: список длинный, поэтому с поиском. */
  const departmentOptions = useMemo(
    () => departments.map((d) => ({ value: d.id, label: d.name })),
    [departments]
  );

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setSuccess('');
  };

  // ---- Живая валидация логина и почты в регистрации ----
  const loginTaken = useMemo(
    () => users.some((u) => normalizeName(u.login) === normalizeName(regLogin)),
    [users, regLogin]
  );
  const emailTaken = useMemo(
    () => users.some((u) => u.email && normalizeName(u.email) === normalizeName(regEmail)),
    [users, regEmail]
  );

  const loginHint = useMemo(() => {
    const value = regLogin.trim();
    if (!value) return '';
    if (loginTaken) return 'Такой логин уже занят';
    if (!isValidLogin(value)) {
      return `Логин: минимум ${MIN_LOGIN_LENGTH} символа, латиница, цифры, точка, дефис или подчёркивание, начинается с буквы, не только цифры`;
    }
    return '';
  }, [regLogin, loginTaken]);

  const emailHint = useMemo(() => {
    const value = regEmail.trim();
    if (!value) return '';
    if (emailTaken) return 'Такая почта уже зарегистрирована';
    if (!isValidEmail(value)) return 'Некорректный адрес: нужен вид name@domain.ru';
    return '';
  }, [regEmail, emailTaken]);

  const regFormInvalid =
    !isValidLogin(regLogin) ||
    loginTaken ||
    !isValidEmail(regEmail) ||
    emailTaken ||
    regPassword !== regPassword2;

  const doLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const res = await login(loginValue, loginPassword);
      if (!res.ok) setError(res.error || 'Не удалось войти');
    } catch (err: any) {
      setError('Ошибка: ' + String(err?.message ?? err));
    }
    setBusy(false);
  };

  const doForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const res = await requestPasswordReset(forgotValue);
      if (!res.ok) {
        setError(res.error || 'Не удалось отправить запрос');
      } else {
        setSuccess(
          `Запрос отправлен администратору. Временный пароль будет отправлен на почту, указанную при регистрации. ` +
          `После входа по временному паролю приложение попросит задать постоянный пароль.`
        );
        setForgotValue('');
      }
    } catch (err: any) {
      setError('Ошибка: ' + String(err?.message ?? err));
    }
    setBusy(false);
  };

  const doRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (regPassword !== regPassword2) {
      setError('Пароли не совпадают');
      return;
    }
    if (!isValidLogin(regLogin)) {
      setError(`Логин: минимум ${MIN_LOGIN_LENGTH} символа, латиница, цифры, точка, дефис или подчёркивание, начинается с буквы, не только цифры`);
      return;
    }
    if (!isValidEmail(regEmail)) {
      setError('Некорректный адрес почты: нужен вид name@domain.ru');
      return;
    }
    const dept = departments.find((d) => d.id === regDepartment);
    if (!dept) {
      setError('Выберите отдел');
      return;
    }

    setBusy(true);
    try {
      const res = await register({
        login: regLogin,
        password: regPassword,
        email: regEmail,
        fullName: regFullName,
        position: regPosition,
        departmentId: dept.id,
        departmentName: dept.name,
      });
      if (!res.ok) {
        setError(res.error || 'Не удалось зарегистрироваться');
      } else {
        setMode('login');
        setSuccess(
          `Заявка на регистрацию отправлена. Администратор должен подтвердить доступ для «${regLogin.trim()}».`
        );
        setLoginValue(regLogin.trim());
        setLoginPassword('');
        setRegLogin('');
        setRegPassword('');
        setRegPassword2('');
        setRegEmail('');
        setRegFullName('');
        setRegPosition('');
        setRegDepartment('');
      }
    } catch (err: any) {
      setError('Ошибка: ' + String(err?.message ?? err));
    }
    setBusy(false);
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center p-4"
      style={{ background: 'var(--bg)' }}
    >
      <div className="w-full max-w-xl">
        {/* ===== Бренд ===== */}
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <span className="brand text-2xl">
            <span className="brand__it">IT</span>
            <span className="brand__store">BASE</span>
            <span className="brand__niiuro">NIIURO</span>
          </span>
          <p className="text-xs uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            {APP_NAME} · информационный портал оргтехники и бронирование залов
          </p>
        </div>

        <div className="card fade-in space-y-4">
          {/* ===== Вкладки ===== */}
          <div className="grid grid-cols-3 gap-1 rounded-lg p-1" style={{ background: 'var(--bg)' }}>
            <ModeTab active={mode === 'login'} onClick={() => switchMode('login')} icon={LogIn}>
              Вход
            </ModeTab>
            <ModeTab active={mode === 'register'} onClick={() => switchMode('register')} icon={UserPlus}>
              Регистрация
            </ModeTab>
            <ModeTab active={mode === 'forgot'} onClick={() => switchMode('forgot')} icon={KeyRound}>
              Забыли пароль
            </ModeTab>
          </div>

          {error && (
            <p
              className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
              style={{
                background: 'color-mix(in srgb, var(--danger) 14%, transparent)',
                color: 'var(--danger)',
              }}
              role="alert"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          {success && (
            <p
              className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
              style={{
                background: 'color-mix(in srgb, var(--success) 14%, transparent)',
                color: 'var(--success)',
              }}
              role="status"
            >
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              <span>{success}</span>
            </p>
          )}

          {mode === 'login' ? (
            <form className="space-y-3" onSubmit={doLogin}>
              <label className="block">
                <span className="label">Логин или почта</span>
                <div className="relative">
                  <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    className="input pl-9"
                    value={loginValue}
                    onChange={(e) => setLoginValue(e.target.value)}
                    placeholder="Введите логин или почту"
                    autoComplete="username"
                    autoFocus
                  />
                </div>
              </label>

              <label className="block">
                <span className="label">Пароль</span>
                <PasswordInput
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Введите пароль"
                  autoComplete="current-password"
                />
              </label>

              <button
                type="submit"
                className="btn-primary w-full justify-center py-2.5"
                disabled={busy || !loginValue.trim() || !loginPassword}
              >
                <LogIn size={16} />
                {busy ? 'Проверка...' : 'Войти'}
              </button>

              <p className="text-center text-xs opacity-60">
                Нет учётной записи?{' '}
                <button type="button" className="underline" style={{ color: 'var(--accent)' }} onClick={() => switchMode('register')}>
                  Зарегистрируйтесь
                </button>{' '}
                — администратор подтвердит доступ.
              </p>
              <p className="text-center text-xs opacity-60">
                <button type="button" className="underline" style={{ color: 'var(--accent)' }} onClick={() => switchMode('forgot')}>
                  Забыли пароль?
                </button>
              </p>
            </form>
          ) : mode === 'register' ? (
            <form className="space-y-3" onSubmit={doRegister}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Логин *</span>
                  <input
                    className="input"
                    value={regLogin}
                    onChange={(e) => setRegLogin(e.target.value)}
                    placeholder={`Например, ivanov (от ${MIN_LOGIN_LENGTH} символов)`}
                    autoComplete="username"
                    style={loginHint ? { borderColor: 'var(--danger)' } : undefined}
                    aria-invalid={Boolean(loginHint)}
                  />
                  {loginHint && (
                    <span className="mt-1 block text-[11px]" style={{ color: 'var(--danger)' }}>{loginHint}</span>
                  )}
                </label>
                <label className="block">
                  <span className="label">Почта *</span>
                  <div className="relative">
                    <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      className="input pl-9"
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@nmicr.ru"
                      autoComplete="email"
                      style={emailHint ? { borderColor: 'var(--danger)' } : undefined}
                      aria-invalid={Boolean(emailHint)}
                    />
                  </div>
                  {emailHint && (
                    <span className="mt-1 block text-[11px]" style={{ color: 'var(--danger)' }}>{emailHint}</span>
                  )}
                </label>
              </div>

              <label className="block">
                <span className="label">ФИО *</span>
                <div className="relative">
                  <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    className="input pl-9"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="Иванов Иван Иванович"
                    autoComplete="name"
                  />
                </div>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Должность *</span>
                  <div className="relative">
                    <Briefcase size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      className="input pl-9"
                      value={regPosition}
                      onChange={(e) => setRegPosition(e.target.value)}
                      placeholder="Инженер"
                    />
                  </div>
                </label>
                <div className="block">
                  <span className="label">Отдел *</span>
                  <SearchableSelect
                    options={departmentOptions}
                    value={regDepartment}
                    onChange={setRegDepartment}
                    placeholder="Выберите отдел"
                    searchPlaceholder="Введите название отдела..."
                    emptyText="Список отделов пуст — сначала загрузите базу UDB"
                    noMatchText="Отдел не найден"
                    icon={Building2}
                    ariaLabel="Отдел"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Пароль *</span>
                  <PasswordInput
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Не короче 6 символов"
                    autoComplete="new-password"
                  />
                </label>
                <label className="block">
                  <span className="label">Повторите пароль *</span>
                  <PasswordInput
                    value={regPassword2}
                    onChange={(e) => setRegPassword2(e.target.value)}
                    placeholder="Ещё раз"
                    autoComplete="new-password"
                  />
                </label>
              </div>

              {departments.length === 0 && (
                <p className="text-xs" style={{ color: 'var(--warning)' }}>
                  Список отделов пуст — сначала загрузите базу UDB (это делает администратор).
                </p>
              )}

              <button
                type="submit"
                className="btn-primary w-full justify-center py-2.5"
                disabled={busy || departments.length === 0 || regFormInvalid}
              >
                <UserPlus size={16} />
                {busy ? 'Отправка...' : 'Зарегистрироваться'}
              </button>

              <p className="text-center text-xs opacity-60">
                После регистрации доступ откроет администратор.
              </p>
            </form>
          ) : (
            <form className="space-y-3" onSubmit={doForgot}>
              <div
                className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
                style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
              >
                <KeyRound size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span>
                  Укажите логин или почту, с которыми вы регистрировались. Администратор получит
                  уведомление и вышлет на вашу почту временный пароль. После входа по нему
                  приложение попросит задать постоянный пароль.
                </span>
              </div>

              <label className="block">
                <span className="label">Логин или почта</span>
                <div className="relative">
                  <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    className="input pl-9"
                    value={forgotValue}
                    onChange={(e) => setForgotValue(e.target.value)}
                    placeholder="Введите логин или почту"
                    autoComplete="username"
                    autoFocus
                  />
                </div>
              </label>

              <button
                type="submit"
                className="btn-primary w-full justify-center py-2.5"
                disabled={busy || !forgotValue.trim()}
              >
                <KeyRound size={16} />
                {busy ? 'Отправка...' : 'Запросить временный пароль'}
              </button>

              <p className="text-center text-xs opacity-60">
                Вспомнили пароль?{' '}
                <button type="button" className="underline" style={{ color: 'var(--accent)' }} onClick={() => switchMode('login')}>
                  Вернуться ко входу
                </button>
              </p>
            </form>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] opacity-50">
          {APP_NAME} · информационный портал оргтехники и бронирование залов · данные из базы .udb
        </p>
        <p className="mt-2 text-center text-xs">
          <button
            type="button"
            className="underline"
            style={{ color: 'var(--accent)' }}
            onClick={() => window.dispatchEvent(new Event('ps-udb-connect-request'))}
          >
            Подключение к базе данных
          </button>
        </p>
      </div>
    </div>
  );
}

function ModeTab({
  active, onClick, icon: Icon, children,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof LogIn;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={
        'flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ' +
        (active ? 'text-white' : 'opacity-60 hover:opacity-100')
      }
      style={active ? { background: 'var(--accent)' } : undefined}
      onClick={onClick}
    >
      <Icon size={15} />
      {children}
    </button>
  );
}
