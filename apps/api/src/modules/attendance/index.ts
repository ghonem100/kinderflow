/** Public surface of Attendance (SAD §3.2 rule 1). */
export { AttendanceModule, AttendanceWorkerModule } from './attendance.module.ts';
export { PresenceService } from './application/presence.service.ts';
export { ChildDays, type ChildDay } from './application/child-days.ts';
export { AttendanceFacts } from './application/attendance-facts.ts';
