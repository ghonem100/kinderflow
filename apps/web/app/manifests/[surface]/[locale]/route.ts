/** Web app manifests for the installable surfaces (Blueprint §2, Design §14). */
import type { MetadataRoute } from 'next';
import { getTranslations } from 'next-intl/server';
import { LOCALES, directionOf } from '@kf/i18n';
import { LIGHT } from '@kf/tokens';
import { ICON_SIZES, INSTALLABLE } from '@/lib/manifest';

export const dynamic = 'force-static';
export const dynamicParams = false;

export const generateStaticParams = () =>
  INSTALLABLE.flatMap((surface) => LOCALES.map((locale) => ({ surface, locale })));

export async function GET(
  _request: Request,
  { params }: RouteContext<'/manifests/[surface]/[locale]'>,
): Promise<Response> {
  const { surface: requested, locale: language } = await params;
  const surface = INSTALLABLE.find((entry) => entry === requested);
  const locale = LOCALES.find((entry) => entry === language);
  if (!surface || !locale) return new Response(null, { status: 404 });

  const t = await getTranslations({ locale, namespace: 'surfaces' });
  const manifest: MetadataRoute.Manifest = {
    // The id stays the same when the language changes, so it is one install.
    id: `/${surface}`,
    name: `KinderFlow · ${t(surface)}`,
    short_name: t(surface),
    lang: locale,
    dir: directionOf(locale),
    start_url: `/${surface}`,
    scope: `/${surface}`,
    display: 'standalone',
    theme_color: LIGHT['bg-surface'],
    background_color: LIGHT['bg-app'] as string,
    icons: ICON_SIZES.flatMap((size) =>
      (['any', 'maskable'] as const).map((purpose) => ({
        src: `/icons/${size}`,
        sizes: `${size}x${size}`,
        type: 'image/png',
        purpose,
      })),
    ),
  };
  return Response.json(manifest, { headers: { 'Content-Type': 'application/manifest+json' } });
}
