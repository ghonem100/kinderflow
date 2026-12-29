/** §2.14 request schemas. */
import { z } from 'zod';

export const aiSettingsUpdateRequestSchema = z.object({
  drafting_enabled: z.boolean().optional(),
  output_language: z.enum(['BOTH', 'AR', 'EN']).optional(),
});
export type AiSettingsUpdateRequestInput = z.infer<typeof aiSettingsUpdateRequestSchema>;
