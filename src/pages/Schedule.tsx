import { useMemo, useState, useCallback } from 'react';
import {
  ChevronLeft, ChevronRight, Plus, X, Calendar as CalendarIcon,
  User, Clock, MapPin, Users, FileText, Trash2, Edit2, CalendarDays, CheckCheck,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import type { Booking, Room, BookingType, BookingStatus, CalendarView } from '@/types';
import {
  WEEKDAY_NAMES, MONTH_NAMES, CALENDAR_VIEW_LABELS,
  getWeekDates, getMonthGrid, formatDate, formatLongDate, toDateKey,
  startOfDay, weekdayIndex, roomColor, ROOM_COLORS,
  WORK_HOURS, timeToMinutes, timesOverlap, canAdminister,
} from '@/types';

/* ==================== Утилиты ==================== */

/**
 * Шесть оттенков плашек (переменные в global.css).
 * Цвет плашки задаёт помещение — так залы различаются во всех видах.
 */
const EVT_CLASSES = ['evt-0', 'evt-1', 'evt-2', 'evt-3', 'evt-4', 'evt-5'];

/** Класс оттенка по помещению брони. */
function evtClassForRoom(room?: Room | null): string {
  const idx = ((room?.color ?? 0) % EVT_CLASSES.length + EVT_CLASSES.length) % EVT_CLASSES.length;
  return EVT_CLASSES[idx];
}

/** Высота одного часа в сетке дня/недели, px. */
const HOUR_HEIGHT = 64;

/** Начало и конец видимой сетки: WORK_HOURS — с 08:00 до 20:00. */
const DAY_START_MIN = 8 * 60;
const DAY_END_MIN = 20 * 60;

/** Длительность брони человекочитаемо: «1 ч 30 мин». */
function durationLabel(startTime: string, endTime: string): string {
  const mins = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (mins <= 0) return 'время указано неверно';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h} ч ${m} мин`;
  if (h) return `${h} ч`;
  return `${m} мин`;
}

/** Время через час после указанного: «09:00» → «10:00» (не позже 23:59). */
function addOneHour(time: string): string {
  const mins = timeToMinutes(time);
  if (!time || !Number.isFinite(mins)) return time;
  const total = Math.min(mins + 60, 23 * 60 + 59);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Момент времени в виде «14.12.2026, 09:12». */
function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatDate(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Бронь с рассчитанной геометрией в сетке. */
interface LaidOutBooking {
  booking: Booking;
  /** Номер колонки внутри группы пересечений. */
  col: number;
  /** Сколько колонок занимает плашка. */
  span: number;
  /** Всего колонок в группе. */
  cols: number;
  /** Смещение сверху, px. */
  top: number;
  /** Высота, px — не больше, чем позволяет следующая бронь той же колонки. */
  height: number;
}

/**
 * Раскладка броней одного дня.
 *
 * Колонки считаются общие для всего дня: одна колонка — одна вертикальная
 * линия, и внутри неё брони не пересекаются. Плашка растягивается на все
 * свободные справа колонки, а высота ограничивается следующей бронью той же
 * колонки.
 *
 * Раньше колонки считались отдельно внутри каждой группы пересечений:
 * группы рисовались в одних и тех же координатах, и короткие брони одной
 * группы наезжали на брони другой — отсюда «кривая» раскладка.
 */
function layoutDay(list: Booking[]): LaidOutBooking[] {
  const sorted = [...list].sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    return diff !== 0 ? diff : timeToMinutes(b.endTime) - timeToMinutes(a.endTime);
  });

  // Во сколько минут заканчивается занятая колонка
  const columns: number[] = [];
  const placed: Array<{ booking: Booking; col: number }> = [];

  for (const booking of sorted) {
    const start = timeToMinutes(booking.startTime);
    const end = timeToMinutes(booking.endTime);
    let col = columns.findIndex((endMin) => endMin <= start);
    if (col === -1) {
      col = columns.length;
      columns.push(end);
    } else {
      columns[col] = end;
    }
    placed.push({ booking, col });
  }

  const cols = Math.max(columns.length, 1);
  const result: LaidOutBooking[] = [];

  for (const item of placed) {
    const start = timeToMinutes(item.booking.startTime);
    const end = timeToMinutes(item.booking.endTime);

    // Шире — на все колонки справа, свободные на время этой брони.
    let span = 1;
    while (item.col + span < cols) {
      const next = item.col + span;
      const busy = placed.some(
        (other) =>
          other.col === next &&
          timeToMinutes(other.booking.startTime) < end &&
          start < timeToMinutes(other.booking.endTime)
      );
      if (busy) break;
      span += 1;
    }

    // Высота не доходит до следующей брони той же колонки: иначе короткая
    // бронь наезжала на соседнюю. Минимум 12px — только когда места хватает.
    const nextStart = placed
      .filter((other) => other.col === item.col && other !== item)
      .map((other) => timeToMinutes(other.booking.startTime))
      .filter((min) => min >= start)
      .reduce((min, next) => Math.min(min, next), Number.POSITIVE_INFINITY);
    const realHeight = ((end - start) / 60) * HOUR_HEIGHT;
    const roomLeft = ((nextStart - start) / 60) * HOUR_HEIGHT;
    const height = Number.isFinite(roomLeft)
      ? Math.max(Math.min(realHeight, roomLeft), Math.min(12, roomLeft))
      : Math.max(realHeight, 12);

    result.push({
      booking: item.booking,
      col: item.col,
      span,
      cols,
      top: ((start - DAY_START_MIN) / 60) * HOUR_HEIGHT,
      height,
    });
  }

  return result;
}

const STATUS_LABELS: Record<BookingStatus, string> = {
  confirmed: 'Подтверждено',
  cancelled: 'Отменено',
  pending: 'Ожидание',
};

const STATUS_BADGE: Record<BookingStatus, string> = {
  confirmed: 'badge-active',
  cancelled: 'badge-written-off',
  pending: 'badge-repair',
};

const TYPE_LABELS: Record<BookingType, string> = {
  meeting: 'Собрание',
  event: 'Мероприятие',
  personal: 'Личное',
};

/** Сдвиг даты на один шаг выбранного вида. */
function shiftDate(date: Date, view: CalendarView, dir: number): Date {
  const d = new Date(date);
  if (view === 'day') d.setDate(d.getDate() + dir);
  else if (view === 'week') d.setDate(d.getDate() + 7 * dir);
  else if (view === 'month') d.setMonth(d.getMonth() + dir);
  else if (view === 'year') d.setFullYear(d.getFullYear() + dir);
  else d.setDate(d.getDate() + 30 * dir);
  return d;
}

/* ==================== Модалка бронирования ==================== */

interface BookingFormData {
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  organizer: string;
  purpose: string;
  participants: number;
  type: BookingType;
  notes: string;
}

function BookingModal({
  rooms,
  existingBookings,
  onClose,
  onSave,
  editingBooking,
  initialDate,
  defaultOrganizer,
  organizerHint,
  canCreateRoom = false,
}: {
  rooms: Room[];
  existingBookings: Booking[];
  onClose: () => void;
  onSave: (data: BookingFormData) => void;
  editingBooking?: Booking | null;
  /** Дата, выбранная в календаре (YYYY-MM-DD). */
  initialDate?: string;
  /** ФИО вошедшего пользователя — подставляется в поле «Организатор». */
  defaultOrganizer?: string;
  /** Подсказка под полем «Организатор». */
  organizerHint?: string;
  /** Создание нового помещения доступно только администрации. */
  canCreateRoom?: boolean;
}) {
  const today = new Date();
  const dateStr = toDateKey(today);

  const [form, setForm] = useState<BookingFormData>({
    roomId: rooms[0]?.id ?? '',
    date: editingBooking?.date ?? initialDate ?? dateStr,
    startTime: editingBooking?.startTime ?? '09:00',
    endTime: editingBooking?.endTime ?? '10:00',
    // Новая бронь: организатор — вошедший пользователь. Правка: как было сохранено.
    organizer: editingBooking?.organizer ?? defaultOrganizer ?? '',
    purpose: editingBooking?.purpose ?? '',
    participants: editingBooking?.participants ?? 1,
    type: editingBooking?.type ?? 'meeting',
    notes: editingBooking?.notes ?? '',
  });

  const [error, setError] = useState('');
  // Участники — строкой, чтобы поле можно было очистить и ввести своё число
  const [participantsText, setParticipantsText] = useState(String(editingBooking?.participants ?? 1));

  // Быстрое создание помещения прямо из формы брони (если нужного нет в списке)
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomCapacity, setNewRoomCapacity] = useState('10');
  const [roomError, setRoomError] = useState('');

  const openNewRoom = () => {
    setCreatingRoom(true);
    setNewRoomName('');
    setNewRoomCapacity('10');
    setRoomError('');
    setError('');
  };

  const cancelNewRoom = () => {
    setCreatingRoom(false);
    setRoomError('');
    // Возвращаем выбор, если до этого помещение не было выбрано
    if (!form.roomId && rooms[0]?.id) patch({ roomId: rooms[0].id });
  };

  const createRoom = () => {
    const name = newRoomName.trim();
    if (!name) { setRoomError('Укажите название помещения'); return; }
    const cap = Math.floor(Number(newRoomCapacity.trim().replace(',', '.')));
    if (!Number.isFinite(cap) || cap < 1) { setRoomError('Вместимость должна быть ≥ 1'); return; }
    const now = new Date().toISOString();
    const room: Room = {
      id: `room-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      name,
      capacity: cap,
      color: rooms.length % ROOM_COLORS.length,
      createdAt: now,
      updatedAt: now,
    };
    useStore.getState().addRoom(room);
    patch({ roomId: room.id });
    setCreatingRoom(false);
    setRoomError('');
  };

  /** Любое изменение формы снимает прежнее сообщение об ошибке. */
  const patch = (p: Partial<BookingFormData>) => {
    setForm((prev) => ({ ...prev, ...p }));
    setError('');
  };

  const handleSubmit = () => {
    if (!form.roomId) { setError('Выберите помещение'); return; }
    if (!form.organizer.trim()) { setError('Укажите организатора'); return; }
    const participants = Math.floor(Number(participantsText.trim().replace(',', '.')));
    if (!Number.isFinite(participants) || participants < 1) {
      setError('Участников должно быть ≥ 1'); return;
    }
    if (timeToMinutes(form.endTime) <= timeToMinutes(form.startTime)) {
      setError('Время окончания должно быть позже начала'); return;
    }

    // Проверка пересечений
    const conflicts = existingBookings.filter((b) => {
      if (b.roomId !== form.roomId) return false;
      if (b.date !== form.date) return false;
      if (editingBooking && b.id === editingBooking.id) return false;
      if (b.status === 'cancelled') return false;
      return timesOverlap(form.startTime, form.endTime, b.startTime, b.endTime);
    });
    if (conflicts.length > 0) {
      // Говорим по-человечески: зал занят в это время, а не «пересечение с ...»
      const roomName = rooms.find((r) => r.id === form.roomId)?.name ?? 'Помещение';
      const first = conflicts[0];
      const busy = `${first.startTime}–${first.endTime}`;
      const who = first.organizer?.trim();
      setError(
        conflicts.length === 1
          ? `Помещение «${roomName}» уже забронировано на ${busy}${who ? ` (${who})` : ''}. Выберите другое время или помещение.`
          : `Помещение «${roomName}» уже забронировано на это время (${conflicts.length} брони, ближайшая ${busy}${who ? `, ${who}` : ''}). Выберите другое время или помещение.`
      );
      return;
    }

    onSave({ ...form, participants });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      // Закрываем только по нажатию на сам фон, а не по «хвосту» выделения
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-lg rounded-xl p-6 shadow-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">
            {editingBooking ? 'Редактировать бронь' : 'Новое бронирование'}
          </h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          {/* Помещение */}
          <div className="block">
            <span className="mb-1 block text-xs opacity-60">Помещение</span>
            {canCreateRoom ? (
              <>
                <div className="flex gap-2">
                  <select
                    className="input flex-1"
                    value={form.roomId}
                    onChange={(e) => {
                      if (e.target.value === '__new__') { openNewRoom(); return; }
                      patch({ roomId: e.target.value });
                    }}
                  >
                    <option value="">— Выберите —</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>{r.name} (до {r.capacity} чел.)</option>
                    ))}
                    <option value="__new__">+ Создать помещение…</option>
                  </select>
                  <button
                    type="button"
                    className="btn-secondary shrink-0"
                    onClick={() => (creatingRoom ? cancelNewRoom() : openNewRoom())}
                    title="Создать помещение, если его нет в списке"
                  >
                    <Plus size={15} />
                    Новое
                  </button>
                </div>

                {creatingRoom && (
                  <div
                    className="mt-2 space-y-2 rounded-lg p-3"
                    style={{ background: 'var(--bg-secondary, rgba(255,255,255,0.04))', border: '1px solid var(--border)' }}
                  >
                    <p className="text-xs opacity-70">Новое помещение</p>
                    <input
                      className="input"
                      value={newRoomName}
                      onChange={(e) => { setNewRoomName(e.target.value); setRoomError(''); }}
                      placeholder="Название, например: Переговорная 1"
                      autoFocus
                    />
                    <div className="flex items-end gap-2">
                      <label className="block flex-1">
                        <span className="mb-1 block text-xs opacity-60">Вместимость (чел.)</span>
                        <input
                          className="input"
                          type="number"
                          min={1}
                          max={500}
                          value={newRoomCapacity}
                          onChange={(e) => { setNewRoomCapacity(e.target.value); setRoomError(''); }}
                        />
                      </label>
                      <button type="button" className="btn-primary" onClick={createRoom}>
                        Создать
                      </button>
                      <button type="button" className="btn-secondary" onClick={cancelNewRoom}>
                        Отмена
                      </button>
                    </div>
                    {roomError && (
                      <p className="text-xs" style={{ color: 'var(--danger)' }}>{roomError}</p>
                    )}
                  </div>
                )}
              </>
            ) : (
              // Обычный пользователь выбирает только из существующих помещений:
              // новые помещения создаёт администрация.
              <select
                className="input"
                value={form.roomId}
                onChange={(e) => patch({ roomId: e.target.value })}
              >
                <option value="">— Выберите —</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} (до {r.capacity} чел.)</option>
                ))}
              </select>
            )}
          </div>

          {/* Дата */}
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Дата</span>
            <input
              className="input"
              type="date"
              value={form.date}
              onChange={(e) => patch({ date: e.target.value })}
            />
          </label>

          {/* Время */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Начало</span>
              <input
                className="input"
                type="time"
                value={form.startTime}
                onChange={(e) => {
                  const startTime = e.target.value;
                  // Окончание автоматически = начало + 1 час
                  patch({ startTime, endTime: startTime ? addOneHour(startTime) : form.endTime });
                }}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs opacity-60">Окончание</span>
              <input
                className="input"
                type="time"
                value={form.endTime}
                onChange={(e) => patch({ endTime: e.target.value })}
              />
            </label>
          </div>

          {/* Организатор */}
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Организатор</span>
            <input
              className="input"
              value={form.organizer}
              onChange={(e) => patch({ organizer: e.target.value })}
              placeholder="ФИО"
            />
            {organizerHint && (
              <span className="mt-1 block text-[11px] opacity-60">{organizerHint}</span>
            )}
          </label>

          {/* Участники */}
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Участники</span>
            <input
              className="input"
              type="number"
              min={1}
              max={200}
              value={participantsText}
              onChange={(e) => { setParticipantsText(e.target.value); setError(''); }}
            />
          </label>

          {/* Тип */}
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Тип</span>
            <select
              className="input"
              value={form.type}
              onChange={(e) => patch({ type: e.target.value as BookingType })}
            >
              {Object.entries(TYPE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>

          {/* Примечания */}
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Примечания</span>
            <textarea
              className="input"
              rows={2}
              value={form.notes}
              onChange={(e) => patch({ notes: e.target.value })}
              placeholder="Необязательно"
            />
          </label>

          {error && (
            <div
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                borderColor: 'var(--danger)',
                background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
                color: 'var(--danger)',
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button className="btn-secondary" onClick={onClose}>Отмена</button>
          <button className="btn-primary" onClick={handleSubmit}>
            {editingBooking ? 'Сохранить' : 'Забронировать'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ==================== Модалка деталей бронирования ==================== */

function BookingDetailModal({
  booking,
  room,
  onClose,
  onEdit,
  onDelete,
  canManage,
}: {
  booking: Booking;
  room?: Room;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Есть ли права на эту бронь (своя или администратор). */
  canManage: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-lg rounded-xl p-6 shadow-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Детали бронирования</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2.5 text-sm">
          <div className="flex items-center gap-2">
            <MapPin size={14} className="opacity-60" />
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: roomColor(room).swatch }}
            />
            <span className="font-medium">{room?.name ?? '—'}</span>
            {room && (
              <span className="text-xs opacity-60">до {room.capacity} чел.</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <CalendarIcon size={14} className="opacity-60" />
            <span>{formatLongDate(new Date(`${booking.date}T00:00:00`))}</span>
            <span className="text-xs opacity-60">
              {WEEKDAY_NAMES[weekdayIndex(new Date(`${booking.date}T00:00:00`))]}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Clock size={14} className="opacity-60" />
            <span>{booking.startTime} — {booking.endTime}</span>
            <span className="text-xs opacity-60">
              ({durationLabel(booking.startTime, booking.endTime)})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <User size={14} className="opacity-60" />
            <span>{booking.organizer}</span>
            {booking.ownerName && booking.ownerName !== booking.organizer && (
              <span className="text-xs opacity-60">· заявка от {booking.ownerName}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Users size={14} className="opacity-60" />
            <span>{booking.participants} чел.</span>
            {room && booking.participants > room.capacity && (
              <span className="text-xs" style={{ color: 'var(--danger)' }}>
                больше вместимости помещения
              </span>
            )}
          </div>

          {booking.purpose && (
            <div className="flex items-start gap-2">
              <FileText size={14} className="mt-0.5 shrink-0 opacity-60" />
              <span className="min-w-0">{booking.purpose}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="opacity-60">Тип:</span>
            <span>{TYPE_LABELS[booking.type]}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="opacity-60">Статус:</span>
            <span className={`badge ${STATUS_BADGE[booking.status]}`}>
              {STATUS_LABELS[booking.status]}
            </span>
          </div>

          {booking.requiresAck && !booking.acknowledgedAt && booking.status !== 'cancelled' && (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--warning)' }}>
              <Clock size={13} />
              Ожидает подтверждения администратором
            </div>
          )}
          {booking.acknowledgedAt && (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--success)' }}>
              <CheckCheck size={13} />
              Администратор осведомлён: {booking.acknowledgedByName || 'администратор'}
              <span className="opacity-60">· {formatDateTime(booking.acknowledgedAt)}</span>
            </div>
          )}

          {timeToMinutes(booking.endTime) <= timeToMinutes(booking.startTime) && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              style={{
                borderColor: 'var(--danger)',
                background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
                color: 'var(--danger)',
              }}
            >
              Время окончания не позже начала — в сетке такая бронь показывается
              минимальной полосой. Отредактируйте время.
            </div>
          )}

          {booking.notes && (
            <div className="rounded-lg border px-3 py-2 text-xs opacity-80" style={{ borderColor: 'var(--border)' }}>
              <span className="mb-1 block opacity-60">Примечания</span>
              <span className="whitespace-pre-line">{booking.notes}</span>
            </div>
          )}

          {(booking.createdAt || booking.updatedAt) && (
            <div className="border-t pt-2 text-xs opacity-50" style={{ borderColor: 'var(--border)' }}>
              {booking.createdAt && <div>Создано: {formatDateTime(booking.createdAt)}</div>}
              {booking.updatedAt && booking.updatedAt !== booking.createdAt && (
                <div>Изменено: {formatDateTime(booking.updatedAt)}</div>
              )}
            </div>
          )}
        </div>

        {!canManage && (
          <p
            className="rounded-lg border px-3 py-2 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            Бронь оформил другой сотрудник — изменить или удалить её может только он
            или администратор.
          </p>
        )}

        <div className="flex justify-end gap-2 mt-5">
          {canManage && (
            <button className="btn-danger" onClick={onDelete}>
              <Trash2 size={14} /> Удалить
            </button>
          )}
          {canManage && (
            <button className="btn-secondary" onClick={onEdit}>
              <Edit2 size={14} /> Редактировать
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}

/* ==================== Сетка дня и недели ==================== */

function TimeGrid({
  dates,
  bookingsByDate,
  rooms,
  onCreate,
  onOpen,
}: {
  dates: Date[];
  bookingsByDate: Map<string, Booking[]>;
  rooms: Room[];
  onCreate: (date: Date) => void;
  onOpen: (booking: Booking) => void;
}) {
  const todayKey = toDateKey(new Date());
  const columns = `64px repeat(${dates.length}, minmax(0, 1fr))`;

  return (
    <div
      className="flex-1 overflow-auto rounded-xl border"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
    >
      {/* Заголовки дней */}
      <div
        className="grid border-b sticky top-0 z-10"
        style={{ gridTemplateColumns: columns, borderColor: 'var(--border)' }}
      >
        <div
          className="p-2 text-xs font-semibold text-center sticky left-0 z-20"
          style={{ background: 'var(--surface)' }}
        >
          Время
        </div>
        {dates.map((d) => {
          const isToday = toDateKey(d) === todayKey;
          return (
            <div
              key={d.toISOString()}
              className="p-2 text-center"
              style={{
                background: isToday ? 'var(--accent)' : 'var(--surface)',
                color: isToday ? '#fff' : 'var(--text)',
              }}
            >
              <div className="text-xs font-medium opacity-70">{WEEKDAY_NAMES[weekdayIndex(d)]}</div>
              <div className="text-lg font-bold">{d.getDate()}</div>
              {dates.length === 1 && (
                <div className="text-[11px] opacity-70">{MONTH_NAMES[d.getMonth()]} {d.getFullYear()}</div>
              )}
            </div>
          );
        })}
      </div>

      {/* Строки часов */}
      <div className="grid" style={{ gridTemplateColumns: columns }}>
        {/* Колонка времени */}
        <div className="border-r" style={{ borderColor: 'var(--border)' }}>
          {WORK_HOURS.map((hour) => (
            <div
              key={hour}
              className="text-xs text-center py-3 opacity-50"
              style={{ height: `${HOUR_HEIGHT}px` }}
            >
              {hour}
            </div>
          ))}
        </div>

        {/* Колонки дней */}
        {dates.map((d) => {
          const key = toDateKey(d);
          const list = bookingsByDate.get(key) || [];
          const isToday = key === todayKey;

          return (
            <div
              key={key}
              className="border-r relative"
              style={{ borderColor: 'var(--border)', minHeight: `${WORK_HOURS.length * HOUR_HEIGHT}px` }}
            >
              {/* Фоновые линии часов */}
              {WORK_HOURS.map((hour) => (
                <div
                  key={hour}
                  className="absolute w-full border-t"
                  style={{
                    top: `${(timeToMinutes(hour) - DAY_START_MIN) / 60 * HOUR_HEIGHT}px`,
                    borderColor: 'var(--border)',
                    opacity: 0.3,
                  }}
                />
              ))}

              {/* Текущее время (если сегодня) */}
              {isToday && (() => {
                const now = new Date();
                const minutes = now.getHours() * 60 + now.getMinutes();
                const top = ((minutes - DAY_START_MIN) / 60) * HOUR_HEIGHT;
                if (top >= 0 && top <= (DAY_END_MIN - DAY_START_MIN) / 60 * HOUR_HEIGHT) {
                  return (
                    <div
                      className="absolute w-full border-t-2 border-red-500 z-10"
                      style={{ top: `${top}px` }}
                    >
                      <div className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-red-500" />
                    </div>
                  );
                }
                return null;
              })()}

              {/* Клик по пустому месту → создание на эту дату */}
              <div
                className="absolute inset-0 z-0"
                onClick={() => onCreate(d)}
              />

              {/* Бронирования: пересекающиеся показываются рядом в колонках */}
              {layoutDay(list).map(({ booking, col, span, cols, top, height }) => {
                const room = rooms.find((r) => r.id === booking.roomId);
                const evtClass = evtClassForRoom(room);

                // Карточка показывает главное: помещение, время и тип брони.
                // Сколько строк влезает — считаем по фактической высоте карточки
                // (она равна длительности брони), чтобы текст не вылезал за границы.
                // Высота строки: 16px у основной (13px) и 14px у мелкой (11px).
                // Внутренние отступы (py-1 = 8px) и рамка (2px) вычитаются из высоты.
                const availableHeight = Math.max(0, height - 10);

                type CardLine = { text: string; small?: boolean };
                const lines: CardLine[] = (height < 44
                  ? [
                      {
                        text: `${room ? `📍 ${room.name}` : booking.organizer} · ${booking.startTime}–${booking.endTime}`,
                      },
                    ]
                  : [
                      { text: room ? `📍 ${room.name}` : booking.organizer },
                      { text: `${booking.startTime}–${booking.endTime}` },
                      {
                        text: [TYPE_LABELS[booking.type], booking.participants ? `${booking.participants} чел.` : '']
                          .filter(Boolean)
                          .join(' · '),
                        small: true,
                      },
                      { text: booking.organizer, small: true },
                      { text: booking.purpose, small: true },
                      { text: booking.status === 'confirmed' ? '' : STATUS_LABELS[booking.status], small: true },
                    ]
                ).filter((line) => line.text);

                // Оставляем только те строки, которые целиком помещаются в карточку.
                const visibleLines: CardLine[] = [];
                let usedHeight = 0;
                for (const line of lines) {
                  const lineHeight = line.small ? 14 : 16;
                  if (usedHeight + lineHeight > availableHeight) break;
                  visibleLines.push(line);
                  usedHeight += lineHeight;
                }
                // В самой низкой карточке показываем хотя бы одну строку.
                if (visibleLines.length === 0 && lines.length > 0) visibleLines.push(lines[0]);

                return (
                  <div
                    key={booking.id}
                    className={`evt absolute cursor-pointer overflow-hidden px-1.5 py-1 text-[13px] leading-tight transition-opacity hover:opacity-90 z-10 ${evtClass}`}
                    style={{
                      top: `${top}px`,
                      height: `${height}px`,
                      left: `calc(${(col / cols) * 100}% + 2px)`,
                      width: `calc(${(span / cols) * 100}% - 4px)`,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(booking);
                    }}
                    title={[
                      `${booking.startTime}–${booking.endTime} (${durationLabel(booking.startTime, booking.endTime)})`,
                      room ? `Помещение: ${room.name} (до ${room.capacity} чел.)` : '',
                      `Организатор: ${booking.organizer}`,
                      `Участников: ${booking.participants}`,
                      booking.purpose ? `Цель: ${booking.purpose}` : '',
                      `Тип: ${TYPE_LABELS[booking.type]}`,
                      `Статус: ${STATUS_LABELS[booking.status]}`,
                      booking.notes ? `Примечания: ${booking.notes}` : '',
                    ].filter(Boolean).join('\n')}
                  >
                    {visibleLines.map((line, i) => (
                      <div
                        key={i}
                        className={
                          line.small
                            ? 'truncate text-[11px] leading-[14px] opacity-80'
                            : `truncate leading-4 ${i === 0 ? 'font-semibold' : 'font-medium'}`
                        }
                      >
                        {line.text}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ==================== Месяц ==================== */

function MonthView({
  anchor,
  bookingsByDate,
  rooms,
  onCreate,
  onOpen,
  onOpenDay,
}: {
  anchor: Date;
  bookingsByDate: Map<string, Booking[]>;
  rooms: Room[];
  onCreate: (date: Date) => void;
  onOpen: (booking: Booking) => void;
  onOpenDay: (date: Date) => void;
}) {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const grid = useMemo(() => getMonthGrid(year, month), [year, month]);
  const todayKey = toDateKey(new Date());

  return (
    <div
      className="flex-1 overflow-auto rounded-xl border"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
    >
      <div className="grid grid-cols-7 border-b sticky top-0 z-10" style={{ borderColor: 'var(--border)' }}>
        {WEEKDAY_NAMES.map((w) => (
          <div
            key={w}
            className="px-2 py-2 text-center text-xs font-semibold"
            style={{ background: 'var(--surface)', color: 'var(--text-secondary)' }}
          >
            {w}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {grid.map((d) => {
          const key = toDateKey(d);
          const list = bookingsByDate.get(key) ?? [];
          const inMonth = d.getMonth() === month;
          const isToday = key === todayKey;

          return (
            <div
              key={key}
              className="min-h-[132px] cursor-pointer border-b border-r p-1.5 transition-colors hover:bg-white/5"
              style={{ borderColor: 'var(--border)', opacity: inMonth ? 1 : 0.45 }}
              onClick={() => onOpenDay(d)}
            >
              <div className="flex items-center justify-between">
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[13px] font-semibold"
                  style={isToday ? { background: 'var(--accent)', color: '#fff' } : undefined}
                >
                  {d.getDate()}
                </span>
                {list.length > 0 && (
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{list.length}</span>
                )}
              </div>

              <div className="mt-1 space-y-1">
                {list.slice(0, 3).map((b) => {
                  const room = rooms.find((r) => r.id === b.roomId);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`evt block w-full truncate px-1.5 py-1 text-left text-[11px] leading-tight ${evtClassForRoom(room)}`}
                      onClick={(e) => { e.stopPropagation(); onOpen(b); }}
                      title={[
                        `${b.startTime}–${b.endTime} (${durationLabel(b.startTime, b.endTime)})`,
                        room ? `Помещение: ${room.name}` : '',
                        `Организатор: ${b.organizer}`,
                        `Участников: ${b.participants}`,
                        b.purpose ? `Цель: ${b.purpose}` : '',
                        `Тип: ${TYPE_LABELS[b.type]}`,
                        `Статус: ${STATUS_LABELS[b.status]}`,
                        b.notes ? `Примечания: ${b.notes}` : '',
                      ].filter(Boolean).join('\n')}
                    >
                      <span className="block truncate font-semibold">
                        {b.startTime} {b.organizer}
                      </span>
                      <span className="block truncate opacity-90">
                        {room ? `📍 ${room.name}` : b.organizer}
                      </span>
                    </button>
                  );
                })}
                {list.length > 3 && (
                  <button
                    type="button"
                    className="pl-1 text-left text-[11px] transition-opacity hover:opacity-80"
                    style={{ color: 'var(--text-secondary)' }}
                    onClick={(e) => { e.stopPropagation(); onOpenDay(d); }}
                  >
                    +{list.length - 3} ещё
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Быстрое создание на выбранный месяц */}
      <div className="p-2 text-right">
        <button
          className="btn-secondary text-xs"
          onClick={() => onCreate(new Date(year, month, 1))}
        >
          <Plus size={14} /> Бронь на месяц
        </button>
      </div>
    </div>
  );
}

/* ==================== Год ==================== */

function YearView({
  anchor,
  bookingsByDate,
  onOpenMonth,
}: {
  anchor: Date;
  bookingsByDate: Map<string, Booking[]>;
  onOpenMonth: (month: number) => void;
}) {
  const year = anchor.getFullYear();
  const todayKey = toDateKey(new Date());

  return (
    <div className="flex-1 overflow-auto">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {MONTH_NAMES.map((name, m) => {
          const grid = getMonthGrid(year, m);
          const monthCount = grid
            .filter((d) => d.getMonth() === m)
            .reduce((sum, d) => sum + (bookingsByDate.get(toDateKey(d))?.length ?? 0), 0);

          return (
            <button
              key={name}
              type="button"
              className="card card-hover p-3 text-left"
              onClick={() => onOpenMonth(m)}
              title={`Открыть ${name} ${year}`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold">{name}</span>
                {monthCount > 0 && (
                  <span className="text-[10px] opacity-50">{monthCount} броней</span>
                )}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5 text-center">
                {WEEKDAY_NAMES.map((w) => (
                  <div key={w} className="text-[9px] opacity-40">{w}</div>
                ))}
                {grid.map((d) => {
                  const inMonth = d.getMonth() === m;
                  const key = toDateKey(d);
                  const count = inMonth ? (bookingsByDate.get(key)?.length ?? 0) : 0;
                  const isToday = key === todayKey;
                  return (
                    <div
                      key={key}
                      className="relative mx-auto flex h-5 w-5 items-center justify-center rounded text-[10px]"
                      style={{
                        opacity: inMonth ? 1 : 0.2,
                        background: isToday ? 'var(--accent)' : undefined,
                        color: isToday ? '#fff' : undefined,
                        fontWeight: isToday ? 700 : undefined,
                      }}
                    >
                      {d.getDate()}
                      {count > 0 && !isToday && (
                        <span
                          className="absolute bottom-0 h-1 w-1 rounded-full"
                          style={{ background: 'var(--accent)' }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ==================== Расписание (список) ==================== */

function AgendaView({
  anchor,
  bookings,
  rooms,
  onOpen,
  onCreate,
  onOpenDay,
}: {
  anchor: Date;
  bookings: Booking[];
  rooms: Room[];
  onOpen: (booking: Booking) => void;
  onCreate: (date: Date) => void;
  onOpenDay: (date: Date) => void;
}) {
  const fromKey = toDateKey(anchor);
  const todayKey = toDateKey(new Date());
  const tomorrowKey = toDateKey(new Date(Date.now() + 86400000));

  const groups = useMemo(() => {
    const list = bookings
      .filter((b) => b.status !== 'cancelled' && b.date >= fromKey)
      .sort((a, b) =>
        a.date === b.date
          ? timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
          : a.date.localeCompare(b.date)
      )
      .slice(0, 200);

    const map = new Map<string, Booking[]>();
    for (const b of list) {
      const arr = map.get(b.date) ?? [];
      arr.push(b);
      map.set(b.date, arr);
    }
    return [...map.entries()];
  }, [bookings, fromKey]);

  if (groups.length === 0) {
    return (
      <div className="flex-1 rounded-xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <div className="flex flex-col items-center py-20 text-center">
          <CalendarDays size={48} className="mb-3 opacity-20" />
          <p className="text-sm opacity-60">Броней не найдено</p>
          <p className="mt-1 text-xs opacity-40">
            Начиная с {formatLongDate(anchor)}
          </p>
          <button className="btn-primary mt-4" onClick={() => onCreate(anchor)}>
            <Plus size={16} /> Забронировать
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto space-y-4">
      {groups.map(([date, list]) => {
        const d = new Date(`${date}T00:00:00`);
        const label = date === todayKey
          ? 'Сегодня'
          : date === tomorrowKey
            ? 'Завтра'
            : `${WEEKDAY_NAMES[weekdayIndex(d)]}, ${formatLongDate(d)}`;

        return (
          <div key={date}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                className="flex items-center gap-2 text-sm font-semibold transition-opacity hover:opacity-80"
                onClick={() => onOpenDay(d)}
                title="Открыть этот день"
              >
                <CalendarIcon size={14} className="opacity-60" />
                {label}
                <span className="text-xs font-normal opacity-50">{list.length}</span>
              </button>
              <button
                type="button"
                className="rounded p-1 transition-colors hover:bg-white/10"
                onClick={() => onCreate(d)}
                title="Добавить бронь на этот день"
              >
                <Plus size={14} className="opacity-60" />
              </button>
            </div>

            <div className="space-y-1.5">
              {list.map((b) => {
                const room = rooms.find((r) => r.id === b.roomId);
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`evt flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-opacity hover:opacity-90 ${evtClassForRoom(room)}`}
                    onClick={() => onOpen(b)}
                    title={[
                      `${b.startTime}–${b.endTime} (${durationLabel(b.startTime, b.endTime)})`,
                      room ? `Помещение: ${room.name} (до ${room.capacity} чел.)` : '',
                      `Организатор: ${b.organizer}`,
                      `Участников: ${b.participants}`,
                      b.purpose ? `Цель: ${b.purpose}` : '',
                      `Тип: ${TYPE_LABELS[b.type]}`,
                      `Статус: ${STATUS_LABELS[b.status]}`,
                      b.notes ? `Примечания: ${b.notes}` : '',
                    ].filter(Boolean).join('\n')}
                  >
                    <span className="w-24 shrink-0 font-mono text-[13px] font-medium">
                      {b.startTime}–{b.endTime}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">
                        {b.organizer}
                      </span>
                      <span className="block truncate text-[13px]">
                        {room ? room.name : ''}
                        {room && b.participants ? ' · ' : ''}
                        {b.participants ? `${b.participants} чел.` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12px]">{TYPE_LABELS[b.type]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ==================== Календарь ==================== */

/** Простой генератор уникальных ID. */
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

const VIEW_STORAGE_KEY = 'itschedule_view';

function readSavedView(): CalendarView {
  const saved = localStorage.getItem(VIEW_STORAGE_KEY);
  if (saved === 'day' || saved === 'week' || saved === 'month' || saved === 'year' || saved === 'agenda') {
    return saved;
  }
  return 'week';
}

export default function Schedule() {
  const { rooms, bookings, currentUser, canManageBooking } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [viewingBooking, setViewingBooking] = useState<Booking | null>(null);
  const [view, setView] = useState<CalendarView>(readSavedView);
  const [anchor, setAnchor] = useState<Date>(() => startOfDay(new Date()));
  /** Дата, выбранная кликом по календарю, — подставляется в новую бронь. */
  const [draftDate, setDraftDate] = useState<string | undefined>();

  /** Бронирования по датам, отсортированные по времени (без отменённых). */
  const bookingsByDate = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
      const list = map.get(b.date) || [];
      list.push(b);
      map.set(b.date, list.sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)));
    }
    return map;
  }, [bookings]);

  const changeView = (next: CalendarView) => {
    setView(next);
    try { localStorage.setItem(VIEW_STORAGE_KEY, next); } catch { /* игнорируем */ }
  };

  const shift = (dir: 1 | -1) => setAnchor((prev) => shiftDate(prev, view, dir));
  const goToToday = () => setAnchor(startOfDay(new Date()));

  const openDay = (d: Date) => {
    setAnchor(startOfDay(d));
    changeView('day');
  };

  const openMonth = (month: number) => {
    setAnchor(new Date(anchor.getFullYear(), month, 1));
    changeView('month');
  };

  const startCreate = (date?: Date) => {
    setEditingBooking(null);
    setDraftDate(date ? toDateKey(date) : undefined);
    setShowModal(true);
  };

  const title = useMemo(() => {
    if (view === 'day') {
      return `${WEEKDAY_NAMES[weekdayIndex(anchor)]}, ${formatLongDate(anchor)}`;
    }
    if (view === 'week') {
      const weekDates = getWeekDates(anchor);
      const first = weekDates[0];
      const last = weekDates[6];
      if (first.getMonth() === last.getMonth()) {
        return `${first.getDate()} — ${last.getDate()} ${MONTH_NAMES[first.getMonth()]} ${first.getFullYear()}`;
      }
      return `${formatDate(first)} — ${formatDate(last)}`;
    }
    if (view === 'month') {
      return `${MONTH_NAMES[anchor.getMonth()]} ${anchor.getFullYear()}`;
    }
    if (view === 'year') {
      return String(anchor.getFullYear());
    }
    return `Расписание с ${formatLongDate(anchor)}`;
  }, [view, anchor]);

  const weekDates = useMemo(
    () => (view === 'week' ? getWeekDates(anchor) : []),
    [view, anchor]
  );

  const handleSaveBooking = useCallback((data: BookingFormData) => {
    const now = new Date().toISOString();
    if (editingBooking) {
      const updated: Booking = {
        ...editingBooking,
        ...data,
        updatedAt: now,
      };
      useStore.getState().updateBooking(updated);
    } else {
      // Новая бронь закреплена за вошедшим пользователем: только он (и админ)
      // сможет её изменить или удалить.
      const newBooking: Booking = {
        ...data,
        id: generateId(),
        status: 'confirmed',
        ownerId: currentUser?.id,
        ownerName: currentUser?.fullName || currentUser?.login,
        createdAt: now,
        updatedAt: now,
      };
      useStore.getState().addBooking(newBooking);
    }
    setShowModal(false);
    setEditingBooking(null);
    setDraftDate(undefined);
  }, [editingBooking, currentUser]);

  const handleDeleteBooking = useCallback(() => {
    if (viewingBooking && canManageBooking(viewingBooking)) {
      useStore.getState().removeBooking(viewingBooking.id);
      setViewingBooking(null);
    }
  }, [viewingBooking, canManageBooking]);

  const handleEditBooking = useCallback(() => {
    if (viewingBooking && canManageBooking(viewingBooking)) {
      setViewingBooking(null);
      setEditingBooking(viewingBooking);
      setShowModal(true);
    }
  }, [viewingBooking, canManageBooking]);

  return (
    <div className="h-full flex flex-col">
      {/* ===== Шапка календаря ===== */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-secondary p-2" onClick={() => shift(-1)} title="Назад">
            <ChevronLeft size={16} />
          </button>
          <h1 className="text-xl font-semibold">{title}</h1>
          <button className="btn-secondary p-2" onClick={() => shift(1)} title="Вперёд">
            <ChevronRight size={16} />
          </button>
          <button className="btn-secondary text-xs" onClick={goToToday}>Сегодня</button>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input w-auto text-xs"
            value={view}
            onChange={(e) => changeView(e.target.value as CalendarView)}
            title="Вид календаря"
          >
            {Object.entries(CALENDAR_VIEW_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <button className="btn-primary" onClick={() => startCreate()}>
            <Plus size={16} /> Забронировать
          </button>
        </div>
      </div>

      {/* ===== Календарь ===== */}
      {view === 'day' && (
        <TimeGrid
          dates={[anchor]}
          bookingsByDate={bookingsByDate}
          rooms={rooms}
          onCreate={startCreate}
          onOpen={setViewingBooking}
        />
      )}

      {view === 'week' && (
        <TimeGrid
          dates={weekDates}
          bookingsByDate={bookingsByDate}
          rooms={rooms}
          onCreate={startCreate}
          onOpen={setViewingBooking}
        />
      )}

      {view === 'month' && (
        <MonthView
          anchor={anchor}
          bookingsByDate={bookingsByDate}
          rooms={rooms}
          onCreate={startCreate}
          onOpen={setViewingBooking}
          onOpenDay={openDay}
        />
      )}

      {view === 'year' && (
        <YearView
          anchor={anchor}
          bookingsByDate={bookingsByDate}
          onOpenMonth={openMonth}
        />
      )}

      {view === 'agenda' && (
        <AgendaView
          anchor={anchor}
          bookings={bookings}
          rooms={rooms}
          onOpen={setViewingBooking}
          onCreate={startCreate}
          onOpenDay={openDay}
        />
      )}

      {/* ===== Модалки ===== */}
      {showModal && (
        <BookingModal
          rooms={rooms}
          existingBookings={bookings}
          onClose={() => { setShowModal(false); setEditingBooking(null); setDraftDate(undefined); }}
          onSave={handleSaveBooking}
          editingBooking={editingBooking}
          initialDate={draftDate}
          defaultOrganizer={currentUser?.fullName || currentUser?.login}
          canCreateRoom={currentUser ? canAdminister(currentUser) : false}
          organizerHint={
            editingBooking
              ? undefined
              : 'ФИО подставлено из вашей учётной записи — можно исправить'
          }
        />
      )}

      {viewingBooking && (
        <BookingDetailModal
          booking={viewingBooking}
          room={rooms.find((r) => r.id === viewingBooking.roomId)}
          onClose={() => setViewingBooking(null)}
          onEdit={handleEditBooking}
          onDelete={handleDeleteBooking}
          canManage={canManageBooking(viewingBooking)}
        />
      )}
    </div>
  );
}
