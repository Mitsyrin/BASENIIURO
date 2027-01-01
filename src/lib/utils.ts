/**
 * Утилиты для объединения классов с условной логикой.
 */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Форматирует дату в локальный формат.
 */
export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return iso;
  }
}

/**
 * Форматирует дату и время в локальный формат.
 */
export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/**
 * Форматирует число с разделителями.
 */
export function formatNumber(n: number): string {
  return n.toLocaleString('ru-RU');
}

/**
 * Форматирует цену.
 */
export function formatPrice(n: number): string {
  return formatNumber(n) + ' ₽';
}
