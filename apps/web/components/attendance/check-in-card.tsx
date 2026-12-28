'use client';

import { Button } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRecorder, usePresence } from '@/lib/attendance/provider';
import type { Outcome } from '@/lib/attendance/record';
import type { RosterChild } from '@/lib/attendance/types';
import { Acknowledge, OutcomeMessage, PresenceBadge, useClassroomName } from './parts';
import { RosterPhoto } from './photo';

interface CheckInCardProps {
  readonly child: RosterChild;
  /** `card` where the button must stay within reach on a phone. */
  readonly photo?: 'giant' | 'card';
  /** The event is recorded, here or on the server. */
  readonly onDone: (outcome: Extract<Outcome, { kind: 'recorded' | 'waiting' }>) => void;
}

const unread = ({ receipt }: Extract<Outcome, { kind: 'recorded' }>) =>
  receipt.alerts.filter(({ acknowledged }) => !acknowledged);

/** One child, the health alerts, one button. The gate and the classroom share the rule (BR-05). */
export function CheckInCard({ child, photo = 'giant', onDone }: CheckInCardProps) {
  const t = useTranslations('attendance');
  const locale = useLocale();
  const classroom = useClassroomName();
  const presence = usePresence()(child);
  const record = useRecorder();
  const [read, setRead] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pending, setPending] = useState(false);
  /** Alerts the server has and this device did not. The child is in; they must still be read. */
  const [news, setNews] = useState<Extract<Outcome, { kind: 'recorded' }> | null>(null);
  const name = child.name[locale];
  const mustRead = child.alerts.length > 0 && !read;

  const confirm = async () => {
    setPending(true);
    const result = await record({
      child: { id: child.id, name: child.name },
      direction: 'CHECK_IN',
      acknowledgedAlerts: child.alerts.map(({ id }) => id),
    });
    if (result.kind === 'recorded' && unread(result).length > 0) {
      setPending(false);
      setRead(false);
      return setNews(result);
    }
    if (result.kind === 'recorded' || result.kind === 'waiting') return onDone(result);
    setOutcome(result);
    setPending(false);
  };

  if (news) {
    return (
      <div role="alert" className="flex w-full flex-col gap-6">
        <h2 className="text-h1 font-semibold">{t('newAlerts', { name })}</h2>
        <Acknowledge alerts={unread(news)} value={read} onChange={setRead} />
        <Button
          variant="kiosk"
          disabled={!read}
          className="min-h-kiosk-action w-full"
          onClick={() => onDone(news)}
        >
          {t('understood')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-center gap-6">
        <RosterPhoto mediaId={child.photo_media_id} name={name} size={photo} />
        <div className="flex min-w-0 flex-col items-start gap-2">
          <h2 className="line-clamp-2 text-display font-bold">
            <bdi>{name}</bdi>
          </h2>
          <p className="text-h2 text-secondary">{classroom(child.classroom_id)}</p>
          <PresenceBadge now={presence} />
        </div>
      </div>
      <Acknowledge alerts={child.alerts} value={read} onChange={setRead} />
      <OutcomeMessage outcome={outcome} />
      <Button
        variant="kiosk"
        loading={pending}
        disabled={mustRead}
        aria-describedby={mustRead ? 'acknowledge-first' : undefined}
        className="min-h-kiosk-action w-full text-h1"
        onClick={() => void confirm()}
      >
        {t(presence.state === 'left' ? 'checkInAgain' : 'checkIn')}
      </Button>
      {mustRead ? (
        <p id="acknowledge-first" className="text-center text-secondary">
          {t('acknowledgeFirst')}
        </p>
      ) : null}
    </div>
  );
}
