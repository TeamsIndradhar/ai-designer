import { Injectable } from '@nestjs/common';

/** Port to the identity module, which knows the accounts (ADR-133). */
export interface PlatformAdminDirectory {
  /** An active account with a confirmed email address that is named as an operator. */
  isPlatformAdmin(userId: string): Promise<boolean>;
}

/** Until the identity module registers itself nobody is an operator (fail closed). */
@Injectable()
export class PlatformAdminRegistry {
  private directory: PlatformAdminDirectory | null = null;

  register(directory: PlatformAdminDirectory): void {
    this.directory = directory;
  }

  async isPlatformAdmin(userId: string): Promise<boolean> {
    return this.directory ? this.directory.isPlatformAdmin(userId) : false;
  }
}
