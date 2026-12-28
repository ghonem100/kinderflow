/** PostgreSQL `time` columns arrive as a Date on 1970-01-01, UTC. */
export const toTimeColumn = (time: string): Date => new Date(`1970-01-01T${time}:00.000Z`);
export const fromTimeColumn = (value: Date): string => value.toISOString().slice(11, 16);
