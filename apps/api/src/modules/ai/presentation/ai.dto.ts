import { IsBoolean, IsIn } from 'class-validator';

import { IfPresent } from '../../../shared-kernel/http/validators.ts';
import type { OutputLanguage } from '../domain/day.ts';

export class AiSettingsUpdateDto {
  @IfPresent()
  @IsBoolean()
  readonly drafting_enabled?: boolean;

  @IfPresent()
  @IsIn(['BOTH', 'AR', 'EN'])
  readonly output_language?: OutputLanguage;
}
