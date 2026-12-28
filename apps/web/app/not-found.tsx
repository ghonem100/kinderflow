import Link from 'next/link';

/** One page for "does not exist" and "not yours" (Design §16). */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-form flex-col justify-center p-4">
      <h1 className="text-h1 font-semibold">الصفحة غير موجودة</h1>
      <p className="mt-2 text-secondary">تحقق من الرابط أو ارجع إلى الصفحة الرئيسية.</p>
      <Link href="/" className="focus-ring mt-6 rounded-sm font-medium text-primary-600 underline">
        الصفحة الرئيسية
      </Link>
    </main>
  );
}
