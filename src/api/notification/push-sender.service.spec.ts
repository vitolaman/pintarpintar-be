import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { MAX_ATTEMPTS } from '../email/email-delivery-rules';
import { PushOutbox } from './entities/push-outbox.entity';
import {
  buildFcmDataPayload,
  PushMessagingClient,
  PushSenderService,
} from './push-sender.service';
import { PushSettings } from './push-settings';

function makeConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

function samplePush(overrides: Partial<PushOutbox> = {}): PushOutbox {
  return {
    id: 'push-1',
    userId: '11111111-1111-4111-8111-111111111111',
    kind: 'certificate_issued',
    dedupeKey: 'cert:1',
    title: 'Sertifikat kamu sudah terbit',
    body: 'Sertifikat kamu siap dibuka.',
    deepLinkPath: '/profile?tab=sertifikat',
    data: {
      type: 'certificate_issued',
      deep_link_path: '/profile?tab=sertifikat',
      notification_id: '22222222-2222-4222-8222-222222222222',
      ref_type: 'certificate',
    },
    status: 'claimed',
    attempts: 0,
    nextAttemptAt: new Date(),
    claimedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('PushSettings', () => {
  it('reports missing variable names without leaking values', () => {
    const settings = new PushSettings(
      makeConfig({ FIREBASE_PROJECT_ID: 'demo-project' }),
    );
    expect(settings.missing()).toEqual([
      'FIREBASE_CLIENT_EMAIL',
      'FIREBASE_PRIVATE_KEY',
    ]);
    expect(settings.serviceAccount()).toBeNull();
  });

  it('normalizes escaped newlines in split FIREBASE_PRIVATE_KEY', () => {
    const settings = new PushSettings(
      makeConfig({
        FIREBASE_PROJECT_ID: 'demo-project',
        FIREBASE_CLIENT_EMAIL: 'svc@demo-project.iam.gserviceaccount.com',
        FIREBASE_PRIVATE_KEY: '-----BEGIN KEY-----\\nabc\\n-----END KEY-----',
      }),
    );
    expect(settings.missing()).toEqual([]);
    expect(settings.serviceAccount()).toEqual({
      projectId: 'demo-project',
      clientEmail: 'svc@demo-project.iam.gserviceaccount.com',
      privateKey: '-----BEGIN KEY-----\nabc\n-----END KEY-----',
    });
  });

  it('parses valid FIREBASE_SERVICE_ACCOUNT_JSON and flags malformed JSON', () => {
    const valid = new PushSettings(
      makeConfig({
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
          project_id: 'demo-project',
          client_email: 'svc@demo.iam.gserviceaccount.com',
          private_key: 'line1\\nline2',
        }),
      }),
    );
    expect(valid.missing()).toEqual([]);
    expect(valid.serviceAccount()?.privateKey).toBe('line1\nline2');

    const invalid = new PushSettings(
      makeConfig({ FIREBASE_SERVICE_ACCOUNT_JSON: '{not-json' }),
    );
    expect(invalid.missing()).toEqual(['FIREBASE_SERVICE_ACCOUNT_JSON']);
    expect(invalid.serviceAccount()).toBeNull();
  });
});

describe('PushSenderService', () => {
  function mockHarness(
    pushes: PushOutbox[],
    tokenRows: Array<{ id: string; token: string }>,
    activeUser = true,
  ) {
    const outboxUpdate = jest.fn();
    const expiredUpdate = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    const txManager = {
      createQueryBuilder: jest.fn(() => expiredUpdate),
      query: jest.fn().mockResolvedValue(pushes.map((p) => ({ id: p.id }))),
      update: jest.fn(),
      findBy: jest.fn().mockResolvedValue(pushes),
    };
    const dataSource = {
      transaction: jest.fn((fn) => fn(txManager)),
      query: jest.fn((sql: string) => {
        if (sql.includes('FROM users')) {
          return Promise.resolve(activeUser ? [{ id: 'u1' }] : []);
        }
        if (sql.includes('FROM user_push_tokens')) {
          return Promise.resolve(tokenRows);
        }
        return Promise.resolve([]);
      }),
      getRepository: jest.fn(() => ({ update: outboxUpdate })),
    } as unknown as DataSource & { query: jest.Mock };

    return { dataSource, outboxUpdate };
  }

  it('degrades gracefully when FCM env vars are unset and warns once', async () => {
    const { dataSource } = mockHarness([], []);
    const settings = new PushSettings(makeConfig({}));
    const service = new PushSenderService(dataSource, settings);
    const warnSpy = jest
      .spyOn(
        (service as unknown as { logger: { warn: jest.Mock } }).logger,
        'warn',
      )
      .mockImplementation();

    const first = await service.sendBatch();
    const second = await service.sendBatch();

    expect(first).toEqual({ sent: 0, retried: 0, failed: 0, discarded: 0 });
    expect(second).toEqual({ sent: 0, retried: 0, failed: 0, discarded: 0 });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('sends multicast FCM message and prunes unregistered tokens while marking sent', async () => {
    const push = samplePush();
    const { dataSource, outboxUpdate } = mockHarness(push ? [push] : [], [
      { id: 'tok-valid', token: 'token-good' },
      { id: 'tok-dead', token: 'token-expired' },
    ]);
    const messaging: PushMessagingClient = {
      sendEachForMulticast: jest.fn().mockResolvedValue({
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true, messageId: 'm1' },
          {
            success: false,
            error: {
              code: 'messaging/registration-token-not-registered',
              message: 'Requested entity was not found.',
            },
          },
        ],
      }),
    };

    const service = new PushSenderService(
      dataSource,
      new PushSettings(makeConfig({})),
      messaging,
    );
    const result = await service.sendBatch();

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0, discarded: 0 });
    expect(messaging.sendEachForMulticast).toHaveBeenCalledWith(
      expect.objectContaining({
        tokens: ['token-good', 'token-expired'],
        notification: { title: push.title, body: push.body },
        data: buildFcmDataPayload(push),
      }),
    );
    expect(dataSource.query).toHaveBeenCalledWith(
      'DELETE FROM user_push_tokens WHERE id = ANY($1::uuid[])',
      [['tok-dead']],
    );
    expect(outboxUpdate).toHaveBeenCalledWith(
      { id: push.id },
      { status: 'sent', lastError: null },
    );
  });

  it('discards outbox row when all user tokens are invalid or none exist', async () => {
    const push = samplePush();
    const { dataSource, outboxUpdate } = mockHarness(
      [push],
      [{ id: 'tok-invalid', token: 'bad-token' }],
    );
    const messaging: PushMessagingClient = {
      sendEachForMulticast: jest.fn().mockResolvedValue({
        successCount: 0,
        failureCount: 1,
        responses: [
          {
            success: false,
            error: {
              code: 'messaging/invalid-registration-token',
              message: 'Invalid token',
            },
          },
        ],
      }),
    };

    const service = new PushSenderService(
      dataSource,
      new PushSettings(makeConfig({})),
      messaging,
    );
    const result = await service.sendBatch();

    expect(result).toEqual({ sent: 0, retried: 0, failed: 0, discarded: 1 });
    expect(outboxUpdate).toHaveBeenCalledWith(
      { id: push.id },
      { status: 'discarded', lastError: 'All push tokens unregistered' },
    );
  });

  it('retries transient FCM failures with backoff and marks failed on final attempt', async () => {
    const messaging: PushMessagingClient = {
      sendEachForMulticast: jest.fn().mockRejectedValue({
        code: 'messaging/internal-error',
        message: 'FCM temporarily unavailable',
      }),
    };

    const retryHarness = mockHarness(
      [samplePush({ attempts: 0 })],
      [{ id: 'tok-1', token: 'token-1' }],
    );
    const retryService = new PushSenderService(
      retryHarness.dataSource,
      new PushSettings(makeConfig({})),
      messaging,
    );
    const retryResult = await retryService.sendBatch();
    expect(retryResult.retried).toBe(1);
    expect(retryHarness.outboxUpdate).toHaveBeenCalledWith(
      { id: 'push-1' },
      expect.objectContaining({ status: 'pending', attempts: 1 }),
    );

    const finalHarness = mockHarness(
      [samplePush({ attempts: MAX_ATTEMPTS - 1 })],
      [{ id: 'tok-1', token: 'token-1' }],
    );
    const finalService = new PushSenderService(
      finalHarness.dataSource,
      new PushSettings(makeConfig({})),
      messaging,
    );
    const finalResult = await finalService.sendBatch();
    expect(finalResult.failed).toBe(1);
    expect(finalHarness.outboxUpdate).toHaveBeenCalledWith(
      { id: 'push-1' },
      expect.objectContaining({ status: 'failed', attempts: MAX_ATTEMPTS }),
    );
  });

  it('discards queued pushes when user has no registered tokens', async () => {
    const push = samplePush();
    const { dataSource, outboxUpdate } = mockHarness([push], []);
    const messaging: PushMessagingClient = {
      sendEachForMulticast: jest.fn(),
    };
    const service = new PushSenderService(
      dataSource,
      new PushSettings(makeConfig({})),
      messaging,
    );

    const result = await service.sendBatch();
    expect(result.discarded).toBe(1);
    expect(messaging.sendEachForMulticast).not.toHaveBeenCalled();
    expect(outboxUpdate).toHaveBeenCalledWith(
      { id: push.id },
      { status: 'discarded', lastError: 'No registered push tokens' },
    );
  });
});
