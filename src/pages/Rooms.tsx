import { useState } from 'react';
import { Plus, Trash2, Edit2, X, Building2, Check } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { canAdminister, type Room } from '@/types';
import { ROOM_COLORS, roomColor } from '@/types';

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

/** Модалка добавления/редактирования помещения. */
function RoomModal({
  room,
  defaultColor,
  onClose,
  onSave,
}: {
  room?: Room | null;
  /** Цвет для нового помещения (следующий свободный в палитре). */
  defaultColor: number;
  onClose: () => void;
  onSave: (data: { name: string; capacity: number; description?: string; color: number }) => void;
}) {
  const [name, setName] = useState(room?.name ?? '');
  // Вместимость держим строкой: иначе при очистке поля значение
  // принудительно становится 1 и своё число ввести невозможно.
  const [capacity, setCapacity] = useState(String(room?.capacity ?? 10));
  const [description, setDescription] = useState(room?.description ?? '');
  const [color, setColor] = useState(room?.color ?? defaultColor);
  const [error, setError] = useState('');

  const handleSubmit = () => {
    if (!name.trim()) { setError('Укажите название'); return; }
    const cap = Math.floor(Number(capacity.trim().replace(',', '.')));
    if (!Number.isFinite(cap) || cap < 1) { setError('Вместимость должна быть ≥ 1'); return; }
    onSave({
      name: name.trim(),
      capacity: cap,
      description: description.trim() || undefined,
      color,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      // Закрываем только по нажатию на сам фон: клик после выделения текста
      // в поле (mouseup за пределами окна) раньше закрывал модалку.
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-md rounded-xl p-6 shadow-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">
            {room ? 'Редактировать помещение' : 'Новое помещение'}
          </h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Название</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Переговорная 1"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Вместимость (чел.)</span>
            <input
              className="input"
              type="number"
              min={1}
              max={500}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs opacity-60">Описание / оборудование</span>
            <textarea
              className="input"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Проектор, доска, видеоконференцсвязь..."
            />
          </label>

          {/* Цвет помещения: им же окрашиваются брони в расписании */}
          <div className="block">
            <span className="mb-1 block text-xs opacity-60">Цвет в расписании</span>
            <div className="flex flex-wrap gap-2">
              {ROOM_COLORS.map((c) => {
                const active = color === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColor(c.id)}
                    className="flex h-9 w-9 items-center justify-center rounded-full transition-transform hover:scale-110"
                    style={{
                      background: c.swatch,
                      outline: active ? `2px solid ${c.swatch}` : 'none',
                      outlineOffset: '3px',
                    }}
                    title={c.name}
                    aria-label={c.name}
                  >
                    {active && <Check size={16} color="#fff" />}
                  </button>
                );
              })}
            </div>
          </div>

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
            {room ? 'Сохранить' : 'Добавить'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Основная страница настроек — управление помещениями. */
export default function Rooms() {
  const { rooms, addRoom, updateRoom, removeRoom, currentUser } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  // Создание и редактирование помещений — только у администрации:
  // обычный пользователь может лишь выбрать помещение для брони.
  const isAdmin = canAdminister(currentUser);

  /** Новому помещению — следующий свободный цвет палитры. */
  const nextColor = rooms.length % ROOM_COLORS.length;

  const handleSave = (data: { name: string; capacity: number; description?: string; color: number }) => {
    const now = new Date().toISOString();
    if (editingRoom) {
      updateRoom({ ...editingRoom, ...data, updatedAt: now });
    } else {
      const newRoom: Room = {
        id: generateId(),
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      addRoom(newRoom);
    }
    setShowModal(false);
    setEditingRoom(null);
  };

  const handleDelete = (id: string) => {
    if (confirm('Удалить помещение? Все бронирования в нём останутся.')) {
      removeRoom(id);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Помещения</h1>
          <p className="text-base" style={{ color: 'var(--text-secondary)' }}>
            {isAdmin
              ? 'Управляйте списком помещений для бронирования'
              : 'Помещения для бронирования. Создаёт их администрация.'}
          </p>
        </div>
        {isAdmin && (
          <button className="btn-primary" onClick={() => { setEditingRoom(null); setShowModal(true); }}>
            <Plus size={16} /> Добавить помещение
          </button>
        )}
      </div>

      {rooms.length === 0 ? (
        <div className="card flex flex-col items-center py-16 text-center">
          <Building2 size={48} className="mb-3 opacity-30" />
          <p className="text-base" style={{ color: 'var(--text-secondary)' }}>Помещений пока нет</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            {isAdmin
              ? 'Добавьте первое помещение для начала работы'
              : 'Обратитесь к администрации — помещения создаёт она'}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="card card-hover space-y-2 group"
              style={{ borderLeft: `4px solid ${roomColor(room).swatch}` }}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <h3 className="flex items-center gap-2 truncate text-lg font-semibold">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: roomColor(room).swatch }}
                    />
                    <span className="truncate">{room.name}</span>
                  </h3>
                  <p className="mt-1 text-sm font-medium">
                    Вместимость: {room.capacity} чел.
                  </p>
                  {room.description && (
                    <p className="mt-1 line-clamp-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                      {room.description}
                    </p>
                  )}
                </div>
                <div className="flex gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                  {isAdmin && (
                    <button
                      className="rounded p-1 hover:bg-white/10"
                      onClick={() => { setEditingRoom(room); setShowModal(true); }}
                      title="Редактировать"
                    >
                      <Edit2 size={14} />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      className="rounded p-1 hover:bg-white/10"
                      onClick={() => handleDelete(room.id)}
                      title="Удалить"
                    >
                      <Trash2 size={14} style={{ color: 'var(--danger)' }} />
                    </button>
                  )}
                </div>
              </div>
              <div
                className="border-t pt-2 text-xs"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                Добавлено: {new Date(room.createdAt).toLocaleDateString('ru-RU')}
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <RoomModal
          room={editingRoom}
          defaultColor={nextColor}
          onClose={() => { setShowModal(false); setEditingRoom(null); }}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
