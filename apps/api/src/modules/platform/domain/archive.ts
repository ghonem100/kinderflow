/** What is in the full export of a nursery, and how the file is sealed (KF-S7-PLAT-005). */
import { createCipheriv, randomBytes } from 'node:crypto';

import type { EncryptedField } from '../../../shared-kernel/crypto/field-cipher.ts';

export const KEPT_DAYS = 7;

/**
 * Left out, with the reason, which is in the manifest too. Every other tenant table is in
 * the file, so a new one is in it without anybody thinking of it.
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  mfa_enrollments: 'secrets of accounts',
  outbox_events: 'messages between parts of the application; the records themselves are here',
  push_subscriptions: 'keys of browsers',
  refresh_token_families: 'secrets of sessions',
  tenant_archives: 'keys of these files',
};
/** Columns that would let somebody into an account. */
export const SECRET_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  users: ['password_hash', 'invite_token_hash', 'reset_token_hash'],
};
/** Encrypted in the database with a key that the nursery does not have. */
export const SEALED_COLUMNS: Readonly<
  Record<string, { readonly from: string; readonly to: string; readonly field: EncryptedField }>
> = {
  guardians: {
    from: 'national_id_ciphertext',
    to: 'national_id',
    field: 'guardians.national_id',
  },
  authorized_pickups: {
    from: 'national_id_ciphertext',
    to: 'national_id',
    field: 'authorized_pickups.national_id',
  },
  medical_records: { from: 'notes_ciphertext', to: 'notes', field: 'medical_records.notes' },
};

export interface ArchiveFile {
  readonly name: string;
  readonly rows: number;
  readonly bytes: number;
  readonly sha256: string;
}
export interface ArchiveManifest {
  readonly format: 'kinderflow-tenant-export';
  readonly version: 1;
  readonly tenant: { readonly id: string; readonly slug: string };
  readonly exported_at: string;
  readonly files: readonly ArchiveFile[];
  readonly left_out: Readonly<Record<string, string>>;
}

/** By its checksum, so that a second run cannot replace a file whose key is stored. */
export const archiveKey = (tenantId: string, id: string, checksum: string): string =>
  `tenants/${tenantId}/archives/${id}/${checksum}`;

const MAGIC = 'KFX1';
/** `KFX1`, 12 bytes of IV, the ciphertext, 16 bytes of tag: AES-256-GCM. */
export function seal(plain: Buffer): { readonly sealed: Buffer; readonly key: string } {
  const [key, iv] = [randomBytes(32), randomBytes(12)];
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(MAGIC));
  const body = [cipher.update(plain), cipher.final()];
  return {
    sealed: Buffer.concat([Buffer.from(MAGIC), iv, ...body, cipher.getAuthTag()]),
    key: key.toString('base64url'),
  };
}
