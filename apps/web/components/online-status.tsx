'use client';

import { Wifi, WifiOff } from 'lucide-react';
import { useOnline } from '@/lib/use-online';

export function OnlineStatus() {
  const online = useOnline();
  const Icon = online ? Wifi : WifiOff;
  return (
    <span role="status" className="flex items-center gap-2 text-body-sm font-medium">
      <Icon
        aria-hidden
        className={online ? 'size-5 text-success-600' : 'size-5 text-warning-600'}
      />
      {online ? 'متصل' : 'غير متصل'}
    </span>
  );
}
