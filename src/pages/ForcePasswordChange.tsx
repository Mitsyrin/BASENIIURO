import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useStore } from '@/store/useStore';
import PasswordInput from '@/components/PasswordInput';
import { APP_NAME } from '@/types';

/**
 * Экран после входа по временному паролю: пользователь обязан задать постоянный пароль
 * (текущий временный → новый → повтор нового), как при смене пароля.
 */
export default function ForcePasswordChange() {
  const { currentUser, changePasswordAfterReset, logout } = useStore();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!oldPassword) {
      setError('Введите текущий (временный) пароль');
      return;
    }
    if (newPassword.length < 6) {
      setError('Новый пароль должен быть не короче 6 символов');
      return;
    }
    if (newPassword !== newPassword2) {
      setError('Новый пароль и повтор не совпадают');
      return;
    }

    setBusy(true);
    try {
      const res = await changePasswordAfterReset(oldPassword, newPassword);
      if (!res.ok) setError(res.error || 'Не удалось сменить пароль');
      // При успехе currentUser.mustChangePassword снимается — App покажет приложение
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
        <div className="mb-5 flex flex-col items-center gap-2 text-center">
          <span className="brand text-2xl">
            <span className="brand__it">IT</span>
            <span className="brand__store">INFO</span>
            <span className="brand__niiuro">NIIURO</span>
          </span>
          <p className="text-xs uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            {APP_NAME} · смена временного пароля
          </p>
        </div>

        <div className="card fade-in space-y-4">
          <div className="flex items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
              style={{ background: 'color-mix(in srgb, var(--warning) 18%, transparent)', color: 'var(--warning)' }}
            >
              <ShieldCheck size={20} />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">Задайте постоянный пароль</h2>
              <p className="mt-1 text-sm opacity-70">
                {currentUser?.fullName || currentUser?.login}, вы вошли по временному паролю.
                Чтобы продолжить работу, придумайте новый постоянный пароль.
              </p>
            </div>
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

          <form className="space-y-3" onSubmit={submit}>
            <label className="block">
              <span className="label">Текущий пароль (временный)</span>
              <PasswordInput
                icon={Lock}
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Введите временный пароль из письма"
                autoComplete="current-password"
                autoFocus
              />
            </label>

            <label className="block">
              <span className="label">Новый пароль</span>
              <PasswordInput
                icon={KeyRound}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Не короче 6 символов"
                autoComplete="new-password"
              />
            </label>

            <label className="block">
              <span className="label">Повторите новый пароль</span>
              <PasswordInput
                icon={KeyRound}
                value={newPassword2}
                onChange={(e) => setNewPassword2(e.target.value)}
                placeholder="Ещё раз новый пароль"
                autoComplete="new-password"
              />
              <span className="mt-1 flex items-center gap-1.5 text-[11px] opacity-60">
                <CheckCircle2 size={12} />
                После сохранения пароль из письма перестанет действовать.
              </span>
            </label>

            <button
              type="submit"
              className="btn-primary w-full justify-center py-2.5"
              disabled={busy || !oldPassword || !newPassword || !newPassword2}
            >
              <KeyRound size={16} />
              {busy ? 'Сохранение...' : 'Сохранить пароль и продолжить'}
            </button>

            <button
              type="button"
              className="btn-secondary w-full justify-center"
              onClick={logout}
              disabled={busy}
            >
              <LogOut size={15} />
              Выйти
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-[11px] opacity-50">
          {APP_NAME} · данные из локальной базы, режим только чтения
        </p>
      </div>
    </div>
  );
}
