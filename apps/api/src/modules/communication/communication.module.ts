import { Module } from '@nestjs/common';

import { ChildContactsModule, ChildrenModule } from '../children/index.ts';
import { BranchLeadsModule, IamModule } from '../iam/index.ts';
import { MediaModule } from '../media/index.ts';
import { AnnouncementNotices } from './application/announcement-notices.ts';
import { AnnouncementsService } from './application/announcements.service.ts';
import { AttendanceNotices } from './application/attendance-notices.ts';
import { BillingNotices } from './application/billing-notices.ts';
import { ConversationAccess } from './application/conversation-access.ts';
import { ConversationsService } from './application/conversations.service.ts';
import { NotificationChannels } from './application/channels.ts';
import { EmailChannel } from './application/email-channel.ts';
import { IncidentNotices } from './application/incident-notices.ts';
import { IncidentPhotos } from './application/incident-photos.ts';
import { IncidentsService } from './application/incidents.service.ts';
import { InboxService } from './application/inbox.service.ts';
import { MessageDelivery } from './application/message-delivery.ts';
import { MessageNotices } from './application/message-notices.ts';
import { MessagesService } from './application/messages.service.ts';
import { NotificationCleanup } from './application/notification-cleanup.ts';
import { NotificationDispatch } from './application/notification-dispatch.ts';
import { NotificationPreferencesService } from './application/notification-preferences.service.ts';
import { Notifier } from './application/notifier.ts';
import { PushChannel } from './application/push-channel.ts';
import { PushSubscriptionsService } from './application/push-subscriptions.service.ts';
import { ReportNotices } from './application/report-notices.ts';
import { SecurityNotices } from './application/security-notices.ts';
import { AnnouncementsController } from './presentation/announcements.controller.ts';
import { ConversationsController } from './presentation/conversations.controller.ts';
import { IncidentsController } from './presentation/incidents.controller.ts';
import { NotificationPreferencesController } from './presentation/notification-preferences.controller.ts';
import { NotificationsController } from './presentation/notifications.controller.ts';
import { PushSubscriptionsController } from './presentation/push-subscriptions.controller.ts';

@Module({
  imports: [BranchLeadsModule, ChildrenModule, IamModule, MediaModule],
  controllers: [
    AnnouncementsController,
    ConversationsController,
    IncidentsController,
    NotificationPreferencesController,
    NotificationsController,
    PushSubscriptionsController,
  ],
  providers: [
    AnnouncementsService,
    ConversationAccess,
    ConversationsService,
    InboxService,
    IncidentPhotos,
    IncidentsService,
    MessagesService,
    NotificationPreferencesService,
    PushSubscriptionsService,
  ],
})
export class CommunicationModule {}

/** What the module does when an event arrives. Worker process only. */
@Module({
  imports: [BranchLeadsModule, ChildContactsModule],
  providers: [
    AnnouncementNotices,
    AttendanceNotices,
    BillingNotices,
    EmailChannel,
    IncidentNotices,
    MessageDelivery,
    MessageNotices,
    NotificationChannels,
    NotificationCleanup,
    NotificationDispatch,
    Notifier,
    PushChannel,
    ReportNotices,
    SecurityNotices,
  ],
})
export class CommunicationWorkerModule {}
