/** Requests of §2.12 about messages, held to `@kf/contracts` by dto-parity. */
import { CONVERSATION_KIND, type ConversationKind } from '@kf/contracts';
import { IsIn, IsUUID } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsText } from '../../../shared-kernel/http/validators.ts';

export class ConversationListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[child_id]'?: string;
}

export class ConversationCreateDto {
  @IsUUID()
  readonly child_id!: string;

  @IsIn(CONVERSATION_KIND)
  readonly kind!: ConversationKind;

  @IfPresent()
  @IsUUID()
  readonly person_id?: string;
}

export class MessageCreateDto {
  @IsUUID()
  readonly client_message_id!: string;

  @IsText(4000)
  readonly body!: string;
}

export class ConversationReadDto {
  @IsUUID()
  readonly message_id!: string;
}

export class ConversationEscalateDto {
  @IsUUID()
  readonly incident_id!: string;

  @IsText(500)
  readonly reason!: string;
}
