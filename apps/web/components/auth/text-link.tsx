import Link from 'next/link';
import type { ComponentProps } from 'react';

export const TextLink = (props: ComponentProps<typeof Link>) => (
  <Link
    {...props}
    className="focus-ring self-start rounded-sm font-medium text-primary-600 underline"
  />
);
