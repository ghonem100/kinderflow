/** The workbook of a request, as families and plans. */
import { MAX_WORKBOOK_BYTES } from '@kf/contracts';

import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { BadWorkbookError, openWorkbook } from '../../../shared-kernel/files/workbook.ts';
import { readWorkbook, type ReadWorkbook } from '../domain/read.ts';

const refused = (code: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', { errors: [{ pointer: '/file', code, message }] });

export function contentsOf(file: Buffer): ReadWorkbook {
  if (file.length > MAX_WORKBOOK_BYTES)
    throw refused('fileTooLarge', `a workbook has at most ${MAX_WORKBOOK_BYTES} bytes`);
  try {
    return readWorkbook(openWorkbook(file));
  } catch (error) {
    if (error instanceof BadWorkbookError)
      throw refused('notAWorkbook', 'this is not an .xlsx file, or it is damaged or locked');
    throw error;
  }
}
