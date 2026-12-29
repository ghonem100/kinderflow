'use client';

import { Select } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useRoom } from '@/lib/attendance/room';

/** The classroom's name, or a choice for a teacher of several. */
export function RoomPicker({ onChange }: { onChange?: () => void }) {
  const t = useTranslations('today');
  const locale = useLocale();
  const { classrooms, room, choose } = useRoom();
  if (!room) return null;
  if (classrooms.length === 1) {
    return (
      <h2 className="text-h1 font-semibold">
        <bdi>{room.name[locale]}</bdi>
      </h2>
    );
  }
  return (
    <Select
      label={t('classroom')}
      value={room.id}
      onChange={({ target }) => {
        choose(target.value);
        onChange?.();
      }}
      className="[&_select]:min-h-touch-lg"
    >
      {classrooms.map(({ id, name }) => (
        <option key={id} value={id}>
          {name[locale]}
        </option>
      ))}
    </Select>
  );
}
