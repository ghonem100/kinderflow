'use client';

import { cn } from '@kf/ui';
import { initialsOf } from '@/components/children/media';
import { useRoster } from '@/lib/attendance/provider';

const SIZES = {
  row: 'size-touch-lg text-h3',
  card: 'size-illustration text-h1',
  giant: 'size-kiosk-photo text-display',
} as const;

/** A photo from this device's own copy, so it shows without a network. The name stands beside it. */
export function RosterPhoto({
  mediaId,
  name,
  size = 'row',
  onTint = false,
}: {
  mediaId: string | null;
  name: string;
  size?: keyof typeof SIZES;
  /** The photo stands on the selected colour, which the initials would melt into. */
  onTint?: boolean;
}) {
  const url = useRoster(({ photos }) => (mediaId ? photos.get(mediaId) : undefined));
  const shape = cn('shrink-0 rounded-full', SIZES[size]);
  return url ? (
    <img src={url} alt="" className={cn(shape, 'object-cover')} />
  ) : (
    <span
      aria-hidden
      className={cn(
        shape,
        'inline-flex items-center justify-center font-semibold text-primary',
        onTint ? 'bg-surface' : 'bg-primary-100',
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
