// ======================== ТИПЫ ========================

/** Отображаемое название приложения (используется в шапке, «О программе», заголовках). */
export const APP_NAME = 'ITBASENIIURO';

/** Автор проекта (подпись внизу приложения и в «О программе»). */
export const APP_AUTHOR = 'Mitsyrin';

/** Ссылка на репозиторий проекта на GitHub (исходники и установщик). */
export const APP_REPO_URL = 'https://github.com/Mitsyrin/BASENIIURO';

export type PrinterStatus = 'active' | 'inactive' | 'repair' | 'reserve' | 'written_off';

/** Человеческие названия статусов оборудования. */
export const PRINTER_STATUS_LABELS: Record<PrinterStatus, string> = {
  active: 'В работе',
  repair: 'В ремонте',
  reserve: 'Резерв',
  inactive: 'Неактивно',
  written_off: 'Списано',
};

/** CSS-класс бейджа для статуса оборудования. */
export function printerStatusBadge(status: PrinterStatus | string): string {
  switch (status) {
    case 'active': return 'badge-active';
    case 'repair': return 'badge-repair';
    case 'reserve': return 'badge-reserve';
    case 'written_off': return 'badge-written-off';
    default: return 'badge-inactive';
  }
}

/** Статусы, при которых оборудование считается выведенным из эксплуатации. */
export function isOutOfService(status: PrinterStatus | string): boolean {
  return status === 'inactive' || status === 'written_off';
}

// ===== КАТЕГОРИИ ОБОРУДОВАНИЯ =====
export type CategoryKind = 'printer' | 'equipment' | 'other' | 'custom';

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  /** Скрыть категорию из левого меню (данные остаются). */
  hiddenInMenu?: boolean;
  /** Порядок отображения в меню (чем меньше — тем выше). */
  sortOrder?: number;
  createdAt: string;
  updatedAt: string;
}

export const CAT_PRINTERS = 'cat_printers';
export const CAT_EQUIPMENT = 'cat_equipment';
export const CAT_OTHER = 'cat_other';

// ===== КАТЕГОРИИ МОДЕЛЕЙ ИЗ ПРИМЕЧАНИЙ =====
export const CAT_MFU = 'cat_mfu';
export const CAT_COPIERS = 'cat_copiers';
export const CAT_PLOTTERS = 'cat_plotters';
export const CAT_FAXES = 'cat_faxes';
export const CAT_COMPUTERS = 'cat_computers';
export const CAT_MONITORS = 'cat_monitors';
export const CAT_UPS = 'cat_ups';
export const CAT_SERVERS = 'cat_servers';
export const CAT_SCANNERS = 'cat_scanners';
export const CAT_LICENSES = 'cat_licenses';
export const CAT_COMPONENTS = 'cat_components';
export const CAT_NETWORK = 'cat_network';
export const CAT_PERIPHERALS = 'cat_peripherals';

/** Все категории моделей, создаваемые автоматически из примечаний. */
export const MODEL_TYPE_CATEGORIES: Array<Pick<Category, 'id' | 'name' | 'kind'>> = [
  { id: CAT_PRINTERS, name: 'Принтеры', kind: 'printer' },
  { id: CAT_MFU, name: 'МФУ', kind: 'printer' },
  { id: CAT_COPIERS, name: 'Копировальные аппараты', kind: 'printer' },
  { id: CAT_PLOTTERS, name: 'Плоттеры', kind: 'printer' },
  { id: CAT_FAXES, name: 'Факсы', kind: 'printer' },
  { id: CAT_COMPUTERS, name: 'Компьютеры', kind: 'equipment' },
  { id: CAT_MONITORS, name: 'Мониторы', kind: 'equipment' },
  { id: CAT_UPS, name: 'ИБП', kind: 'equipment' },
  { id: CAT_SERVERS, name: 'Серверы и СХД', kind: 'equipment' },
  { id: CAT_SCANNERS, name: 'Сканеры', kind: 'equipment' },
  { id: CAT_LICENSES, name: 'Лицензии на ПО', kind: 'other' },
  { id: CAT_COMPONENTS, name: 'Комплектующие', kind: 'equipment' },
  { id: CAT_NETWORK, name: 'Сетевое оборудование', kind: 'equipment' },
  { id: CAT_PERIPHERALS, name: 'Периферия', kind: 'equipment' },
  { id: CAT_OTHER, name: 'Прочее оборудование', kind: 'other' },
];

/** Маппинг «сырого» типа из примечания → id категории. */
const TYPE_TO_CATEGORY: Record<string, string> = {
  'Принтер': CAT_PRINTERS,
  'Термопринтер': CAT_PRINTERS,
  'МФУ': CAT_MFU,
  'Копир': CAT_COPIERS,
  'Плоттер': CAT_PLOTTERS,
  'Факс': CAT_FAXES,
  'Системный блок': CAT_COMPUTERS,
  'ПК в сборе': CAT_COMPUTERS,
  'Моноблок': CAT_COMPUTERS,
  'Неттоп': CAT_COMPUTERS,
  'Ноутбук': CAT_COMPUTERS,
  'Мини ПК (Mini PC)': CAT_COMPUTERS,
  'Мини ПК': CAT_COMPUTERS,
  'Монитор': CAT_MONITORS,
  'ИБП': CAT_UPS,
  'СЕРВЕР (HW)': CAT_SERVERS,
  'СЕРВЕР (СХД)': CAT_SERVERS,
  'Сервер': CAT_SERVERS,
  'Сканер': CAT_SCANNERS,
  'ЛИЦЕНЗИЯ НА ПО': CAT_LICENSES,
  'Блок фиксации (печка)': CAT_COMPONENTS,
  'Флеш-накопитель (USB Flash-накопитель)': CAT_COMPONENTS,
  'Флеш-накопитель': CAT_COMPONENTS,
  'Жесткий диск (HDD, SSD)': CAT_COMPONENTS,
  'Жесткий диск': CAT_COMPONENTS,
  'Маршрутизатор': CAT_NETWORK,
  'Гарнитура': CAT_PERIPHERALS,
  'Документ-камера': CAT_PERIPHERALS,
  'Webcam': CAT_PERIPHERALS,
};

/** Извлекает «Тип: X» из примечаний модели и возвращает id категории. */
export function detectModelCategory(notes?: string): string | null {
  if (!notes) return null;
  const m = /Тип\s*:\s*([^;|]+)/i.exec(notes);
  if (!m) return null;
  const raw = m[1].trim();
  return TYPE_TO_CATEGORY[raw] ?? null;
}

// ===== ОТДЕЛЫ =====
export interface Department {
  id: string;
  name: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ===== ОТВЕТСТВЕННЫЕ ЛИЦА =====
/**
 * keeper — за кем числится техника (эксплуатант, материально ответственное лицо);
 * staff  — обслуживающий персонал: ремонт, выдача расходников, перемещения.
 */
export type ResponsibleRole = 'keeper' | 'staff';

export const RESPONSIBLE_ROLE_LABELS: Record<ResponsibleRole, string> = {
  keeper: 'Ответственный за технику',
  staff: 'Персонал (ремонт, выдача)',
};

export interface ResponsiblePerson {
  id: string;
  fullName: string;      // ФИО (инициалы)
  position: string;      // Должность
  role: ResponsibleRole; // Роль в учёте
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ===== МОДЕЛИ =====
export interface PrinterModel {
  id: string;
  name: string;           // HP LaserJet Pro M404
  brand: string;          // HP, Brother, Canon
  categoryId?: string;    // Привязка к категории оборудования
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ===== ОБОРУДОВАНИЕ (принтеры и прочее) =====
export interface Printer {
  id: string;
  name: string;
  modelId: string;        // Ссылка на модель, а не строка
  categoryId?: string;    // Привязка к категории оборудования
  departmentId?: string;  // Привязка к отделу
  serial: string;
  inventoryNumber?: string;    // Инвентарный номер
  responsiblePerson?: string;  // Ответственное лицо
  ip: string;
  location: string;
  status: PrinterStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ===== ТИПЫ РАСХОДНЫХ МАТЕРИАЛОВ =====
export interface ConsumableTypeItem {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

/** Защищённый тип «Прочее»: в него переносятся позиции при удалении типа. */
export const CONSUMABLE_TYPE_OTHER = 'other';

export const DEFAULT_CONSUMABLE_TYPES: Array<Pick<ConsumableTypeItem, 'id' | 'name'>> = [
  { id: 'toner', name: 'Тонер-картридж' },
  { id: 'drum', name: 'Фотобарабан' },
  { id: 'fuser', name: 'Печка (фьюзер)' },
  { id: 'filter', name: 'Фильтр' },
  { id: CONSUMABLE_TYPE_OTHER, name: 'Прочее' },
];

// ===== РАСХОДНЫЕ МАТЕРИАЛЫ =====
export interface Consumable {
  id: string;
  name: string;
  type: string;                   // id из справочника типов расходников
  compatibleModelIds?: string[];  // Ссылки на модели оборудования
  compatibleModels: string[];     // Названия для поиска и совместимости со старыми данными
  stock: number;
  minStock: number;
  supplier: string;
  price: number;
  createdAt: string;
  updatedAt: string;
}

// ===== ДЕТАЛИ И ЗАПЧАСТИ =====
export interface SparePart {
  id: string;
  name: string;
  /** Тип — id из справочника типов расходных материалов. */
  type: string;
  compatibleModelIds?: string[];  // Ссылки на модели оборудования
  compatibleModels: string[];     // Названия для поиска и совместимости
  serial?: string;                // Серийный номер (необязательно)
  stock: number;                  // Количество на складе
  minStock: number;               // Неснижаемый запас
  supplier: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ===== ИСТОРИЯ ОПЕРАЦИЙ =====
export type OperationType =
  | 'consumption'
  | 'part_writeoff'
  | 'repair'
  | 'return'
  | 'stock_in'
  | 'status_change';

export interface Operation {
  id: string;
  type: OperationType;
  printerId: string;
  printerName: string;     // Дублируем имя для истории
  consumableId?: string;
  consumableName?: string;
  quantity: number;
  reason: string;
  performedAt: string;
  performedBy: string;
  performedById?: string;  // Ссылка на ResponsiblePerson
  repairStartedAt?: string;  // Дата поступления на ремонт
  repairFinishedAt?: string; // Дата окончания ремонта
  repaired?: boolean;        // Итог ремонта: true — отремонтировано, false — не отремонтировано
  repairNote?: string;       // Что сделано при ремонте (выполненные работы)
}

/** Типы записей истории, которые можно редактировать. */
export const EDITABLE_OPERATION_TYPES: OperationType[] = [
  'consumption',
  'part_writeoff',
  'repair',
  'return',
  'status_change',
];

// ===== ПОЛЬЗОВАТЕЛИ (АВТОРИЗАЦИЯ) =====
/**
 * Роль «создатель» (значение developer) — вершина прав: создаётся автоматически
 * при первом запуске, такая учётная запись может быть только одна.
 * Создатель может всё, включая управление другими администраторами.
 * Обычный администратор чужие учётки администраторов не трогает.
 * Логин и пароль создателя задаются в файле .env (см. README).
 */
export type UserRole = 'developer' | 'admin' | 'user';
export type UserStatus = 'pending' | 'approved' | 'blocked';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  developer: 'Создатель',
  admin: 'Администратор',
  user: 'Пользователь',
};

/** Есть ли у учётной записи полные права (создатель). */
export function isDeveloper(user: { role: UserRole } | null | undefined): boolean {
  return user?.role === 'developer';
}

/** Есть ли у учётной записи права администратора (разработчик тоже). */
export function canAdminister(user: { role: UserRole } | null | undefined): boolean {
  return user?.role === 'developer' || user?.role === 'admin';
}

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  pending: 'Ожидает подтверждения',
  approved: 'Доступ разрешён',
  blocked: 'Заблокирован',
};

/** Учётная запись пользователя приложения (хранится локально в IndexedDB). */
export interface AppUser {
  id: string;
  login: string;          // Уникальный логин для входа
  passwordHash: string;   // SHA-256 от соли и пароля
  passwordSalt: string;
  email: string;
  fullName: string;       // ФИО
  position: string;       // Должность
  departmentId?: string;  // Отдел (id из справочника DepartmentDb) — первый из списка, для совместимости
  departmentName?: string; // Название отдела на момент регистрации (резерв, если id не найден)
  /**
   * Отделы пользователя: можно выдать несколько или не выбирать ни одного —
   * тогда техника показывается только по ответственности (responsiblePerson).
   */
  departmentIds?: string[];
  departmentNames?: string[];
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  approvedBy?: string;
  /** Вход выполнен по временному паролю: нужно задать постоянный пароль. */
  mustChangePassword?: boolean;
  /** Пользователь нажал «Забыли пароль» — администратору нужно выдать временный пароль. */
  resetRequestedAt?: string;
  /** Статус запроса на восстановление: ожидает администратора / временный пароль выдан. */
  resetStatus?: 'pending' | 'sent';
  /** Временный пароль (хранится до первого входа по нему, чтобы админ мог отправить письмо повторно). */
  tempPasswordPlain?: string;
  tempPasswordIssuedAt?: string;
}

/**
 * Логин и пароль создателя (первая учётная запись с полными правами).
 * Задаются в файле .env в корне проекта (в репозиторий он не попадает):
 *   VITE_CREATOR_LOGIN=...
 *   VITE_CREATOR_PASSWORD=...
 * Если не заданы — создатель автоматически не создаётся (см. README).
 */
export const DEFAULT_ADMIN_LOGIN = import.meta.env.VITE_CREATOR_LOGIN ?? '';
export const DEFAULT_ADMIN_PASSWORD = import.meta.env.VITE_CREATOR_PASSWORD ?? '';

/** Заданы ли логин и пароль создателя (в .env). */
export const HAS_CREATOR_CREDENTIALS = Boolean(DEFAULT_ADMIN_LOGIN && DEFAULT_ADMIN_PASSWORD);

/** Ключ localStorage с id вошедшего пользователя. */
export const AUTH_SESSION_KEY = 'ps_auth_user_id';

// ===== СТРАНИЦЫ =====
export type Page =
  | 'dashboard'
  | 'equipment'
  | 'repairs'
  | 'writtenOff'
  | 'spareParts'
  | 'consumables'
  | 'history'
  | 'report'
  | 'writtenReport'
  | 'categories'
  | 'consumableTypes'
  | 'models'
  | 'departments'
  | 'responsibles'
  | 'schedule'
  | 'rooms'
  | 'admin'
  | 'notifications'
  | 'support'
  | 'requests'
  | 'tasks'
  | 'settings';

// ===== КАТЕГОРИИ ПО УМОЛЧАНИЮ =====
export const DEFAULT_CATEGORIES: Array<Pick<Category, 'id' | 'name' | 'kind'>> = [
  { id: CAT_PRINTERS, name: 'Принтеры', kind: 'printer' },
  { id: CAT_EQUIPMENT, name: 'Оборудование', kind: 'equipment' },
  { id: CAT_OTHER, name: 'Прочее оборудование', kind: 'other' },
];

/** Категория по умолчанию для записей без явной привязки (импорт старой базы). */
export function categoryOf(item: { categoryId?: string }): string {
  return item.categoryId || CAT_PRINTERS;
}

/** Ключ localStorage для сохранения видимости категорий в Sidebar. */
export const STORAGE_KEY_SHOW_CATEGORIES = 'ps_show_categories';

/* ==================== РАСПИСАНИЕ: ПОМЕЩЕНИЯ И БРОНИ ==================== */

/** Виды отображения календаря. */
export type CalendarView = 'day' | 'week' | 'month' | 'year' | 'agenda';

/** Подписи видов календаря для выпадающего списка. */
export const CALENDAR_VIEW_LABELS: Record<CalendarView, string> = {
  day: 'День',
  week: 'Неделя',
  month: 'Месяц',
  year: 'Год',
  agenda: 'Расписание',
};

/** Помещение для бронирования. */
export interface Room {
  id: string;
  name: string;
  /** Максимальная вместимость (человек). */
  capacity: number;
  /** Описание, оборудование в помещении. */
  description?: string;
  /** Цвет в календаре: индекс из ROOM_COLORS. */
  color?: number;
  /** Когда добавлено. */
  createdAt: string;
  /** Последнее обновление. */
  updatedAt: string;
}

/**
 * Палитра помещений: 6 оттенков, согласованных с CSS-классами .evt-0…5.
 * Цвет помещения позволяет отличать залы в расписании.
 */
export const ROOM_COLORS: Array<{ id: number; name: string; swatch: string }> = [
  { id: 0, name: 'Синий', swatch: '#3d9be9' },
  { id: 1, name: 'Фиолетовый', swatch: '#8b5cf6' },
  { id: 2, name: 'Зелёный', swatch: '#27b065' },
  { id: 3, name: 'Янтарный', swatch: '#e8930c' },
  { id: 4, name: 'Розовый', swatch: '#ec4899' },
  { id: 5, name: 'Бирюзовый', swatch: '#14b8a6' },
];

/** Цвет помещения по индексу (по умолчанию — первый). */
export function roomColor(room?: Room | null) {
  const id = ((room?.color ?? 0) % ROOM_COLORS.length + ROOM_COLORS.length) % ROOM_COLORS.length;
  return ROOM_COLORS[id];
}

/** Тип бронирования. */
export type BookingType = 'meeting' | 'event' | 'personal';

/** Статус бронирования. */
export type BookingStatus = 'confirmed' | 'cancelled' | 'pending';

/** Бронирование помещения. */
export interface Booking {
  id: string;
  /** ID помещения. */
  roomId: string;
  /** Дата бронирования (YYYY-MM-DD). */
  date: string;
  /** Время начала (HH:MM, 24ч). */
  startTime: string;
  /** Время окончания (HH:MM, 24ч). */
  endTime: string;
  /** Имя организатора/бронирующего. */
  organizer: string;
  /**
   * Владелец брони: id учётной записи, создавшей бронь.
   * Пользователь (не администратор) редактирует и удаляет только свои брони.
   * У броней, созданных до включения авторизации, поля нет.
   */
  ownerId?: string;
  ownerName?: string;
  /** Цель бронирования. */
  purpose: string;
  /** Количество участников. */
  participants: number;
  /** Тип бронирования. */
  type: BookingType;
  /** Статус. */
  status: BookingStatus;
  /** Примечания. */
  notes?: string;
  /**
   * Бронь создана обычным пользователем и ждёт подтверждения администратором:
   * администраторам и создателю отправляется уведомление.
   */
  requiresAck?: boolean;
  /** Кто из администраторов/создателя подтвердил бронь. */
  acknowledgedById?: string;
  acknowledgedByName?: string;
  /** Когда администратор подтвердил бронь. */
  acknowledgedAt?: string;
  /** Когда создано. */
  createdAt: string;
  /** Последнее обновление. */
  updatedAt: string;
}

/* ==================== УВЕДОМЛЕНИЯ ==================== */

/**
 * Тип уведомления:
 * - booking-created — пользователь забронировал помещение (для администраторов и создателя);
 * - booking-acknowledged — администратор подтвердил бронь (для владельца брони);
 * - booking-rejected — администрация отклонила бронь и она удалена (для владельца брони);
 * - edit-request-created — пользователь подал заявку в поддержку (для администрации);
 * - edit-request-processed — администрация обработала заявку (для её автора).
 */
export type NotificationKind =
  | 'booking-created'
  | 'booking-acknowledged'
  | 'booking-rejected'
  | 'edit-request-created'
  | 'edit-request-processed';

/** Решение администрации по брони: подтверждена или отклонена. */
export type BookingDecision = 'confirmed' | 'rejected';

/**
 * Уведомление о бронировании или заявке в поддержку.
 * audience='admins' — видят все администраторы и создатель (ждут подтверждения);
 * audience='user' — видит только получатель recipientId.
 */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** Когда создано уведомление. */
  createdAt: string;
  /** ID брони (для уведомлений о бронировании). */
  bookingId?: string;
  roomId?: string;
  roomName?: string;
  /** Дата брони (YYYY-MM-DD). */
  date?: string;
  startTime?: string;
  endTime?: string;
  /** ID заявки в поддержку (для уведомлений о заявках). */
  requestId?: string;
  /** Номер заявки (REQ-001). */
  requestNumber?: string;
  /** Кто создал бронь / подал заявку (пользователь). */
  actorId?: string;
  actorName: string;
  /** Кому адресовано уведомление. */
  audience: 'admins' | 'user';
  /** Для audience='user' — id получателя (владельца брони или автора заявки). */
  recipientId?: string;
  /** Кто из администраторов/создателя подтвердил бронь. */
  acknowledgedById?: string;
  acknowledgedByName?: string;
  acknowledgedAt?: string;
  /**
   * Решение администрации по брони: подтверждена или отклонена.
   * Для audience='admins' — что администратор сделал с уведомлением;
   * для audience='user' — результат рассмотрения брони.
   */
  decision?: BookingDecision;
  /** Когда владелец брони прочитал уведомление (для audience='user'). */
  readAt?: string;
}

/* ==================== Утилиты дат/времени ==================== */

/** Дни недели для заголовка календаря. */
export const WEEKDAY_NAMES: string[] = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Месяцы года. */
export const MONTH_NAMES: string[] = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

/** Получить массив дат для текущей недели (Пн → Вс). */
export function getWeekDates(date: Date): Date[] {
  const d = new Date(date);
  const day = d.getDay();
  // Смещение к понедельнику (0=Вс → 6, 1=Пн → 0, ...)
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  const dates: Date[] = [];
  for (let i = 0; i < 7; i++) {
    dates.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

/** Форматирование даты: DD.MM.YYYY. */
export function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getFullYear()}`;
}

/** Ключ даты для хранения броней: YYYY-MM-DD (локальное время). */
export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Дата без времени. */
export function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Индекс дня недели с понедельника: Пн=0 … Вс=6. */
export function weekdayIndex(d: Date): number {
  return d.getDay() === 0 ? 6 : d.getDay() - 1;
}

/**
 * Сетка месяца: 6 недель по 7 дней, начиная с понедельника.
 * Дни соседних месяцев тоже присутствуют — они нужны для ровной сетки.
 */
export function getMonthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = startOfDay(first);
  start.setDate(first.getDate() - weekdayIndex(first));
  const dates: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    dates.push(d);
  }
  return dates;
}

/** Человекочитаемая дата: «11 декабря 2026». */
export function formatLongDate(d: Date): string {
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
}

/** Форматирование даты: DD MMMM (для заголовка недели). */
export function formatWeekDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const month = MONTH_NAMES[d.getMonth()];
  return `${dd} ${month}`;
}

/** Преобразование времени HH:MM в минуты от полуночи. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Преобразование минут от полуночи в HH:MM. */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Проверка: пересекаются ли два временных интервала. */
export function timesOverlap(
  start1: string, end1: string,
  start2: string, end2: string
): boolean {
  const s1 = timeToMinutes(start1);
  const e1 = timeToMinutes(end1);
  const s2 = timeToMinutes(start2);
  const e2 = timeToMinutes(end2);
  return s1 < e2 && s2 < e1;
}

/** Получить все часы рабочего дня (08:00 → 20:00). */
export const WORK_HOURS: string[] = (() => {
  const hours: string[] = [];
  for (let h = 8; h <= 20; h++) {
    hours.push(`${String(h).padStart(2, '0')}:00`);
  }
  return hours;
})();

// ===== ЗАЯВКИ В ПОДДЕРЖКУ (редактирование данных об оборудовании) =====

/**
 * Статус заявки:
 * - pending — новая, ждёт рассмотрения;
 * - inProgress — администрация взяла в работу;
 * - approved — исполнено;
 * - rejected — отклонено.
 */
export type EditRequestStatus = 'pending' | 'inProgress' | 'approved' | 'rejected';

export interface EditRequest {
  id: string;
  /** Номер заявки в формате «REQ-001». */
  number: string;
  /** ID пользователя, создавшего заявку. */
  userId: string;
  userFullName: string;
  userPosition: string;
  /**
   * Список техники, к которой относится заявка.
   * Пустой массив — заявка без привязки к технике (просто обращение текстом).
   */
  printers: Array<{
    id: string;
    name: string;
    modelName?: string;
  }>;
  /** Что нужно изменить (или что требуется пользователю). */
  changes: string;
  /** По какой причине (необязательно). */
  reason: string;
  /** Статус рассмотрения. */
  status: EditRequestStatus;
  /**
   * Что именно изменила администрация по этой заявке (например, «Расположение: было —
   * Кабинет 204, стало — Кабинет 101»). Если изменений не было — только примечание.
   */
  adminChanges?: string;
  /** Решение администрации или причина отказа. */
  adminComment?: string;
  /** Дата создания. */
  createdAt: string;
  /** Дата обновления заявки (взятие в работу, обработка). */
  updatedAt?: string;
  /** Дата рассмотрения. */
  processedAt?: string;
  /** ID администратора/создателя, обработавшего заявку. */
  processedBy?: string;
}

// ===== ЗАДАЧИ (заметки администратора) =====

/** Приоритет задачи. */
export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: 'Срочно',
  high: 'Высокий',
  normal: 'Обычный',
  low: 'Низкий',
};

export const TASK_PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: 'var(--danger)',
  high: 'var(--warning)',
  normal: 'var(--accent)',
  low: 'var(--text-secondary)',
};

/** Статус задачи. */
export type TaskStatus = 'open' | 'inProgress' | 'done';

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: 'Открыта',
  inProgress: 'В работе',
  done: 'Выполнена',
};

/** Задача (заметка) администратора. */
export interface Task {
  id: string;
  /** Отдел, к которому относится задача. */
  departmentId?: string;
  departmentName?: string;
  /** Место расположения (кабинет, помещение). */
  location: string;
  /** Что нужно сделать. */
  description: string;
  /** Приоритет. */
  priority: TaskPriority;
  /** Статус. */
  status: TaskStatus;
  /** Срок: дата «с» (начало). */
  startDate?: string;
  /** Срок: дата «до» (крайний срок). */
  dueDate?: string;
  /** Примечания. */
  notes?: string;
  /** Кто создал (ID пользователя). */
  createdBy: string;
  createdByName: string;
  /** Дата создания. */
  createdAt: string;
  /** Дата обновления. */
  updatedAt?: string;
  /** Кто выполнил (ID). */
  completedBy?: string;
  completedByName?: string;
  /** Дата выполнения. */
  completedAt?: string;
}
