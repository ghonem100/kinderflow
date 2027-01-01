/**
 * Field-level encryption (SAD §5.3; FL-05, FL-06): AES-256-GCM.
 *
 *   v1.<key id>.<iv>.<ciphertext and tag>
 *
 * The tenant and the column are authenticated with it, so a value that is copied to
 * another tenant's row or to another column does not decrypt.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { Global, Inject, Injectable, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { getTenantStore } from '../tenancy/tenant-context.ts';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export type EncryptedField =
  | 'guardians.national_id'
  | 'authorized_pickups.national_id'
  | 'medical_records.notes'
  | 'mfa_enrollments.secret'
  | 'tenant_archives.key';

@Injectable()
export class FieldCipher {
  private readonly keys: ReadonlyMap<string, Buffer>;
  private readonly current: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    // Fixed, so that a developer's data survives a restart. It protects nothing, and
    // the config refuses to deploy without a real key.
    const keys = config.fieldKeys?.map(({ id, key }) => [id, Buffer.from(key, 'base64')] as const);
    this.keys = new Map(
      keys ?? [['dev', createHash('sha256').update('kinderflow development').digest()]],
    );
    this.current = this.keys.keys().next().value!;
  }

  /** Inside a unit of work. */
  encrypt(field: EncryptedField, value: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keys.get(this.current)!, iv);
    cipher.setAAD(context(field));
    const sealed = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return ['v1', this.current, iv.toString('base64url'), sealed.toString('base64url')].join('.');
  }

  /** Whether the first key closed it. `rewrite-field-keys.ts` does that for the others. */
  isCurrent(value: string): boolean {
    return value.startsWith(`v1.${this.current}.`);
  }

  /** Inside a unit of work of the tenant that owns the value. */
  decrypt(field: EncryptedField, value: string): string {
    const [version, id, iv, sealed] = value.split('.');
    const key = this.keys.get(id ?? '');
    if (version !== 'v1' || !key || !iv || !sealed)
      throw new Error(`${field}: encrypted with a key this process does not have`);
    const bytes = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(context(field));
    decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
    return Buffer.concat([
      decipher.update(bytes.subarray(0, -TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  }
}

const context = (field: EncryptedField): Buffer =>
  Buffer.from(`${getTenantStore()?.tenantId}|${field}`);

@Global()
@Module({ providers: [FieldCipher], exports: [FieldCipher] })
export class CryptoModule {}
