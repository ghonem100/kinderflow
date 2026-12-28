import { Module } from '@nestjs/common';

import { IamModule } from '../iam/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { ChildAccess } from './application/child-access.ts';
import { ChildService } from './application/child.service.ts';
import { ClassroomChildren } from './application/classroom-children.ts';
import { ConsentService } from './application/consent.service.ts';
import { GuardianService } from './application/guardian.service.ts';
import { MedicalService } from './application/medical.service.ts';
import { PickupAuthorization } from './application/pickup-authorization.ts';
import { PickupNotices } from './application/pickup-notices.ts';
import { PickupService } from './application/pickup.service.ts';
import { Placement } from './application/placement.ts';
import { CareController } from './presentation/care.controller.ts';
import { ChildrenController } from './presentation/children.controller.ts';
import {
  ChildGuardiansController,
  GuardiansController,
} from './presentation/guardians.controller.ts';
import { ChildPickupsController, PickupsController } from './presentation/pickups.controller.ts';

@Module({
  imports: [IamModule, TenancyModule],
  controllers: [
    ChildrenController,
    ChildGuardiansController,
    GuardiansController,
    CareController,
    ChildPickupsController,
    PickupsController,
  ],
  providers: [
    ChildAccess,
    ChildService,
    ClassroomChildren,
    ConsentService,
    GuardianService,
    MedicalService,
    PickupAuthorization,
    PickupService,
    Placement,
  ],
  exports: [ClassroomChildren, PickupAuthorization],
})
export class ChildrenModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({ providers: [PickupNotices] })
export class ChildrenWorkerModule {}
