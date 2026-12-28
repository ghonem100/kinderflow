import { IsOptional, IsUUID, Matches } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';

const TIME = String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z`;

export class AuditLogQueryDto extends PageQueryDto {
  @IsOptional()
  @Matches(/^[a-z][a-z_]{0,62}$/)
  readonly 'filter[entity_type]'?: string;

  @IsOptional()
  @IsUUID()
  readonly 'filter[actor_id]'?: string;

  @IsOptional()
  @Matches(new RegExp(`^${TIME}/${TIME}$`))
  readonly 'filter[range]'?: string;
}
