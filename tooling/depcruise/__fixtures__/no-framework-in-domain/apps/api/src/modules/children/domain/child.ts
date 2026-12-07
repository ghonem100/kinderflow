// VIOLATION: the domain layer imports the Prisma client.
import type { Prisma } from '@prisma/client';

export type ChildRow = Prisma.JsonValue;
