import { GateLockSwitch } from '@/components/gate/lock';
import { SectionPage } from '@/components/section-page';
import { requireSection } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const section = await requireSection('gate', params);
  return (
    <GateLockSwitch>
      <SectionPage section={section} />
    </GateLockSwitch>
  );
}
