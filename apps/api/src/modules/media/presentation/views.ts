import type { components, MediaOwnerType } from '@kf/contracts';

import type { MediaAsset } from '../../../generated/prisma/client.ts';
import type { SeenFile, Upload } from '../application/media.service.ts';

type Schemas = components['schemas'];

export const fileView = (row: MediaAsset): Schemas['MediaFile'] => ({
  id: row.id,
  status: row.status,
  filename: row.filename,
  mime: row.mime,
  size_bytes: row.sizeBytes,
});

export const assetView = ({ row, childIds, links }: SeenFile): Schemas['MediaAsset'] => ({
  ...fileView(row),
  owner_type: row.ownerType as MediaOwnerType,
  owner_id: row.ownerId,
  child_ids: [...childIds],
  links: links && {
    url: links.file.url,
    thumb_url: links.thumb?.url ?? null,
    expires_at: links.file.expiresAt.toISOString(),
  },
  created_at: row.createdAt.toISOString(),
});

export const uploadView = ({ id, link }: Upload): Schemas['MediaUpload'] => ({
  id,
  upload: {
    url: link.url,
    method: 'PUT',
    headers: link.headers,
    expires_at: link.expiresAt.toISOString(),
  },
});
