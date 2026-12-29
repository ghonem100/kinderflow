/** Public surface of AIServices (SAD §3.2 rule 1). */
export { AiModule, AiWorkerModule } from './ai.module.ts';
export { DayWriter, type AiState, type Writing, type Written } from './application/day-writer.ts';
export type { Reservation } from './application/ai-quota.ts';
export type { Day, DayEvent, DayText } from './domain/day.ts';
