/** Requests of §2.9, held to `@kf/contracts` by dto-parity. */
import {
  INCIDENT_CONTACT_OUTCOME,
  INCIDENT_SEVERITY,
  INCIDENT_STATUS,
  INCIDENT_TYPE,
  type IncidentContactOutcome,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
} from '@kf/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsInstant, IsText } from '../../../shared-kernel/http/validators.ts';

class IncidentChildDto {
  @IsUUID()
  readonly child_id!: string;

  @IsText(2000)
  readonly description!: string;

  @IsOptional()
  @IsText(2000)
  readonly actions_taken?: string | null;
}

export class IncidentCreateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique((child: IncidentChildDto | null) => child?.child_id)
  @ValidateNested({ each: true })
  @Type(() => IncidentChildDto)
  readonly children!: IncidentChildDto[];

  @IsIn(INCIDENT_TYPE)
  readonly type!: IncidentType;

  @IsIn(INCIDENT_SEVERITY)
  readonly severity!: IncidentSeverity;

  @IsInstant()
  readonly occurred_at!: string;
}

export class IncidentUpdateDto {
  @IfPresent()
  @IsIn(INCIDENT_TYPE)
  readonly type?: IncidentType;

  @IfPresent()
  @IsIn(INCIDENT_SEVERITY)
  readonly severity?: IncidentSeverity;

  @IfPresent()
  @IsInstant()
  readonly occurred_at?: string;

  @IfPresent()
  @IsText(2000)
  readonly description?: string;

  @IsOptional()
  @IsText(2000)
  readonly actions_taken?: string | null;
}

export class IncidentContactCreateDto {
  @IsUUID()
  readonly guardian_id!: string;

  @IsIn(INCIDENT_CONTACT_OUTCOME)
  readonly outcome!: IncidentContactOutcome;

  @IsInstant()
  readonly contacted_at!: string;

  @IsOptional()
  @IsText(500)
  readonly note?: string | null;
}

export class IncidentCloseDto {
  @IsText(500)
  readonly note!: string;
}

const FLAG = ['true', 'false'] as const;
type Flag = (typeof FLAG)[number];

export class IncidentListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(INCIDENT_STATUS)
  readonly 'filter[status]'?: IncidentStatus;

  @IfPresent()
  @IsIn(FLAG)
  readonly 'filter[waiting]'?: Flag;

  @IfPresent()
  @IsIn(INCIDENT_SEVERITY)
  readonly 'filter[severity]'?: IncidentSeverity;

  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[child_id]'?: string;

  @IfPresent()
  @IsIn(FLAG)
  readonly 'filter[unacknowledged]'?: Flag;
}
