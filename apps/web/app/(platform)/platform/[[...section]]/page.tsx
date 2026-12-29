import { cookies } from 'next/headers';
import { BreakGlass } from '@/components/platform/break-glass';
import { PlatformExports } from '@/components/platform/exports';
import { Flags } from '@/components/platform/flags';
import { Opened } from '@/components/platform/opened';
import { Tenant } from '@/components/platform/tenant';
import { ViewerProvider } from '@/components/roles';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';
import { sessionFrom } from '@/lib/session';
import type { SurfacePage } from '@/lib/surfaces';
import { Tenants } from './tenants';

function Content({ section, record }: SurfacePage) {
  if (section === 'tenants') return record ? <Tenant id={record} /> : <Tenants />;
  if (section === 'break-glass') return record ? <Opened id={record} /> : <BreakGlass />;
  if (section === 'flags') return <Flags />;
  if (section === 'exports') return <PlatformExports />;
  return <SectionPage section={section} />;
}

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const page = await requirePage('platform', params);
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="platform" roles={roles}>
      <Content {...page} />
    </ViewerProvider>
  );
}
