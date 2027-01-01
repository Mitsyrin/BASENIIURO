import { useState, type ChangeEvent } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

/**
 * Поле ввода пароля с кнопкой «показать/скрыть».
 * Используется на экране входа/регистрации и в админ-панели.
 */
export default function PasswordInput({
  value, onChange, placeholder, autoComplete, autoFocus, icon: Icon = Lock, className = '',
}: {
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  icon?: typeof Lock;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Icon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
      <input
        className={`input pl-9 pr-10 ${className}`}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
      />
      <button
        type="button"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 opacity-60 transition-opacity hover:opacity-100"
        onClick={() => setVisible((v) => !v)}
        title={visible ? 'Скрыть пароль' : 'Показать пароль'}
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        aria-pressed={visible}
        tabIndex={-1}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}
