/** Development-only stand-in for `POST /{endpoint}/sync` (API Contract §5). */
import { NextResponse, type NextRequest } from 'next/server';
import type { SyncResult } from '@/lib/offline/queue';
import { isStubAuthEnabled } from '@/lib/session';

interface SyncBody {
  readonly events: readonly { readonly client_event_id: string }[];
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isStubAuthEnabled()) return new NextResponse(null, { status: 404 });
  if (!request.headers.get('idempotency-key')) return new NextResponse(null, { status: 400 });
  const { events } = (await request.json()) as SyncBody;
  const data: SyncResult[] = events.map(({ client_event_id }) => ({
    client_event_id,
    result: 'APPLIED',
  }));
  return NextResponse.json({ data });
}
