import type { components } from '@kf/contracts';

type Schemas = components['schemas'];
export type ChildAlert = Schemas['ChildAlert'];
export type LocalizedText = Schemas['LocalizedText'];
export type Direction = Schemas['AttendanceDirection'];
export type SyncState = Schemas['SyncState'];
export type RosterChild = Schemas['SyncChild'];
export type RosterPickup = Schemas['SyncPickup'];
export type RosterToday = Schemas['SyncToday'];
export type RosterBranch = Schemas['SyncBranch'];
export type Presence = RosterToday['state'];
/** The event that is in the way, or that came last. */
export type LastEvent = Schemas['AttendanceConflict'];
export type Receipt = Schemas['AttendanceReceipt'];
