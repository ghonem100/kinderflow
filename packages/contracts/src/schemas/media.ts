/** §2.10 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

/** What a file can belong to. `owner_id` is a child for the first three, then a classroom, an activity, an incident and a person. */
export const MEDIA_OWNER_TYPES = [
  'child_photo',
  'pickup_photo',
  'child_document',
  'classroom_photo',
  'activity_entry',
  'incident',
  // Made by the server, never uploaded. Its owner is the person who asked.
  'report_export',
] as const;
export type MediaOwnerType = (typeof MEDIA_OWNER_TYPES)[number];

/**
 * Which types and sizes go with which owner is checked by the API: JPEG, PNG and WebP
 * up to 10 MB, and for a document also PDF up to 20 MB.
 */
export const mediaUploadRequestSchema = z.object({
  filename: z.string().min(1).max(255),
  mime: z.string().min(1).max(100),
  size: z.int().min(1),
  owner_type: z.enum(MEDIA_OWNER_TYPES),
  owner_id: uuidSchema,
  child_ids: z.array(uuidSchema).min(1).max(60).optional(),
});
export type MediaUploadRequestInput = z.infer<typeof mediaUploadRequestSchema>;
