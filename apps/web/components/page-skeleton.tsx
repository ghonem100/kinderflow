/**
 * The loading convention (Blueprint §2): each route's `loading.tsx` mirrors the
 * layout it stands in for, with no full-page spinner. This mirrors SectionPage.
 */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="جارٍ التحميل">
      <div aria-hidden className="h-8 w-1/3 animate-skeleton rounded-md bg-sunken" />
      <div aria-hidden className="mt-3 h-5 w-2/3 animate-skeleton rounded-md bg-sunken" />
    </div>
  );
}
