import {
  JOB_EVENTS_PATTERN,
  type JobChangedMessage,
  jobChangedMessageSchema,
  jobEventsChannel,
} from '@ai-designer/contracts';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { Subject } from 'rxjs';

import { AppConfig } from '../config/app-config.js';
import { closeRedisClient, createRedisClient, REDIS } from '../redis/redis.module.js';

/**
 * Live job changes (ADR-089). The worker publishes "job X changed" on a Redis channel per
 * organization after each committed change (status, progress, an AI call starting or ending); the
 * API keeps one pattern subscription and fans the messages out to SSE streams. Messages carry ids
 * only — every stream re-reads the job from Postgres, so the truth stays in the database.
 */
@Injectable()
export class JobEventsBus implements OnModuleDestroy {
  private readonly log = new Logger(JobEventsBus.name);
  private subscriber: Redis | null = null;
  readonly changes = new Subject<JobChangedMessage>();

  constructor(
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Starts the shared subscription on first use. */
  listen(): void {
    if (this.subscriber) return;
    const sub = createRedisClient(this.config.env.REDIS_URL, 'aid-api-job-events');
    this.subscriber = sub;
    sub.on('pmessage', (_pattern: string, _channel: string, raw: string) => {
      try {
        const msg = jobChangedMessageSchema.safeParse(JSON.parse(raw));
        if (msg.success) this.changes.next(msg.data);
      } catch {
        // Not ours; ignore.
      }
    });
    void sub.psubscribe(JOB_EVENTS_PATTERN).catch((err: unknown) => {
      this.log.warn(`job events subscription failed: ${String(err)}`);
    });
  }

  async publish(msg: JobChangedMessage): Promise<void> {
    await this.redis
      .publish(jobEventsChannel(msg.organizationId), JSON.stringify(msg))
      .catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    this.changes.complete();
    if (this.subscriber) await closeRedisClient(this.subscriber);
  }
}
