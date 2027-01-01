/**
 * Лёгкая шина «локальное изменение → автосинхронизация».
 *
 * Стор (useStore) при каждой мутации вызывает notifyLocalChange(), не зная
 * ничего про UDB. udbSync регистрирует триггер и ведёт очередь/таймеры.
 * Модуль намеренно без импортов — разрывает потенциальный цикл
 * useStore ↔ udbSync.
 */

type Handler = () => void;

let pending = 0;
let lastError = '';
let busyStage = '';
let trigger: Handler | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) {
    try { fn(); } catch { /* слушатель не критичен */ }
  }
}

/** Сколько локальных изменений ещё не выгружено в UDB. */
export function getPendingChanges(): number {
  return pending;
}
export function setPendingChanges(n: number) {
  pending = Math.max(0, n);
  emit();
}
export function clearPendingChanges() {
  pending = 0;
  emit();
}

/** Последняя ошибка фоновой синхронизации ('' — всё в порядке). */
export function getAutoSyncError(): string {
  return lastError;
}
export function setAutoSyncError(msg: string) {
  lastError = msg;
  emit();
}

/** Стадия текущей фоновой синхронизации ('' — ничего не выполняется). */
export function getAutoSyncStage(): string {
  return busyStage;
}
export function setAutoSyncStage(stage: string) {
  busyStage = stage;
  emit();
}

/** Вызывается при каждом изменении счётчика/ошибки (для React-подписки). */
export function subscribePending(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** udbSync регистрирует здесь свою постановку в очередь. */
export function setAutoSyncTrigger(fn: Handler | null) {
  trigger = fn;
}

/** Точка входа для стора: зафиксировать локальное изменение. */
export function notifyLocalChange() {
  pending += 1;
  emit();
  if (trigger) {
    try { trigger(); } catch { /* очередь не должна ронять стор */ }
  }
}
