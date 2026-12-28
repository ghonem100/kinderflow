'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { NEXT_PARAM, destinationFor } from '@/lib/auth/paths';

export function LoginPanel() {
  const router = useRouter();
  const next = useSearchParams().get(NEXT_PARAM);
  return (
    <LoginForm
      onSignedIn={({ roles }) =>
        router.replace(destinationFor(roles, next, window.location.origin))
      }
    />
  );
}
