/** National ids: encrypted, with the last four characters beside them (FL-06). */
import type { EncryptedField, FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';

export interface NationalIdColumns {
  readonly nationalIdCiphertext: string | null;
  readonly nationalIdLast4: string | null;
}

/** The columns to write. Nothing when the request does not mention it. */
export function nationalIdColumns(
  cipher: FieldCipher,
  field: EncryptedField,
  value: string | null | undefined,
): NationalIdColumns | Record<string, never> {
  if (value === undefined) return {};
  return {
    nationalIdCiphertext: value === null ? null : cipher.encrypt(field, value),
    nationalIdLast4: value === null ? null : value.slice(-4),
  };
}

export const masked = ({ nationalIdLast4 }: Pick<NationalIdColumns, 'nationalIdLast4'>) =>
  nationalIdLast4 === null ? null : `••••${nationalIdLast4}`;
