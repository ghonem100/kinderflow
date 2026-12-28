/** Placeholder app icon until the brand has a mark: the initials on primary. */
import { ImageResponse } from 'next/og';
import { LIGHT } from '@kf/tokens';
import { ICON_SIZES } from '@/lib/manifest';

export const dynamic = 'force-static';
export const dynamicParams = false;

export const generateStaticParams = () => ICON_SIZES.map((size) => ({ size: String(size) }));

export async function GET(
  _request: Request,
  { params }: RouteContext<'/icons/[size]'>,
): Promise<Response> {
  const size = Number((await params).size);
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: LIGHT['primary-600'],
        color: LIGHT['bg-surface'],
        // Inside the circle that a maskable icon guarantees to show.
        fontSize: size * 0.4,
      }}
    >
      KF
    </div>,
    { width: size, height: size },
  );
}
