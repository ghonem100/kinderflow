'use client';

import { cn } from '@kf/ui';
import { CircleCheck, Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { RosterReady } from '@/components/attendance/parts';
import { usePresence, useRoster } from '@/lib/attendance/provider';
import { CheckIn } from './check-in';
import { CheckOut } from './check-out';
import { Identify } from './identify';
import { Takeover, useRefusal, type Refusal } from './takeover';

/** Design §11: long enough to see from the side, short enough not to wait for. */
const FLASH_MS = 800;

export interface Done {
  readonly text: string;
  /** Under the text, such as a late pickup or an event that still has to sync. */
  readonly note?: string;
  readonly tone: 'success' | 'warning';
}

/** Identify, confirm, back to identify (Design §11). */
export function Gate() {
  const [childId, setChildId] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const [refusal, setRefusal] = useRefusal();

  const back = () => setChildId(null);
  const finish = (result: Done) => {
    setDone(result);
    setChildId(null);
  };
  return (
    <>
      <RosterReady>
        {childId ? (
          <ChildStep
            key={childId}
            id={childId}
            onBack={back}
            onDone={finish}
            onDenied={setRefusal}
          />
        ) : (
          <Identify onFound={setChildId} />
        )}
      </RosterReady>
      {done ? <Flash done={done} onEnd={() => setDone(null)} /> : null}
      {refusal ? <Takeover {...refusal} onBack={() => setRefusal(null)} /> : null}
    </>
  );
}

export interface StepProps {
  readonly onBack: () => void;
  readonly onDone: (done: Done) => void;
  readonly onDenied: (refusal: Refusal) => void;
}

function ChildStep({ id, ...step }: StepProps & { id: string }) {
  const child = useRoster(({ children }) => children.get(id));
  const presence = usePresence();
  // Fixed when the child is chosen: a refresh must not swap the screen under a finger.
  const [state] = useState(() => (child ? presence(child).state : 'absent'));
  useEffect(() => {
    if (!child) step.onBack();
  });
  if (!child) return null;
  return state === 'present' ? (
    <CheckOut child={child} {...step} />
  ) : (
    <CheckIn child={child} {...step} />
  );
}

/** Covers the screen for a moment. The search field under it already has the focus. */
function Flash({ done, onEnd }: { done: Done; onEnd: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onEnd, FLASH_MS);
    return () => clearTimeout(timer);
  }, [done, onEnd]);
  const Icon = done.tone === 'success' ? CircleCheck : Clock;
  return (
    <div
      role="status"
      className={cn(
        'fixed inset-0 z-toast flex flex-col items-center justify-center gap-4 text-inverse',
        done.tone === 'success' ? 'bg-success-600' : 'bg-warning-600',
      )}
    >
      <Icon aria-hidden className="size-illustration" />
      <p className="text-display font-bold">{done.text}</p>
      {done.note ? <p className="text-h2">{done.note}</p> : null}
    </div>
  );
}
