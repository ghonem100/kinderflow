/** §2.9 request schemas. */
import { z } from 'zod';

import { INCIDENT_SEVERITY } from '../enums.js';
import { uuidSchema } from './common.js';

/** It joins `ENUMS` with the table that stores it. */
const type = z.enum(['FALL', 'INJURY', 'BITE', 'ALLERGY', 'ILLNESS', 'BEHAVIOR', 'OTHER']);
/** Spaces alone are not a text. */
const text = (max: number) => z.string().min(1).max(max).regex(/\S/);
const time = z.iso.datetime({ offset: true });
const facts = { type, severity: z.enum(INCIDENT_SEVERITY), occurred_at: time };

export const incidentCreateRequestSchema = z.object({
  children: z
    .array(
      z.object({
        child_id: uuidSchema,
        description: text(2000),
        actions_taken: text(2000).nullable().optional(),
      }),
    )
    .min(1)
    .max(20)
    .refine(
      (children) => new Set(children.map(({ child_id: id }) => id)).size === children.length,
      'must name each child once',
    ),
  ...facts,
});
export type IncidentCreateRequestInput = z.infer<typeof incidentCreateRequestSchema>;

export const incidentUpdateRequestSchema = z
  .object({ ...facts, description: text(2000), actions_taken: text(2000).nullable() })
  .partial();
export type IncidentUpdateRequestInput = z.infer<typeof incidentUpdateRequestSchema>;

export const incidentContactCreateRequestSchema = z.object({
  guardian_id: uuidSchema,
  outcome: z.enum(['REACHED', 'MISSED']),
  contacted_at: time,
  note: text(500).nullable().optional(),
});
export type IncidentContactCreateRequestInput = z.infer<typeof incidentContactCreateRequestSchema>;

export const incidentCloseRequestSchema = z.object({ note: text(500) });
export type IncidentCloseRequestInput = z.infer<typeof incidentCloseRequestSchema>;
