/**
 * Keeps a name from reordering the words around it when it is written in the other
 * direction, such as an Arabic name before an English date. For plain strings; in
 * JSX use `<bdi>`.
 */
export const isolate = (text: string): string => `\u2068${text}\u2069`;
