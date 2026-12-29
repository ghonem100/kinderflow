/** Guided data import (KF-S8-PLAT-001). Each mirrors its YAML component. */
import { z } from 'zod';

/** The largest workbook, before base64. */
export const MAX_WORKBOOK_BYTES = 2_000_000;
/** Children in one workbook. */
export const MAX_IMPORT_ROWS = 1_000;

const workbook = z
  .string()
  .min(1)
  .max(2_800_000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);

export const childImportRequestSchema = z.object({
  file: workbook,
  confirm: z.boolean().optional(),
});
export type ChildImportRequestInput = z.infer<typeof childImportRequestSchema>;

export const importCheckRequestSchema = z.object({ file: workbook });
export type ImportCheckRequestInput = z.infer<typeof importCheckRequestSchema>;
