'use client';

import { Button } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

const LOOK_EVERY_MS = 150;
/** Enough for a card held at arm's length, and quick on an old tablet. */
const FRAME_WIDTH = 640;

/** Reads a child's code with the camera. The pictures never leave the device. */
export function Scanner({
  onCode,
  onClose,
}: {
  /** True when the code was one of ours. Any other code is ignored. */
  onCode: (text: string) => boolean;
  onClose: () => void;
}) {
  const t = useTranslations('gate');
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const found = useEffectEvent(onCode);

  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const run = async () => {
      const [{ default: jsQR }, opened] = await Promise.all([
        import('jsqr'),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }),
      ]);
      stream = opened;
      const node = video.current;
      if (stopped || !node) return stop();
      node.srcObject = opened;
      await node.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const look = () => {
        if (stopped || !context) return;
        if (node.videoWidth > 0) {
          const scale = Math.min(1, FRAME_WIDTH / node.videoWidth);
          canvas.width = Math.round(node.videoWidth * scale);
          canvas.height = Math.round(node.videoHeight * scale);
          context.drawImage(node, 0, 0, canvas.width, canvas.height);
          const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
          if (code && found(code.data)) return;
        }
        timer = setTimeout(look, LOOK_EVERY_MS);
      };
      look();
    };
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    run().catch(() => {
      if (!stopped) setFailed(true);
      stop();
    });
    return stop;
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="scanner-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-form flex-col gap-4 rounded-lg bg-surface p-6 text-primary shadow-3 backdrop:bg-neutral-950/50 open:flex"
    >
      <h2 id="scanner-title" className="text-h2 font-semibold">
        {t('scanTitle')}
      </h2>
      {failed ? (
        <p role="alert" className="rounded-md bg-warning-100 p-4 font-medium">
          {t('scanDenied')}
        </p>
      ) : (
        <video
          ref={video}
          muted
          playsInline
          aria-hidden
          className="aspect-video w-full rounded-md bg-neutral-950 object-cover"
        />
      )}
      <Button variant="secondary" className="min-h-touch-lg" onClick={onClose}>
        {t('cancel')}
      </Button>
    </dialog>
  );
}
