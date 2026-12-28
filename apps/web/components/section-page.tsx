import { SECTION_LABEL } from '@/lib/labels';
import type { SectionId } from '@/lib/surfaces';

/** Stands in for a section until the task that owns it replaces the route. */
export function SectionPage({ section }: { section: SectionId }) {
  return (
    <>
      <h1 className="text-h1 font-semibold">{SECTION_LABEL[section]}</h1>
      <p className="mt-2 text-secondary">لا توجد بيانات لعرضها بعد.</p>
    </>
  );
}
