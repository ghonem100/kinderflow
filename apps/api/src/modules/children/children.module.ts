import { Module } from '@nestjs/common';

import { IamModule } from '../iam/index.ts';
import { MediaModule } from '../media/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { ChildAccess } from './application/child-access.ts';
import { ChildContactList } from './application/child-contacts.ts';
import { ChildMedia } from './application/child-media.ts';
import { ChildService } from './application/child.service.ts';
import { ClassroomChildren } from './application/classroom-children.ts';
import { ConsentService } from './application/consent.service.ts';
import { DocumentService } from './application/document.service.ts';
import { FamilyRecords } from './application/family-records.ts';
import { GateLists } from './application/gate-lists.ts';
import { GuardianService } from './application/guardian.service.ts';
import { MedicalService } from './application/medical.service.ts';
import { PhotoConsent } from './application/photo-consent.ts';
import { PickupAuthorization } from './application/pickup-authorization.ts';
import { PickupNames } from './application/pickup-names.ts';
import { PickupNotices } from './application/pickup-notices.ts';
import { PickupService } from './application/pickup.service.ts';
import { Placement } from './application/placement.ts';
import { CareController } from './presentation/care.controller.ts';
import { ChildrenController } from './presentation/children.controller.ts';
import {
  ChildGuardiansController,
  GuardiansController,
} from './presentation/guardians.controller.ts';
import { DocumentsController } from './presentation/documents.controller.ts';
import { ChildPickupsController, PickupsController } from './presentation/pickups.controller.ts';

@Module({
  imports: [IamModule, MediaModule, TenancyModule],
  controllers: [
    ChildrenController,
    ChildGuardiansController,
    GuardiansController,
    CareController,
    ChildPickupsController,
    PickupsController,
    DocumentsController,
  ],
  providers: [
    ChildAccess,
    ChildMedia,
    ChildService,
    ClassroomChildren,
    ConsentService,
    DocumentService,
    FamilyRecords,
    GateLists,
    GuardianService,
    MedicalService,
    PhotoConsent,
    PickupAuthorization,
    PickupService,
    Placement,
  ],
  exports: [
    ChildAccess,
    ChildService,
    ClassroomChildren,
    FamilyRecords,
    GateLists,
    PhotoConsent,
    PickupAuthorization,
  ],
})
export class ChildrenModule {}

/** For the notices of other modules. Needs nothing but the database. */
@Module({
  providers: [ChildContactList, PickupNames],
  exports: [ChildContactList, PickupNames],
})
export class ChildContactsModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({ imports: [ChildContactsModule], providers: [PickupNotices] })
export class ChildrenWorkerModule {}
