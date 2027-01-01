import { Calendar } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DateRange, DateRangePreset } from '@/lib/selectors';

const PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'all', label: 'Всё время' },
  { id: 'day', label: 'День' },
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'year', label: 'Год' },
  { id: 'custom', label: 'Период' },
];

/** Переключатель периода истории: неделя / месяц / год / свой диапазон. */
export function DateRangeFilter({
  preset,
  custom,
  onChange,
  className,
}: {
  preset: DateRangePreset;
  custom?: DateRange;
  onChange: (preset: DateRangePreset, custom?: DateRange) => void;
  className?: string;
}) {
  const setPreset = (next: DateRangePreset) => {
    if (next === 'custom') {
      const now = new Date();
      const monthAgo = new Date(now);
      monthAgo.setMonth(monthAgo.getMonth() - 1);
      const toInput = (d: Date) => {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      };
      onChange('custom', custom?.from
        ? custom
        : { from: toInput(monthAgo), to: toInput(now) });
      return;
    }
    onChange(next, undefined);
  };

  const setCustom = (patch: Partial<DateRange>) => {
    onChange('custom', { ...custom, ...patch });
  };

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Calendar size={14} className="opacity-50" />
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPreset(p.id)}
            className={cn(
              'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
              preset === p.id ? 'text-white' : 'opacity-70 hover:opacity-100'
            )}
            style={
              preset === p.id
                ? { background: 'var(--accent)', color: '#fff' }
                : { background: 'var(--bg)', border: '1px solid var(--border)' }
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            className="input w-auto text-xs"
            value={custom?.from ? custom.from.slice(0, 10) : ''}
            onChange={(e) => setCustom({ from: e.target.value || undefined })}
            aria-label="Дата начала"
          />
          <span className="text-xs opacity-50">—</span>
          <input
            type="date"
            className="input w-auto text-xs"
            value={custom?.to ? custom.to.slice(0, 10) : ''}
            onChange={(e) => setCustom({ to: e.target.value || undefined })}
            aria-label="Дата окончания"
          />
        </div>
      )}
    </div>
  );
}
