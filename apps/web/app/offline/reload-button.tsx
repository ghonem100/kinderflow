'use client';

import { Button } from '@kf/ui';

export function ReloadButton({ label }: { label: string }) {
  return (
    <Button variant="secondary" className="mt-4" onClick={() => window.location.reload()}>
      {label}
    </Button>
  );
}
