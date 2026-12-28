import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';

export const INSTALLABLE = ['teacher', 'parent'] as const;
export type InstallableSurface = (typeof INSTALLABLE)[number];

export const ICON_SIZES = [192, 512] as const;

/** Links the surface's own manifest, so each installs as its own app. */
export async function installableMetadata(surface: InstallableSurface): Promise<Metadata> {
  return {
    manifest: `/manifests/${surface}/${await getLocale()}`,
    icons: { apple: `/icons/${ICON_SIZES[0]}` },
    appleWebApp: { capable: true, title: 'KinderFlow' },
  };
}
