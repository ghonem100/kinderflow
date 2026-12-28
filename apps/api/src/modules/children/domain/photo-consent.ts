/**
 * When a photo of children may be shown (BR-19). DRAFT, like the consent wording: the
 * lawyer's answer (F2) may change it, and this is the one place to change.
 */
export interface PhotoAnswers {
  /** The child's own photo, and photos inside the nursery. */
  readonly internal: boolean;
  /** Photos that other families in the group see too. */
  readonly group: boolean;
}

/** The profile photo, for staff and for the family. */
export const mayShowChild = ({ internal }: PhotoAnswers): boolean => internal;

/** A classroom photo. An unanswered question is a no, and one no is enough. */
export function mayShowClassroom(children: readonly PhotoAnswers[], toFamilies: boolean): boolean {
  if (toFamilies && children.length > 1) return children.every(({ group }) => group);
  return children.every(({ internal, group }) => internal || group);
}
