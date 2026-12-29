/** §2.13 request schemas. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

export const EXPORT_KINDS = ['daily_reports'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** That `to` is not before `from`, and at most 92 days in all, is checked by the API. */
export const exportRequestSchema = z.object({
  kind: z.enum(EXPORT_KINDS),
  from: z.iso.date(),
  to: z.iso.date(),
  branch_id: uuidSchema.optional(),
});
export type ExportRequestInput = z.infer<typeof exportRequestSchema>;
