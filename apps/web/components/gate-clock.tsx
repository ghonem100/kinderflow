'use client';

import { useEffect, useState } from 'react';

const format = (): string => {
  const now = new Date();
  return [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
};

/** Filled in after mount: server and device clocks rarely agree. */
export function GateClock() {
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setTime(format());
    tick();
    const timer = setInterval(tick, 1_000);
    return () => clearInterval(timer);
  }, []);
  return <time className="tabular text-h3 font-semibold">{time ?? '--:--'}</time>;
}
