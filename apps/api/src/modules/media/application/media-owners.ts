/**
 * What a file can belong to (Domain Part 4.2: polymorphic owner). The module that knows
 * the owner registers a policy; this module knows none of them.
 */
import { Injectable } from '@nestjs/common';
import type { PermissionCode } from '@kf/contracts';

import type { Access } from '../../../shared-kernel/auth/access.ts';

export interface OwnedFile {
  readonly id: string;
  readonly ownerId: string;
  /** Who is in the picture. */
  readonly childIds: readonly string[];
}

export interface Sight {
  /** Null for what belongs to the whole nursery. */
  readonly branchId: string | null;
  /** Those of the children in the picture whom the caller may know about. */
  readonly childIds: readonly string[];
  /** BR-19, decided anew for every link. */
  readonly consented: boolean;
}

export interface MediaOwnerPolicy {
  /** The permission to add such a file (DISC-034), and to see one. */
  readonly create: PermissionCode;
  readonly read: PermissionCode;
  /** Whether a PDF is taken too. */
  readonly pdf?: boolean;
  /** The request names the children in the picture. */
  readonly depictsChildren?: boolean;
  /** In use from the start: no other record has to point to it. */
  readonly standalone?: boolean;
  /** Inside a unit of work. Throws when the caller may not add this. */
  mayAdd(
    access: Access,
    ownerId: string,
    childIds: readonly string[],
  ): Promise<Pick<Sight, 'branchId'>>;
  /** Inside a unit of work. Null, or a 404 of its own, when it is out of the caller's reach. */
  sight(access: Access, file: OwnedFile): Promise<Sight | null>;
  /**
   * Inside a unit of work. For a caller who reaches a classroom and not the whole branch:
   * throws when they may not delete this file of their own. Without it, none of them may.
   */
  mayRemoveOwn?(access: Access, ownerId: string): Promise<void>;
  /** Inside a unit of work: the file is gone, so nothing may point to it. */
  removed(mediaId: string): Promise<void>;
}

@Injectable()
export class MediaOwners {
  private readonly policies = new Map<string, MediaOwnerPolicy>();

  /** Call it from a constructor or `onModuleInit`. */
  register(type: string, policy: MediaOwnerPolicy): void {
    if (this.policies.has(type)) throw new Error(`media owner type ${type} is registered twice`);
    this.policies.set(type, policy);
  }

  of(type: string): MediaOwnerPolicy {
    const policy = this.policies.get(type);
    if (!policy) throw new Error(`media owner type ${type} is not registered`);
    return policy;
  }
}
