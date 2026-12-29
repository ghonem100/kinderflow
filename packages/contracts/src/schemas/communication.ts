/** §2.12 request schemas. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

export const notificationMarkReadRequestSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(100),
});
export type NotificationMarkReadRequestInput = z.infer<typeof notificationMarkReadRequestSchema>;
