import { create } from 'zustand';
import type {
  AppNotification, AppUser, Booking, Category, Consumable, ConsumableTypeItem, Department,
  EditRequest, Operation, Page, Printer, PrinterModel, ResponsiblePerson, ResponsibleRole,
  Room, Task, UserStatus,
} from '@/types';
import {
  AUTH_SESSION_KEY, DEFAULT_ADMIN_LOGIN, DEFAULT_ADMIN_PASSWORD, HAS_CREATOR_CREDENTIALS, DEFAULT_CATEGORIES,
  DEFAULT_CONSUMABLE_TYPES, MODEL_TYPE_CATEGORIES, canAdminister, isDeveloper,
} from '@/types';
import {
  CategoryDb, ConsumableDb, ConsumableTypeDb, DepartmentDb, OperationDb,
  PrinterDb, PrinterModelDb, ResponsibleDb, UserDb,
} from '@/lib/db';
import * as scheduleDb from '@/lib/scheduleDb';
import * as notificationsDb from '@/lib/notificationsDb';
import * as editRequestsDb from '@/lib/editRequestsDb';
import * as tasksDb from '@/lib/tasksDb';
import { generateSalt, generateTempPassword, hashPassword, isValidEmail, isValidLogin, normalizeName, verifyPassword } from '@/lib/auth';

/** Страницы приложения: техника, отчёт, расписание, помещения, настройки, админ-панель, уведомления, поддержка, заявки, задачи. */
export type ViewerPage = Extract<Page, 'equipment' | 'writtenReport' | 'schedule' | 'rooms' | 'settings' | 'admin' | 'notifications' | 'support' | 'requests' | 'tasks'>;

export interface AuthResult {
  ok: boolean;
  error?: string;
}

export interface IssueTempResult extends AuthResult {
  /** Выданный временный пароль (для отправки на почту пользователя). */
  tempPassword?: string;
  user?: AppUser;
}

export interface RegisterPayload {
  login: string;
  password: string;
  email: string;
  fullName: string;
  position: string;
  departmentId: string;
  departmentName: string;
}

export interface UserPatch {
  login?: string;
  email?: string;
  fullName?: string;
  position?: string;
  departmentId?: string;
  departmentName?: string;
  /** Отделы пользователя: несколько либо ни одного (поиск только по ответственности). */
  departmentIds?: string[];
  departmentNames?: string[];
  role?: AppUser['role'];
  status?: UserStatus;
  /** Новый пароль (необязательно при редактировании). */
  password?: string;
  /** Текущий (старый) пароль — обязателен при смене пароля своей учётной записи. */
  oldPassword?: string;
}

interface ViewerState {
  page: ViewerPage;
  setPage: (p: ViewerPage) => void;

  theme: 'dark' | 'light';
  toggleTheme: () => void;

  printers: Printer[];
  models: PrinterModel[];
  categories: Category[];
  departments: Department[];
  responsibles: ResponsiblePerson[];
  consumables: Consumable[];
  consumableTypes: ConsumableTypeItem[];
  operations: Operation[];

  // ---- Расписание: помещения и брони ----
  rooms: Room[];
  bookings: Booking[];
  /** Загрузить помещения и брони из локальной базы. */
  loadSchedule: () => Promise<void>;
  addRoom: (room: Room) => void;
  updateRoom: (room: Room) => void;
  removeRoom: (id: string) => void;
  addBooking: (booking: Booking) => void;
  updateBooking: (booking: Booking) => void;
  removeBooking: (id: string) => void;
  /**
   * Права на бронь: администратор — любая, пользователь — только своя.
   * Брони, созданные до включения авторизации (без ownerId), доступны
   * только администратору.
   */
  canManageBooking: (booking: Booking | null | undefined) => boolean;

  // ---- Уведомления о бронированиях ----
  /** Уведомления: о новых бронях пользователей и о подтверждении брони. */
  notifications: AppNotification[];
  /** Загрузить уведомления из локальной базы. */
  loadNotifications: () => Promise<void>;
  /**
   * Администратор/создатель подтверждает бронь: уведомление помечается
   * подтверждённым, бронь — тоже, а владельцу уходит уведомление,
   * что администраторы осведомлены.
   */
  acknowledgeBookingNotification: (notificationId: string) => Promise<AuthResult>;
  /**
   * Администратор/создатель отклоняет бронь: бронь автоматически удаляется,
   * уведомление помечается отклонённым, а владельцу уходит уведомление,
   * что администрация не подтверждает бронь.
   */
  rejectBookingNotification: (notificationId: string) => Promise<AuthResult>;
  /** Отметить уведомления пользователя прочитанными. */
  markUserNotificationsRead: () => Promise<void>;
  /** Удалить одно уведомление (очистить из колокольчика). */
  deleteNotification: (notificationId: string) => Promise<void>;
  /**
   * Очистить обработанные/просмотренные уведомления текущего пользователя:
   * для администрации — подтверждённые и отклонённые, для пользователя — прочитанные.
   */
  clearProcessedNotifications: () => Promise<void>;

  // ---- Заявки в поддержку ----
  /** Все заявки (админка) или заявки пользователя — в зависимости от роли. */
  editRequests: EditRequest[];
  /**
   * Техника, которую нужно подставить в форму новой заявки
   * (переход «Сообщить о неточности» из карточки оборудования).
   */
  supportDraftPrinterId: string | null;
  setSupportDraftPrinterId: (id: string | null) => void;
  /** Загрузить заявки: администрации — все, пользователю — только свои. */
  loadEditRequests: () => Promise<void>;
  /**
   * Обновить заявку: «взято в работу», описание сделанных изменений, примечание,
   * статус. Автору уходит уведомление о результате.
   */
  updateEditRequest: (
    id: string,
    patch: {
      status?: EditRequest['status'];
      adminChanges?: string;
      adminComment?: string;
    }
  ) => Promise<AuthResult>;
  /** Удалить свою заявку (если она ещё не обработана). */
  deleteEditRequest: (id: string) => Promise<AuthResult>;
  /**
   * Зарегистрировать заявку, созданную пользователем: сохранить и уведомить
   * администрацию. Возвращает номер заявки.
   */
  createEditRequest: (
    payload: Omit<EditRequest, 'id' | 'number' | 'userId' | 'userFullName' | 'userPosition' | 'status' | 'createdAt'>
  ) => Promise<AuthResult & { number?: string }>;

  // ---- Задачи (заметки администратора) ----
  tasks: Task[];
  loadTasks: () => Promise<void>;
  addTask: (payload: Omit<Task, 'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'status'>) => Promise<AuthResult>;
  updateTask: (id: string, patch: Partial<Omit<Task, 'id' | 'createdBy' | 'createdByName' | 'createdAt'>>) => Promise<AuthResult>;
  deleteTask: (id: string) => Promise<AuthResult>;
  completeTask: (id: string) => Promise<AuthResult>;

  // ---- Авторизация ----
  users: AppUser[];
  currentUser: AppUser | null;
  /** Завершена ли проверка сессии и загрузка пользователей. */
  authReady: boolean;

  /** Загрузка выполняется один раз при старте; мутаций в сторе нет. */
  loadAll: () => Promise<void>;

  initAuth: () => Promise<void>;
  loadUsers: () => Promise<void>;
  login: (loginOrEmail: string, password: string) => Promise<AuthResult>;
  register: (payload: RegisterPayload) => Promise<AuthResult>;
  logout: () => void;
  approveUser: (id: string) => Promise<void>;
  setUserStatus: (id: string, status: UserStatus) => Promise<AuthResult>;
  updateUser: (id: string, patch: UserPatch) => Promise<AuthResult>;
  deleteUser: (id: string) => Promise<AuthResult>;

  /** Запрос «Забыли пароль»: уведомление администратору о необходимости выдать временный пароль. */
  requestPasswordReset: (loginOrEmail: string) => Promise<AuthResult>;
  /** Выдать временный пароль: пользователь сможет войти и сменит его на постоянный. */
  issueTempPassword: (id: string) => Promise<IssueTempResult>;
  /** Отклонить запрос на восстановление (например, пользователь вспомнил пароль). */
  cancelPasswordReset: (id: string) => Promise<AuthResult>;
  /** Смена пароля после входа по временному: старый (временный) пароль + новый + повтор. */
  changePasswordAfterReset: (oldPassword: string, newPassword: string) => Promise<AuthResult>;

  getModelName: (modelId: string) => string;
  getCategoryName: (id?: string) => string;
  getDepartmentName: (id?: string) => string;
  /** Отделы пользователя: несколько либо ни одного (поиск только по ответственности). */
  getUserDepartments: (user?: AppUser | null) => Array<{ id: string; name: string }>;
  /** Категория устройства: ручная либо из категории его модели. */
  printerCategoryId: (p: Printer) => string | undefined;
  /** Отдел устройства: привязка либо отдел, разобранный из строки размещения. */
  printerDepartmentLabel: (p: Printer) => string;
}

/**
 * Отдел устройства из строки размещения: формат «Корпус : Отдел — ФИО»,
 * отдел — последний сегмент перед ответственным.
 */
function departmentFromLocation(location: string): string {
  const base = (location || '').split(' — ')[0];
  const parts = base.split(' : ');
  return (parts[parts.length - 1] || '').trim();
}

/** Ожидающие подтверждения — в начале списка, затем новые регистрации выше. */
function sortUsers(list: AppUser[]): AppUser[] {
  return [...list].sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (b.status === 'pending' && a.status !== 'pending') return 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

// Защита от двойного создания первого администратора (React StrictMode).
let authInitPromise: Promise<void> | null = null;

/** Уникальный идентификатор уведомления. */
function notificationId(): string {
  return `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Уведомление администраторам и создателю о том, что пользователь забронировал
 * помещение на определённое время или день.
 */
function buildBookingNotification(booking: Booking, actor: AppUser, rooms: Room[]): AppNotification {
  const roomName = rooms.find((r) => r.id === booking.roomId)?.name ?? 'помещение';
  return {
    id: notificationId(),
    kind: 'booking-created',
    createdAt: new Date().toISOString(),
    bookingId: booking.id,
    roomId: booking.roomId,
    roomName,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
    actorId: actor.id,
    actorName: actor.fullName || actor.login,
    audience: 'admins',
  };
}

export const useStore = create<ViewerState>((set, get) => ({
  page: 'equipment',
  setPage: (page) => set({ page }),

  theme: (localStorage.getItem('ps_theme') as 'dark' | 'light') ?? 'dark',
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('ps_theme', next);
    set({ theme: next });
    document.documentElement.classList.toggle('light', next === 'light');
    document.documentElement.classList.toggle('dark', next === 'dark');
  },

  printers: [],
  models: [],
  categories: [],
  departments: [],
  responsibles: [],
  consumables: [],
  consumableTypes: [],
  operations: [],

  rooms: [],
  bookings: [],
  notifications: [],

  users: [],
  currentUser: null,
  authReady: false,

  loadSchedule: async () => {
    const [rooms, bookings, notifications] = await Promise.all([
      scheduleDb.getRooms(),
      scheduleDb.getBookings(),
      notificationsDb.getNotifications(),
    ]);
    set({ rooms, bookings, notifications });
  },

  addRoom: (room) => {
    void scheduleDb.saveRoom(room);
    set((state) => ({ rooms: [...state.rooms, room] }));
  },
  updateRoom: (room) => {
    void scheduleDb.saveRoom(room);
    set((state) => ({ rooms: state.rooms.map((r) => (r.id === room.id ? room : r)) }));
  },
  removeRoom: (id) => {
    void scheduleDb.deleteRoom(id);
    set((state) => ({ rooms: state.rooms.filter((r) => r.id !== id) }));
  },

  addBooking: (booking) => {
    const me = get().currentUser;
    // Бронь обычного пользователя требует подтверждения администратором:
    // администраторам и создателю уходит уведомление о новой брони.
    const needsAck = me?.role === 'user';
    const toSave: Booking = needsAck ? { ...booking, requiresAck: true } : booking;
    void scheduleDb.saveBooking(toSave);
    set((state) => ({ bookings: [...state.bookings, toSave] }));
    if (needsAck && me) {
      const n = buildBookingNotification(toSave, me, get().rooms);
      void notificationsDb.saveNotification(n).catch(() => undefined);
      set((state) => ({ notifications: [n, ...state.notifications] }));
    }
  },
  updateBooking: (booking) => {
    const me = get().currentUser;
    const prev = get().bookings.find((b) => b.id === booking.id);
    // Пользователь изменил время, день или помещение брони — прежнее
    // подтверждение больше не действует: сбрасываем его и уведомляем
    // администраторов заново.
    const rescheduled = Boolean(prev) && Boolean(prev) && (
      prev!.roomId !== booking.roomId ||
      prev!.date !== booking.date ||
      prev!.startTime !== booking.startTime ||
      prev!.endTime !== booking.endTime
    );
    const needsAck = me?.role === 'user' && booking.ownerId === me.id;
    const toSave: Booking = needsAck && rescheduled
      ? {
          ...booking,
          requiresAck: true,
          acknowledgedById: undefined,
          acknowledgedByName: undefined,
          acknowledgedAt: undefined,
        }
      : booking;
    void scheduleDb.saveBooking(toSave);
    set((state) => ({ bookings: state.bookings.map((b) => (b.id === toSave.id ? toSave : b)) }));
    if (needsAck && rescheduled && me) {
      // Старые неподтверждённые уведомления по этой брони больше не актуальны.
      const staleIds = get()
        .notifications.filter((n) => n.bookingId === toSave.id && !n.acknowledgedAt)
        .map((n) => n.id);
      if (staleIds.length) {
        void notificationsDb.deleteNotifications(staleIds).catch(() => undefined);
        set((state) => ({ notifications: state.notifications.filter((n) => !staleIds.includes(n.id)) }));
      }
      const n = buildBookingNotification(toSave, me, get().rooms);
      void notificationsDb.saveNotification(n).catch(() => undefined);
      set((state) => ({ notifications: [n, ...state.notifications] }));
    }
  },
  removeBooking: (id) => {
    void scheduleDb.deleteBooking(id);
    // Неподтверждённые уведомления по удалённой брони администраторам не нужны.
    const staleIds = get()
      .notifications.filter((n) => n.bookingId === id && !n.acknowledgedAt)
      .map((n) => n.id);
    if (staleIds.length) {
      void notificationsDb.deleteNotifications(staleIds).catch(() => undefined);
      set((state) => ({ notifications: state.notifications.filter((n) => !staleIds.includes(n.id)) }));
    }
    set((state) => ({ bookings: state.bookings.filter((b) => b.id !== id) }));
  },

  canManageBooking: (booking) => {
    if (!booking) return false;
    if (canAdminister(get().currentUser)) return true;
    const me = get().currentUser;
    if (!me) return false;
    // Бронь без владельца (создана до авторизации) — только администратор
    return Boolean(booking.ownerId) && booking.ownerId === me.id;
  },

  loadNotifications: async () => {
    try {
      const notifications = await notificationsDb.getNotifications();
      set({ notifications });
    } catch {
      // Ошибка чтения уведомлений не должна ломать приложение
    }
  },

  acknowledgeBookingNotification: async (notificationId) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) {
      return { ok: false, error: 'Подтверждать брони может только администратор или создатель' };
    }
    const n = get().notifications.find((x) => x.id === notificationId);
    if (!n) return { ok: false, error: 'Уведомление не найдено' };
    if (n.decision === 'rejected') return { ok: false, error: 'Бронь уже отклонена' };
    if (n.acknowledgedAt || n.decision === 'confirmed') return { ok: true };

    const now = new Date().toISOString();
    const ackName = me.fullName || me.login;
    const updated: AppNotification = {
      ...n,
      decision: 'confirmed',
      acknowledgedById: me.id,
      acknowledgedByName: ackName,
      acknowledgedAt: now,
    };
    try {
      await notificationsDb.saveNotification(updated);
    } catch {
      return { ok: false, error: 'Не удалось сохранить подтверждение' };
    }
    set((state) => ({ notifications: state.notifications.map((x) => (x.id === updated.id ? updated : x)) }));

    // Бронь помечаем подтверждённой — владелец увидит это в деталях брони.
    const booking = get().bookings.find((b) => b.id === n.bookingId);
    if (booking) {
      const updatedBooking: Booking = {
        ...booking,
        acknowledgedById: me.id,
        acknowledgedByName: ackName,
        acknowledgedAt: now,
        updatedAt: now,
      };
      void scheduleDb.saveBooking(updatedBooking);
      set((state) => ({ bookings: state.bookings.map((b) => (b.id === booking.id ? updatedBooking : b)) }));
    }

    // Владелец брони получает уведомление: администраторы осведомлены.
    if (n.actorId) {
      const userNotif: AppNotification = {
        id: `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'booking-acknowledged',
        createdAt: now,
        bookingId: n.bookingId,
        roomId: n.roomId,
        roomName: n.roomName,
        date: n.date,
        startTime: n.startTime,
        endTime: n.endTime,
        actorId: n.actorId,
        actorName: n.actorName,
        audience: 'user',
        recipientId: n.actorId,
        decision: 'confirmed',
        acknowledgedById: me.id,
        acknowledgedByName: ackName,
        acknowledgedAt: now,
      };
      try {
        await notificationsDb.saveNotification(userNotif);
      } catch {
        // Бронь уже подтверждена — потеря уведомления не критична
      }
      set((state) => ({ notifications: [userNotif, ...state.notifications] }));
    }
    return { ok: true };
  },

  rejectBookingNotification: async (notificationId) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) {
      return { ok: false, error: 'Отклонять брони может только администратор или создатель' };
    }
    const n = get().notifications.find((x) => x.id === notificationId);
    if (!n) return { ok: false, error: 'Уведомление не найдено' };
    if (n.decision === 'rejected') return { ok: true };
    if (n.acknowledgedAt || n.decision === 'confirmed') {
      return { ok: false, error: 'Бронь уже подтверждена — отклонить её нельзя' };
    }

    const now = new Date().toISOString();
    const ackName = me.fullName || me.login;
    const updated: AppNotification = {
      ...n,
      decision: 'rejected',
      acknowledgedById: me.id,
      acknowledgedByName: ackName,
      acknowledgedAt: now,
    };
    try {
      await notificationsDb.saveNotification(updated);
    } catch {
      return { ok: false, error: 'Не удалось сохранить отклонение брони' };
    }
    set((state) => ({ notifications: state.notifications.map((x) => (x.id === updated.id ? updated : x)) }));

    // Бронь автоматически удаляется — место снова свободно.
    const bookingId = n.bookingId;
    if (bookingId) {
      void scheduleDb.deleteBooking(bookingId);
      set((state) => ({ bookings: state.bookings.filter((b) => b.id !== bookingId) }));
      // Прочие уведомления администрации по этой брони больше не актуальны.
      const staleIds = get()
        .notifications.filter((x) => x.bookingId === bookingId && x.id !== updated.id && x.audience === 'admins')
        .map((x) => x.id);
      if (staleIds.length) {
        void notificationsDb.deleteNotifications(staleIds).catch(() => undefined);
        set((state) => ({ notifications: state.notifications.filter((x) => !staleIds.includes(x.id)) }));
      }
    }

    // Владелец брони получает уведомление: администрация не подтверждает бронь.
    if (n.actorId) {
      const userNotif: AppNotification = {
        id: `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'booking-rejected',
        createdAt: now,
        bookingId: n.bookingId,
        roomId: n.roomId,
        roomName: n.roomName,
        date: n.date,
        startTime: n.startTime,
        endTime: n.endTime,
        actorId: n.actorId,
        actorName: n.actorName,
        audience: 'user',
        recipientId: n.actorId,
        decision: 'rejected',
        acknowledgedById: me.id,
        acknowledgedByName: ackName,
        acknowledgedAt: now,
      };
      try {
        await notificationsDb.saveNotification(userNotif);
      } catch {
        // Бронь уже удалена — потеря уведомления не критична
      }
      set((state) => ({ notifications: [userNotif, ...state.notifications] }));
    }
    return { ok: true };
  },

  markUserNotificationsRead: async () => {
    const me = get().currentUser;
    if (!me) return;
    const unread = get().notifications.filter(
      (n) => n.audience === 'user' && n.recipientId === me.id && !n.readAt
    );
    if (unread.length === 0) return;
    const now = new Date().toISOString();
    const updated = unread.map((n) => ({ ...n, readAt: now }));
    try {
      await Promise.all(updated.map((n) => notificationsDb.saveNotification(n)));
    } catch {
      return;
    }
    const ids = new Set(updated.map((n) => n.id));
    set((state) => ({
      notifications: state.notifications.map((n) => (ids.has(n.id) ? { ...n, readAt: now } : n)),
    }));
  },

  deleteNotification: async (notificationId) => {
    try {
      await notificationsDb.deleteNotifications([notificationId]);
    } catch {
      // Даже если база недоступна — убираем уведомление из интерфейса
    }
    set((state) => ({ notifications: state.notifications.filter((n) => n.id !== notificationId) }));
  },

  clearProcessedNotifications: async () => {
    const me = get().currentUser;
    if (!me) return;
    const isAdmin = canAdminister(me);
    const ids = get()
      .notifications.filter((n) => {
        if (isAdmin) {
          // У администрации обработанные: подтверждённые или отклонённые.
          return n.audience === 'admins' && Boolean(n.acknowledgedAt || n.decision);
        }
        // У пользователя просмотренные: прочитанные.
        return n.audience === 'user' && n.recipientId === me.id && Boolean(n.readAt);
      })
      .map((n) => n.id);
    if (ids.length === 0) return;
    try {
      await notificationsDb.deleteNotifications(ids);
    } catch {
      // Не критично — чистим интерфейс
    }
    const idSet = new Set(ids);
    set((state) => ({ notifications: state.notifications.filter((n) => !idSet.has(n.id)) }));
  },

  editRequests: [],

  tasks: [],

  supportDraftPrinterId: null,
  setSupportDraftPrinterId: (id) => set({ supportDraftPrinterId: id }),

  loadEditRequests: async () => {
    const me = get().currentUser;
    if (!me) {
      set({ editRequests: [] });
      return;
    }
    try {
      const all = canAdminister(me)
        ? await editRequestsDb.getRequests()
        : await editRequestsDb.getRequestsByUser(me.id);
      set({ editRequests: all });
    } catch {
      // Ошибка чтения заявок не должна ломать приложение
    }
  },

  updateEditRequest: async (id, patch) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) {
      return { ok: false, error: 'Обрабатывать заявки может только администрация' };
    }
    const request = get().editRequests.find((r) => r.id === id);
    if (!request) return { ok: false, error: 'Заявка не найдена' };

    const now = new Date().toISOString();
    const closing = patch.status === 'approved' || patch.status === 'rejected';
    const updated: EditRequest = {
      ...request,
      ...patch,
      adminChanges: patch.adminChanges?.trim() || undefined,
      adminComment: patch.adminComment?.trim() || undefined,
      updatedAt: now,
      processedAt: closing ? now : request.processedAt,
      processedBy: closing ? (me.fullName || me.login) : request.processedBy,
    };
    if (closing && patch.status) updated.status = patch.status;

    try {
      await editRequestsDb.saveRequest(updated);
    } catch {
      return { ok: false, error: 'Не удалось сохранить заявку' };
    }
    set((state) => ({ editRequests: state.editRequests.map((r) => (r.id === updated.id ? updated : r)) }));

    // Автору заявки уходит уведомление о результате.
    if (closing) {
      const n: AppNotification = {
        id: notificationId(),
        kind: 'edit-request-processed',
        createdAt: now,
        requestId: updated.id,
        requestNumber: updated.number,
        actorId: updated.userId,
        actorName: updated.userFullName,
        audience: 'user',
        recipientId: updated.userId,
        acknowledgedById: me.id,
        acknowledgedByName: me.fullName || me.login,
        acknowledgedAt: now,
      };
      try {
        await notificationsDb.saveNotification(n);
      } catch {
        // Заявка уже обработана — потеря уведомления не критична
      }
      set((state) => ({ notifications: [n, ...state.notifications] }));
    }
    return { ok: true };
  },

  deleteEditRequest: async (id) => {
    const me = get().currentUser;
    const request = get().editRequests.find((r) => r.id === id);
    if (!request) return { ok: false, error: 'Заявка не найдена' };
    // Удалить заявку может её автор (пока её не обработали) или администрация (любую).
    const isOwner = me?.id === request.userId;
    const isAdmin = me && canAdminister(me);
    if (!isOwner && !isAdmin) {
      return { ok: false, error: 'Удалить заявку может только её автор' };
    }
    if (isOwner && !isAdmin && request.status !== 'pending') {
      return { ok: false, error: 'Обработанную заявку удалить нельзя' };
    }
    try {
      await editRequestsDb.deleteRequest(id);
    } catch {
      return { ok: false, error: 'Не удалось удалить заявку' };
    }
    // Уведомления администрации о несуществующей заявке больше не нужны.
    const staleIds = get()
      .notifications.filter((n) => n.requestId === id && n.kind === 'edit-request-created')
      .map((n) => n.id);
    if (staleIds.length) {
      void notificationsDb.deleteNotifications(staleIds).catch(() => undefined);
      set((state) => ({ notifications: state.notifications.filter((n) => !staleIds.includes(n.id)) }));
    }
    set((state) => ({ editRequests: state.editRequests.filter((r) => r.id !== id) }));
    return { ok: true };
  },

  createEditRequest: async (payload) => {
    const me = get().currentUser;
    if (!me) return { ok: false, error: 'Необходимо войти в систему' };

    const now = new Date().toISOString();
    let request: EditRequest;
    try {
      const number = await editRequestsDb.generateRequestNumber();
      request = {
        ...payload,
        id: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        number,
        userId: me.id,
        userFullName: me.fullName || me.login,
        userPosition: me.position || '',
        status: 'pending',
        createdAt: now,
      };
      await editRequestsDb.saveRequest(request);
    } catch {
      return { ok: false, error: 'Не удалось сохранить заявку' };
    }
    set((state) => ({ editRequests: [request, ...state.editRequests] }));

    // Администрация получает уведомление о новой заявке.
    const n: AppNotification = {
      id: notificationId(),
      kind: 'edit-request-created',
      createdAt: now,
      requestId: request.id,
      requestNumber: request.number,
      actorId: me.id,
      actorName: request.userFullName,
      audience: 'admins',
    };
    try {
      await notificationsDb.saveNotification(n);
    } catch {
      // Заявка сохранена — потеря уведомления не критична
    }
    set((state) => ({ notifications: [n, ...state.notifications] }));
    return { ok: true, number: request.number };
  },

  loadTasks: async () => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) {
      set({ tasks: [] });
      return;
    }
    try {
      const tasks = await tasksDb.getTasks();
      set({ tasks });
    } catch {
      set({ tasks: [] });
    }
  },

  addTask: async (payload) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) return { ok: false, error: 'Необходимо войти в систему' };

    const now = new Date().toISOString();
    const task: Task = {
      ...payload,
      id: tasksDb.generateTaskId(),
      status: 'open',
      createdBy: me.id,
      createdByName: me.fullName || me.login,
      createdAt: now,
    };
    try {
      await tasksDb.saveTask(task);
    } catch {
      return { ok: false, error: 'Не удалось сохранить задачу' };
    }
    set((state) => ({ tasks: [task, ...state.tasks] }));
    return { ok: true };
  },

  updateTask: async (id, patch) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) return { ok: false, error: 'Необходимо войти в систему' };

    const existing = get().tasks.find((t) => t.id === id);
    if (!existing) return { ok: false, error: 'Задача не найдена' };

    const updated: Task = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    try {
      await tasksDb.saveTask(updated);
    } catch {
      return { ok: false, error: 'Не удалось обновить задачу' };
    }
    set((state) => ({ tasks: state.tasks.map((t) => (t.id === id ? updated : t)) }));
    return { ok: true };
  },

  deleteTask: async (id) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) return { ok: false, error: 'Необходимо войти в систему' };

    try {
      await tasksDb.deleteTask(id);
    } catch {
      return { ok: false, error: 'Не удалось удалить задачу' };
    }
    set((state) => ({ tasks: state.tasks.filter((t) => t.id !== id) }));
    return { ok: true };
  },

  completeTask: async (id) => {
    const me = get().currentUser;
    if (!me || !canAdminister(me)) return { ok: false, error: 'Необходимо войти в систему' };

    const existing = get().tasks.find((t) => t.id === id);
    if (!existing) return { ok: false, error: 'Задача не найдена' };

    const now = new Date().toISOString();
    const updated: Task = {
      ...existing,
      status: 'done',
      completedBy: me.id,
      completedByName: me.fullName || me.login,
      completedAt: now,
      updatedAt: now,
    };
    try {
      await tasksDb.saveTask(updated);
    } catch {
      return { ok: false, error: 'Не удалось отметить задачу выполненной' };
    }
    set((state) => ({ tasks: state.tasks.map((t) => (t.id === id ? updated : t)) }));
    return { ok: true };
  },

  loadAll: async () => {
    // Категории — до остального: категория оборудования берётся из модели
    await CategoryDb.ensureDefaults(DEFAULT_CATEGORIES);
    await CategoryDb.ensureMany(MODEL_TYPE_CATEGORIES);
    const allCategories = await CategoryDb.getAll();
    set({ categories: [...allCategories].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)) });

    const [models, printers, operations, consumables, consumableTypes, departmentsRaw] = await Promise.all([
      PrinterModelDb.getAll(),
      PrinterDb.getAll(),
      OperationDb.getAll(),
      ConsumableDb.getAll(),
      ConsumableTypeDb.ensureDefaults(DEFAULT_CONSUMABLE_TYPES),
      DepartmentDb.getAll(),
    ]);

    // Дубликаты отделов (могли появиться при импорте) убираем на отображении,
    // ничего не перезаписывая в хранилище.
    const uniqueDepartments = new Map<string, Department>();
    for (const d of departmentsRaw) {
      const key = d.name.trim().toLowerCase();
      if (key && !uniqueDepartments.has(key)) uniqueDepartments.set(key, d);
    }
    const departments = [...uniqueDepartments.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));

    set({
      models,
      printers,
      operations,
      consumables,
      consumableTypes,
      departments,
    });

    // Справочник ответственных: записи справочника + ФИО из техники и операций.
    // Строим заново из хранилища, чтобы после очистки данных из UDB старые
    // ответственные не оставались в памяти.
    const byName = new Map<string, ResponsiblePerson>();
    const add = (fullName: string, role: ResponsibleRole) => {
      const name = (fullName || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (byName.has(key)) return;
      byName.set(key, {
        id: 'name:' + key, fullName: name, position: '', role,
        notes: '', createdAt: '', updatedAt: '',
      });
    };
    const known = await ResponsibleDb.getAll();
    for (const r of known) byName.set(r.fullName.trim().toLowerCase(), r);
    for (const p of printers) add(p.responsiblePerson ?? '', 'keeper');
    for (const op of operations) add(op.performedBy ?? '', 'staff');
    set({
      responsibles: [...byName.values()].sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru')),
    });

    // Учётные записи и восстановление сессии
    await get().initAuth();

    // Помещения и брони расписания (локальная база, без авторизации)
    await get().loadSchedule();

    // Заявки в поддержку: администрации — все, пользователю — только свои
    await get().loadEditRequests();

    // Задачи (заметки администратора)
    await get().loadTasks();
  },

  initAuth: async () => {
    if (authInitPromise) return authInitPromise;
    authInitPromise = (async () => {
      let users = await UserDb.getAll();

      // Пустая база — создаём создателя. Логин и пароль задаются в .env
      // (VITE_CREATOR_LOGIN / VITE_CREATOR_PASSWORD); если они не заданы,
      // создатель автоматически не создаётся — см. README.
      if (users.length === 0 && HAS_CREATOR_CREDENTIALS) {
        const salt = generateSalt();
        const passwordHash = await hashPassword(DEFAULT_ADMIN_PASSWORD, salt);
        const ts = new Date().toISOString();
        // Первый администратор — создатель: полные права, включая управление
        // другими администраторами. Обычных администраторов выдаёт он же.
        await UserDb.create({
          login: DEFAULT_ADMIN_LOGIN,
          passwordHash,
          passwordSalt: salt,
          email: '',
          fullName: 'Создатель',
          position: 'Создатель системы',
          departmentName: '',
          role: 'developer',
          status: 'approved',
          createdAt: ts,
          updatedAt: ts,
          approvedAt: ts,
          approvedBy: 'Система',
        });
        users = await UserDb.getAll();
      }

      // Апгрейд: первая учётная запись (admin) — создатель. Раньше она
      // создавалась с ролью «администратор», права у неё те же, что и у создателя.
      const legacyAdmin = DEFAULT_ADMIN_LOGIN
        ? users.find(
            (u) => normalizeName(u.login) === normalizeName(DEFAULT_ADMIN_LOGIN) && u.role === 'admin'
          )
        : undefined;
      if (legacyAdmin) {
        await UserDb.update(legacyAdmin.id, { role: 'developer' });
        users = await UserDb.getAll();
      }

      // Создатель может быть только один: если в базе несколько, роль остаётся
      // у учётной записи admin (или самой ранней), остальные становятся администраторами.
      const developers = users.filter((u) => u.role === 'developer');
      if (developers.length > 1) {
        const keep =
          (DEFAULT_ADMIN_LOGIN
            ? developers.find((u) => normalizeName(u.login) === normalizeName(DEFAULT_ADMIN_LOGIN))
            : undefined) ??
          [...developers].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))[0];
        for (const d of developers) {
          if (d.id !== keep.id) {
            await UserDb.update(d.id, { role: 'admin' });
          }
        }
        users = await UserDb.getAll();
      }

      const sessionId = localStorage.getItem(AUTH_SESSION_KEY);
      const currentUser = sessionId
        ? users.find((u) => u.id === sessionId && u.status === 'approved') ?? null
        : null;
      if (sessionId && !currentUser) localStorage.removeItem(AUTH_SESSION_KEY);

      set({ users: sortUsers(users), currentUser, authReady: true });
    })();
    try {
      await authInitPromise;
    } finally {
      authInitPromise = null;
    }
  },

  loadUsers: async () => {
    const users = await UserDb.getAll();
    set({ users: sortUsers(users) });
  },

  login: async (loginOrEmail, password) => {
    const key = normalizeName(loginOrEmail);
    if (!key || !password) return { ok: false, error: 'Введите логин и пароль' };

    const users = await UserDb.getAll();
    const user = users.find(
      (u) => normalizeName(u.login) === key || (u.email && normalizeName(u.email) === key)
    );
    if (!user) return { ok: false, error: 'Неверный логин или пароль' };

    const ok = await verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!ok) return { ok: false, error: 'Неверный логин или пароль' };

    if (user.status === 'pending') {
      return { ok: false, error: 'Заявка на регистрацию ещё не подтверждена администратором' };
    }
    if (user.status === 'blocked') {
      return { ok: false, error: 'Доступ заблокирован администратором' };
    }

    localStorage.setItem(AUTH_SESSION_KEY, user.id);
    set({ currentUser: user, users: sortUsers(users) });
    // Уведомления и брони зависят от учётной записи — перечитываем базу.
    await get().loadSchedule();
    // Заявки: пользователю видны только его, администрации — все.
    await get().loadEditRequests();
    // Задачи (заметки администратора)
    await get().loadTasks();
    return { ok: true };
  },

  register: async (payload) => {
    const login = payload.login.trim();
    const email = payload.email.trim();
    const fullName = payload.fullName.trim();
    const position = payload.position.trim();

    if (!isValidLogin(login)) {
      return {
        ok: false,
        error: 'Логин: не короче 5 символов, латиница, цифры, точка, дефис или подчёркивание, ' +
               'начинается с буквы и не состоит из одних цифр',
      };
    }
    if (payload.password.length < 6) return { ok: false, error: 'Пароль должен быть не короче 6 символов' };
    if (!isValidEmail(email)) return { ok: false, error: 'Укажите корректный адрес почты вида name@domain.ru' };
    if (!fullName) return { ok: false, error: 'Укажите ФИО' };
    if (!position) return { ok: false, error: 'Укажите должность' };
    if (!payload.departmentId) return { ok: false, error: 'Выберите отдел' };

    const users = await UserDb.getAll();
    if (users.some((u) => normalizeName(u.login) === normalizeName(login))) {
      return { ok: false, error: 'Пользователь с таким логином уже существует' };
    }
    if (users.some((u) => normalizeName(u.email) === normalizeName(email))) {
      return { ok: false, error: 'Пользователь с такой почтой уже существует' };
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(payload.password, salt);
    await UserDb.create({
      login,
      passwordHash,
      passwordSalt: salt,
      email,
      fullName,
      position,
      departmentId: payload.departmentId,
      departmentName: payload.departmentName,
      departmentIds: [payload.departmentId],
      departmentNames: [payload.departmentName],
      role: 'user',
      status: 'pending',
    });

    await get().loadUsers();
    return { ok: true };
  },

  logout: () => {
    localStorage.removeItem(AUTH_SESSION_KEY);
    // Заявки, задачи и уведомления зависят от учётной записи — прячем их при выходе.
    set({ currentUser: null, page: 'equipment', editRequests: [], tasks: [], supportDraftPrinterId: null });
  },

  approveUser: async (id) => {
    await UserDb.update(id, {
      status: 'approved',
      approvedAt: new Date().toISOString(),
      approvedBy: get().currentUser?.fullName || 'Администратор',
    });
    await get().loadUsers();
  },

  setUserStatus: async (id, status) => {
    const me = get().currentUser;
    if (me?.id === id && status !== 'approved') {
      return { ok: false, error: 'Нельзя заблокировать собственную учётную запись' };
    }
    const target = get().users.find((u) => u.id === id);
    if (!target) return { ok: false, error: 'Пользователь не найден' };

    // Создателя не блокирует никто, кроме самого себя (и это тоже запрещено).
    if (target.role === 'developer' && status !== 'approved') {
      return { ok: false, error: 'Учётную запись создателя заблокировать нельзя' };
    }
    // Обычный администратор не управляет чужими администраторами:
    // это исключительная прерогатива создателя.
    if (!isDeveloper(me) && target.role === 'admin' && status !== 'approved') {
      return { ok: false, error: 'Администратор не может блокировать другого администратора' };
    }
    if (target.role === 'admin' && status !== 'approved') {
      const admins = get().users.filter((u) => u.role === 'admin' && u.status === 'approved');
      if (admins.length <= 1) return { ok: false, error: 'Нельзя заблокировать единственного администратора' };
    }
    await UserDb.update(id, { status });
    await get().loadUsers();
    return { ok: true };
  },

  updateUser: async (id, patch) => {
    const me = get().currentUser;
    const target = get().users.find((u) => u.id === id);
    if (!target) return { ok: false, error: 'Пользователь не найден' };

    if (me?.id === id) {
      if (patch.role && patch.role !== me.role) {
        return { ok: false, error: 'Нельзя изменить собственную роль' };
      }
      if (patch.status && patch.status !== 'approved') {
        return { ok: false, error: 'Нельзя заблокировать собственную учётную запись' };
      }
    }

    // Обычный администратор не управляет учётками с правами выше своих.
    if (!isDeveloper(me) && (target.role === 'developer' || target.role === 'admin')) {
      return { ok: false, error: 'Только создатель может редактировать администраторов' };
    }

    const data: Partial<AppUser> = {};

    if (patch.login !== undefined) {
      const login = patch.login.trim();
      if (login.length < 3) return { ok: false, error: 'Логин должен быть не короче 3 символов' };
      if (/\s/.test(login)) return { ok: false, error: 'Логин не должен содержать пробелы' };
      if (get().users.some((u) => u.id !== id && normalizeName(u.login) === normalizeName(login))) {
        return { ok: false, error: 'Пользователь с таким логином уже существует' };
      }
      data.login = login;
    }

    if (patch.email !== undefined) {
      const email = patch.email.trim();
      if (email && !isValidEmail(email)) return { ok: false, error: 'Укажите корректный адрес почты' };
      if (email && get().users.some((u) => u.id !== id && u.email && normalizeName(u.email) === normalizeName(email))) {
        return { ok: false, error: 'Пользователь с такой почтой уже существует' };
      }
      data.email = email;
    }

    if (patch.fullName !== undefined) {
      const fullName = patch.fullName.trim();
      if (!fullName) return { ok: false, error: 'Укажите ФИО' };
      data.fullName = fullName;
    }

    if (patch.position !== undefined) data.position = patch.position.trim();
    if (patch.departmentId !== undefined) data.departmentId = patch.departmentId || undefined;
    if (patch.departmentName !== undefined) data.departmentName = patch.departmentName || undefined;

    // Отделы: несколько либо ни одного. Пустой список = отделы отключены,
    // техника показывается только по ответственности пользователя.
    if (patch.departmentIds !== undefined) {
      const ids = (patch.departmentIds || []).filter(Boolean);
      const names = (patch.departmentNames || []).filter(Boolean);
      data.departmentIds = ids.length ? ids : undefined;
      data.departmentNames = ids.length ? names.slice(0, ids.length) : undefined;
      // departmentId/departmentName держим синхронными для старых записей и отображения
      data.departmentId = ids[0];
      data.departmentName = names[0];
    }

    if (patch.role !== undefined) {
      if (target.role === 'developer' && patch.role !== 'developer') {
        return { ok: false, error: 'Нельзя снять права создателя' };
      }
      // Создатель может быть только один: выдавать эту роль другим нельзя.
      if (patch.role === 'developer' && target.role !== 'developer') {
        return { ok: false, error: 'Создатель может быть только один — роль закреплена за учётной записью создателя' };
      }
      if (target.role === 'admin' && patch.role !== 'admin') {
        const admins = get().users.filter((u) => u.role === 'admin' && u.status === 'approved');
        if (admins.length <= 1) return { ok: false, error: 'Нельзя снять права с единственного администратора' };
      }
      data.role = patch.role;
    }

    if (patch.status !== undefined) {
      if (target.role === 'developer' && patch.status !== 'approved') {
        return { ok: false, error: 'Учётную запись создателя заблокировать нельзя' };
      }
      if (!isDeveloper(me) && target.role === 'admin' && patch.status !== 'approved') {
        return { ok: false, error: 'Администратор не может блокировать другого администратора' };
      }
      if (target.role === 'admin' && patch.status !== 'approved') {
        const admins = get().users.filter((u) => u.role === 'admin' && u.status === 'approved');
        if (admins.length <= 1) return { ok: false, error: 'Нельзя заблокировать единственного администратора' };
      }
      data.status = patch.status;
      if (patch.status === 'approved') {
        data.approvedAt = target.approvedAt || new Date().toISOString();
        data.approvedBy = target.approvedBy || me?.fullName || 'Администратор';
      }
    }

    if (patch.password) {
      if (patch.password.length < 6) return { ok: false, error: 'Пароль должен быть не короче 6 символов' };

      // Текущий пароль не требуется: администратор не знает текущий пароль
      // пользователей (в том числе создателя и других администраторов).
      // Если oldPassword передан — проверяем его (обратная совместимость).
      if (patch.oldPassword) {
        const ok = await verifyPassword(patch.oldPassword, target.passwordSalt, target.passwordHash);
        if (!ok) return { ok: false, error: 'Текущий пароль указан неверно' };
      }

      const salt = generateSalt();
      data.passwordSalt = salt;
      data.passwordHash = await hashPassword(patch.password, salt);
      // Пароль задан вручную — временный больше не нужен
      data.mustChangePassword = false;
      data.tempPasswordPlain = undefined;
      data.tempPasswordIssuedAt = undefined;
      data.resetStatus = undefined;
      data.resetRequestedAt = undefined;
    }

    await UserDb.update(id, data);
    const users = await UserDb.getAll();
    set({ users: sortUsers(users) });
    if (me?.id === id) {
      set({ currentUser: users.find((u) => u.id === id) ?? null });
    }
    return { ok: true };
  },

  deleteUser: async (id) => {
    const me = get().currentUser;
    if (me?.id === id) return { ok: false, error: 'Нельзя удалить собственную учётную запись' };
    const target = get().users.find((u) => u.id === id);
    if (!target) return { ok: false, error: 'Пользователь не найден' };
    if (target.role === 'developer') return { ok: false, error: 'Учётную запись создателя удалить нельзя' };
    if (!isDeveloper(me) && target.role === 'admin') {
      return { ok: false, error: 'Только создатель может удалять администраторов' };
    }
    if (target.role === 'admin') {
      const admins = get().users.filter((u) => u.role === 'admin');
      if (admins.length <= 1) return { ok: false, error: 'Нельзя удалить единственного администратора' };
    }
    await UserDb.delete(id);
    await get().loadUsers();
    return { ok: true };
  },

  requestPasswordReset: async (loginOrEmail) => {
    const key = normalizeName(loginOrEmail);
    if (!key) return { ok: false, error: 'Введите логин или почту' };

    const users = await UserDb.getAll();
    const user = users.find(
      (u) => normalizeName(u.login) === key || (u.email && normalizeName(u.email) === key)
    );
    if (!user) return { ok: false, error: 'Пользователь с таким логином или почтой не найден' };
    if (user.status === 'pending') {
      return { ok: false, error: 'Учётная запись ещё не подтверждена администратором' };
    }
    if (user.status === 'blocked') {
      return { ok: false, error: 'Доступ к учётной записи заблокирован администратором' };
    }
    if (!user.email) {
      return { ok: false, error: 'У учётной записи не указана почта — обратитесь к администратору лично' };
    }

    // Повторный запрос не дублируем, но сообщаем, что он уже принят
    if (user.resetStatus !== 'pending') {
      await UserDb.update(user.id, {
        resetRequestedAt: new Date().toISOString(),
        resetStatus: 'pending',
      });
      await get().loadUsers();
    }
    return { ok: true };
  },

  issueTempPassword: async (id) => {
    const actor = get().currentUser;
    const target = get().users.find((u) => u.id === id);
    if (!target) return { ok: false, error: 'Пользователь не найден' };
    // Сброс пароля администратора — тоже управление учётной записью.
    if (!isDeveloper(actor) && target.role !== 'user') {
      return { ok: false, error: 'Только создатель может сбрасывать пароли администраторам' };
    }

    const tempPassword = generateTempPassword(10);
    const salt = generateSalt();
    const passwordHash = await hashPassword(tempPassword, salt);
    const ts = new Date().toISOString();

    await UserDb.update(id, {
      passwordSalt: salt,
      passwordHash,
      mustChangePassword: true,
      tempPasswordPlain: tempPassword,
      tempPasswordIssuedAt: ts,
      resetStatus: 'sent',
      resetRequestedAt: target.resetRequestedAt || ts,
    });

    const users = await UserDb.getAll();
    set({ users: sortUsers(users) });
    const me = get().currentUser;
    if (me?.id === id) {
      set({ currentUser: users.find((u) => u.id === id) ?? null });
    }
    return { ok: true, tempPassword, user: users.find((u) => u.id === id) };
  },

  cancelPasswordReset: async (id) => {
    const me = get().currentUser;
    const target = get().users.find((u) => u.id === id);
    if (!target) return { ok: false, error: 'Пользователь не найден' };
    if (!isDeveloper(me) && target.role !== 'user') {
      return { ok: false, error: 'Только создатель может отменять запросы администраторам' };
    }
    if (target.mustChangePassword) {
      return { ok: false, error: 'Временный пароль уже выдан — запрос нельзя отменить' };
    }
    await UserDb.update(id, {
      resetRequestedAt: undefined,
      resetStatus: undefined,
    });
    await get().loadUsers();
    return { ok: true };
  },

  changePasswordAfterReset: async (oldPassword, newPassword) => {
    const me = get().currentUser;
    if (!me) return { ok: false, error: 'Требуется вход в систему' };
    if (!oldPassword) return { ok: false, error: 'Введите текущий (временный) пароль' };
    if (newPassword.length < 6) return { ok: false, error: 'Новый пароль должен быть не короче 6 символов' };

    const target = get().users.find((u) => u.id === me.id) ?? me;
    const ok = await verifyPassword(oldPassword, target.passwordSalt, target.passwordHash);
    if (!ok) return { ok: false, error: 'Текущий пароль указан неверно' };
    if (newPassword === oldPassword) {
      return { ok: false, error: 'Новый пароль должен отличаться от временного' };
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    await UserDb.update(me.id, {
      passwordSalt: salt,
      passwordHash,
      mustChangePassword: false,
      tempPasswordPlain: undefined,
      tempPasswordIssuedAt: undefined,
      resetStatus: undefined,
      resetRequestedAt: undefined,
    });

    const users = await UserDb.getAll();
    set({
      users: sortUsers(users),
      currentUser: users.find((u) => u.id === me.id) ?? null,
    });
    return { ok: true };
  },

  getModelName: (modelId: string) => {
    const model = get().models.find((m) => m.id === modelId);
    return model ? `${model.brand} ${model.name}`.trim() : 'Неизвестно';
  },

  getCategoryName: (id?: string) => {
    if (!id) return 'Без категории';
    return get().categories.find((c) => c.id === id)?.name ?? 'Без категории';
  },

  getDepartmentName: (id?: string) => {
    if (!id) return '';
    return get().departments.find((d) => d.id === id)?.name ?? '';
  },

  getUserDepartments: (user) => {
    if (!user) return [];
    const ids =
      user.departmentIds && user.departmentIds.length
        ? user.departmentIds
        : user.departmentId
          ? [user.departmentId]
          : [];
    const names = user.departmentNames ?? [];
    return ids
      .map((id, i) => ({ id, name: names[i] || get().getDepartmentName(id) }))
      .filter((d) => d.name);
  },

  printerCategoryId: (p: Printer) => {
    if (p.categoryId) return p.categoryId;
    return get().models.find((m) => m.id === p.modelId)?.categoryId;
  },

  printerDepartmentLabel: (p: Printer) =>
    get().getDepartmentName(p.departmentId) || departmentFromLocation(p.location),
}));
