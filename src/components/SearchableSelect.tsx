import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Вариант списка: значение (id) и подпись для отображения. */
export interface SearchableOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  /** Подпись, когда ничего не выбрано. */
  placeholder?: string;
  /** Подпись во время поиска. */
  searchPlaceholder?: string;
  /** Текст, если список пуст. */
  emptyText?: string;
  /** Текст, если по запросу ничего не найдено. */
  noMatchText?: string;
  /** Иконка слева (например, «отдел»). */
  icon?: typeof ChevronDown;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Нормализация для поиска: регистр и «ё» не важны. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/**
 * Выпадающий список с поиском: варианты не помещаются в обычный select,
 * а выбрать нужно точное значение. Открывается по клику, фильтрует по всем
 * словам запроса, поддерживает клавиатуру (стрелки, Enter, Escape) и
 * закрывается по клику вне поля.
 */
export default function SearchableSelect({
  options, value, onChange,
  placeholder = 'Выберите значение',
  searchPlaceholder = 'Поиск...',
  emptyText = 'Список пуст',
  noMatchText = 'Ничего не найдено',
  icon: Icon,
  disabled = false,
  ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  /** Запрос поиска: пусто — показывать все варианты. */
  const [search, setSearch] = useState('');
  /** Текст в поле, пока список открыт. */
  const [inputValue, setInputValue] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  /** Отфильтрованный список: совпадение по каждому слову запроса. */
  const filtered = useMemo(() => {
    const terms = normalize(search).split(' ').filter(Boolean);
    if (terms.length === 0) return options;
    return options.filter((o) => {
      const hay = normalize(o.label);
      return terms.every((t) => hay.includes(t));
    });
  }, [options, search]);

  const openList = () => {
    if (disabled || open) return;
    setSearch('');
    setInputValue(selected?.label ?? '');
    const idx = options.findIndex((o) => o.value === value);
    setActive(idx >= 0 ? idx : 0);
    setOpen(true);
  };

  const closeList = () => {
    setOpen(false);
    setSearch('');
  };

  const selectOption = (opt: SearchableOption) => {
    onChange(opt.value);
    closeList();
  };

  // При открытии выделяем текущее значение: ввод сразу заменяет его запросом.
  useEffect(() => {
    if (open) inputRef.current?.select();
  }, [open]);

  // Клик вне поля закрывает список.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) closeList();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Активная опция всегда видна в списке.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open, filtered.length]);

  const displayValue = open ? inputValue : (selected?.label ?? '');

  const changeInput = (v: string) => {
    if (!open) setOpen(true);
    setInputValue(v);
    setSearch(v);
    setActive(0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) { openList(); return; }
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { openList(); return; }
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      // Enter не отправляет форму, пока список открыт: сначала выбираем вариант.
      if (!open) return;
      e.preventDefault();
      const opt = filtered[active] ?? filtered[0];
      if (opt) selectOption(opt);
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); closeList(); }
    } else if (e.key === 'Tab') {
      if (open) closeList();
    }
  };

  return (
    <div className="relative" ref={rootRef}>
      <div className="relative">
        {Icon && (
          <Icon
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50"
          />
        )}
        <input
          ref={inputRef}
          className={cn('input', Icon ? 'pl-9' : 'pl-3', value && !disabled ? 'pr-14' : 'pr-9')}
          value={displayValue}
          placeholder={open ? searchPlaceholder : placeholder}
          onChange={(e) => changeInput(e.target.value)}
          onFocus={openList}
          onClick={openList}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && filtered[active] ? `${listId}-${active}` : undefined}
          aria-label={ariaLabel}
          autoComplete="off"
          disabled={disabled}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              className="rounded p-1 opacity-50 transition-opacity hover:opacity-100"
              aria-label="Очистить"
              onClick={() => { onChange(''); closeList(); }}
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            className={cn(
              'rounded p-1 opacity-50 transition-transform hover:opacity-100',
              open && 'rotate-180'
            )}
            aria-label={open ? 'Закрыть список' : 'Открыть список'}
            onClick={() => {
              if (open) {
                closeList();
              } else {
                inputRef.current?.focus();
                openList();
              }
            }}
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </div>

      {open && (
        <div
          className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg shadow-2xl"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          <div className="max-h-60 overflow-y-auto py-1">
            {options.length === 0 ? (
              <p className="px-3 py-2 text-xs opacity-60">{emptyText}</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-2 text-xs opacity-60">{noMatchText}</p>
            ) : (
              <ul id={listId} role="listbox" aria-label={ariaLabel} ref={listRef}>
                {filtered.map((o, i) => {
                  const isActive = i === active;
                  const isSelected = o.value === value;
                  return (
                    <li
                      key={o.value}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={isSelected}
                      data-active={isActive}
                      className="cursor-pointer px-3 py-2 text-sm"
                      style={{
                        background: isActive ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : undefined,
                        color: isSelected ? 'var(--accent)' : undefined,
                      }}
                      onMouseEnter={() => setActive(i)}
                      // preventDefault — чтобы клик по варианту не снимал фокус с поля
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectOption(o)}
                    >
                      {o.label}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
