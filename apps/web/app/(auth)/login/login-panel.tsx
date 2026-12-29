'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { LoginForm } from '@/components/auth/login-form';
import { NEXT_PARAM, destinationFor } from '@/lib/auth/paths';

export function LoginPanel({ children }: { children: ReactNode }) {
  const router = useRouter();
  const next = useSearchParams().get(NEXT_PARAM);
  return (
    <LoginForm
      onSignedIn={({ roles }) =>
        router.replace(destinationFor(roles, next, window.location.origin))
      }
    >
      {children}
    </LoginForm>
  );
}
