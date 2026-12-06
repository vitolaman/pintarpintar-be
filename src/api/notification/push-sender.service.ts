import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import {
  BatchResponse,
  getMessaging,
  Messaging,
  MulticastMessage,
} from 'firebase-admin/messaging';
import { DataSource, In } from 'typeorm';
import {
  describeFailure,
  nextAttemptDelay,
} from '../email/email-delivery-rules';
import { PushOutbox } from './entities/push-outbox.entity';
import { PushSettings } from './push-settings';

const BATCH_SIZE = 25;
const MULTICAST_CHUNK_SIZE = 500;
const CLAIM_LEASE = "interval '5 minutes'";
const RETENTION = "interval '90 days'";
const FCM_APP_NAME = 'fcm-push';

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export const FIREBASE_MESSAGING_CLIENT = Symbol('FIREBASE_MESSAGING_CLIENT');

export type PushMessagingClient = Pick<Messaging, 'sendEachForMulticast'>;

export interface PushDeliveryResult {
  sent: number;
  retried: number;
  failed: number;
  discarded: number;
}

interface UserTokenRow {
  id: string;
  token: string;
}

/**
 * Delivers queued mobile push notifications via FCM HTTP v1 using its own
 * named Firebase Admin app (`fcm-push`). Operates gracefully when FCM
 * credentials are unset so the API and in-app inbox work immediately.
 */
@Injectable()
export class PushSenderService {
  private readonly logger = new Logger(PushSenderService.name);
  private running = false;
  private warnedUnconfigured = false;
  private messagingClient: PushMessagingClient | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: PushSettings,
    @Optional()
    @Inject(FIREBASE_MESSAGING_CLIENT)
    injectedClient?: PushMessagingClient | null,
  ) {
    this.messagingClient = injectedClient ?? null;
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async sendDuePushes(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.sendBatch();
      if (result.sent || result.failed || result.discarded) {
        this.logger.log(
          `Pushes sent ${result.sent}, retried ${result.retried}, failed ${result.failed}, discarded ${result.discarded}`,
        );
      }
    } catch (error) {
      this.logger.error(`Push delivery failed: ${describeFailure(error)}`);
    } finally {
      this.running = false;
    }
  }

  @Cron('15 3 * * *', { timeZone: 'Asia/Jakarta' })
  async deleteOldPushes(): Promise<void> {
    try {
      const result = await this.dataSource
        .createQueryBuilder()
        .delete()
        .from(PushOutbox)
        .where(
          `status IN ('sent', 'failed', 'discarded') AND created_at < now() - ${RETENTION}`,
        )
        .execute();
      if (result.affected) {
        this.logger.log(`Deleted ${result.affected} old push outbox rows`);
      }
    } catch (error) {
      this.logger.error(`Push cleanup failed: ${describeFailure(error)}`);
    }
  }

  async sendBatch(): Promise<PushDeliveryResult> {
    const result: PushDeliveryResult = {
      sent: 0,
      retried: 0,
      failed: 0,
      discarded: 0,
    };

    const messaging = this.resolveMessagingClient();
    if (!messaging) {
      return result;
    }

    const { pushes, discarded } = await this.claimDue();
    result.discarded = discarded;
    for (const push of pushes) {
      const outcome = await this.deliverOne(push, messaging);
      result[outcome] += 1;
    }
    return result;
  }

  private resolveMessagingClient(): PushMessagingClient | null {
    if (this.messagingClient) return this.messagingClient;

    const missing = this.settings.missing();
    const account = missing.length ? null : this.settings.serviceAccount();
    if (missing.length || !account) {
      if (!this.warnedUnconfigured) {
        const label = missing.length
          ? missing.join(', ')
          : 'FIREBASE_SERVICE_ACCOUNT_JSON';
        this.logger.warn(
          `FCM push is not configured (missing or invalid ${label}); pushes stay queued`,
        );
        this.warnedUnconfigured = true;
      }
      return null;
    }

    const app =
      getApps().find((existing) => existing.name === FCM_APP_NAME) ??
      initializeApp({ credential: cert(account) }, FCM_APP_NAME);
    this.messagingClient = getMessaging(app);
    return this.messagingClient;
  }

  private async claimDue(): Promise<{
    pushes: PushOutbox[];
    discarded: number;
  }> {
    return this.dataSource.transaction(async (manager) => {
      const stale = await manager
        .createQueryBuilder()
        .update(PushOutbox)
        .set({ status: 'discarded', lastError: 'Expired before delivery' })
        .where("status IN ('pending', 'claimed') AND expires_at <= now()")
        .execute();

      const due: Array<{ id: string }> = await manager.query(
        `SELECT id FROM push_outbox
         WHERE status IN ('pending', 'claimed')
           AND next_attempt_at <= now()
           AND expires_at > now()
         ORDER BY next_attempt_at, created_at, id
         LIMIT ${BATCH_SIZE}
         FOR UPDATE SKIP LOCKED`,
      );
      const ids = due.map((row) => row.id);
      if (ids.length) {
        await manager.update(
          PushOutbox,
          { id: In(ids) },
          {
            status: 'claimed',
            claimedAt: () => 'now()',
            nextAttemptAt: () => `now() + ${CLAIM_LEASE}`,
          },
        );
      }

      const pushes = ids.length
        ? await manager.findBy(PushOutbox, { id: In(ids) })
        : [];
      return { pushes, discarded: stale.affected ?? 0 };
    });
  }

  private async deliverOne(
    push: PushOutbox,
    messaging: PushMessagingClient,
  ): Promise<keyof PushDeliveryResult> {
    const activeUser: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [push.userId],
    );
    if (!activeUser.length) {
      await this.markTerminal(push.id, 'discarded', 'User account inactive');
      return 'discarded';
    }

    const tokens: UserTokenRow[] = await this.dataSource.query(
      `SELECT id, token
       FROM user_push_tokens
       WHERE user_id = $1
       ORDER BY last_seen_at DESC`,
      [push.userId],
    );
    if (!tokens.length) {
      await this.markTerminal(
        push.id,
        'discarded',
        'No registered push tokens',
      );
      return 'discarded';
    }

    const data = buildFcmDataPayload(push);
    let successCount = 0;
    const invalidTokenIds: string[] = [];
    const transientErrors: string[] = [];

    for (let start = 0; start < tokens.length; start += MULTICAST_CHUNK_SIZE) {
      const chunk = tokens.slice(start, start + MULTICAST_CHUNK_SIZE);
      const message: MulticastMessage = {
        tokens: chunk.map((row) => row.token),
        notification: {
          title: push.title,
          body: push.body,
        },
        data,
        android: { priority: 'high' },
        apns: { payload: { aps: { sound: 'default' } } },
      };

      let batch: BatchResponse;
      try {
        batch = await messaging.sendEachForMulticast(message);
      } catch (error) {
        transientErrors.push(sanitizeFcmError(error));
        continue;
      }

      successCount += batch.successCount;
      batch.responses.forEach((response, index) => {
        if (response.success) return;
        const code = response.error?.code;
        if (code && INVALID_TOKEN_CODES.has(code)) {
          invalidTokenIds.push(chunk[index].id);
        } else {
          transientErrors.push(sanitizeFcmError(response.error));
        }
      });
    }

    if (invalidTokenIds.length) {
      await this.dataSource.query(
        'DELETE FROM user_push_tokens WHERE id = ANY($1::uuid[])',
        [invalidTokenIds],
      );
    }

    if (successCount > 0) {
      await this.markTerminal(push.id, 'sent', null);
      return 'sent';
    }

    if (!transientErrors.length && invalidTokenIds.length === tokens.length) {
      await this.markTerminal(
        push.id,
        'discarded',
        'All push tokens unregistered',
      );
      return 'discarded';
    }

    const attempts = push.attempts + 1;
    const delay = nextAttemptDelay(attempts);
    const lastError = (transientErrors[0] ?? 'FCM delivery failed').slice(
      0,
      500,
    );

    if (delay !== null) {
      await this.dataSource.getRepository(PushOutbox).update(
        { id: push.id },
        {
          status: 'pending',
          attempts,
          nextAttemptAt: new Date(Date.now() + delay),
          lastError,
        },
      );
      return 'retried';
    }

    await this.dataSource.getRepository(PushOutbox).update(
      { id: push.id },
      {
        status: 'failed',
        attempts,
        lastError,
      },
    );
    return 'failed';
  }

  private async markTerminal(
    id: string,
    status: 'sent' | 'discarded',
    lastError: string | null,
  ): Promise<void> {
    await this.dataSource
      .getRepository(PushOutbox)
      .update({ id }, { status, lastError });
  }
}

export function buildFcmDataPayload(push: PushOutbox): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(push.data ?? {})) {
    if (value !== undefined && value !== null) {
      result[key] = String(value);
    }
  }
  result.type = result.type || push.kind;
  result.deep_link_path = result.deep_link_path || push.deepLinkPath;
  return result;
}

function sanitizeFcmError(error: unknown): string {
  const err = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof err.code === 'string' ? err.code : '';
  const message = String(err.message ?? error ?? 'unknown FCM error')
    .split('\n')[0]
    .trim();
  const formatted = code ? `${code}: ${message}` : message;
  return formatted.slice(0, 500);
}
