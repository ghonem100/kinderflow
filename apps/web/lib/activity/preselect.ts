/** Hands a child from the roster to the log page. Not in the address: a stored page has no query. */
let next: string | null = null;

export function logFor(childId: string): void {
  next = childId;
}

/** Reading it does not clear it: React may render the page twice before it shows. */
export const preselected = (): string | null => next;

export function clearPreselected(): void {
  next = null;
}
