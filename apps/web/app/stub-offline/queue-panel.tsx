'use client';

import { Button } from '@kf/ui';
import { useQueueState, useWriteQueue } from '@/lib/offline/provider';

export function QueuePanel() {
  const queue = useWriteQueue();
  const events = useQueueState((state) => state.events);
  return (
    <main className="flex flex-col items-start gap-4 p-4">
      <h1 className="text-h2 font-semibold">Write queue</h1>
      <Button onClick={() => void queue.enqueue('attendance-events', { note: 'test event' })}>
        Add event
      </Button>
      <ul aria-label="Queued events">
        {events.map(({ clientEventId, status }) => (
          <li key={clientEventId}>
            <code>{clientEventId}</code> {status}
          </li>
        ))}
      </ul>
    </main>
  );
}
