import { Gate } from '@/components/gate/gate';
import { GateLockSwitch } from '@/components/gate/lock';
import { requireSection } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  await requireSection('gate', params);
  return (
    <GateLockSwitch>
      <Gate />
    </GateLockSwitch>
  );
}
