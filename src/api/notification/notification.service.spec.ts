import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Repository } from 'typeorm';
import {
  ListNotificationsQueryDto,
  RegisterPushTokenDto,
  UnregisterPushTokenDto,
} from './dto/notification.dto';
import { Notification } from './entities/notification.entity';
import { UserPushToken } from './entities/user-push-token.entity';
import { COMPANION_NOTIFICATION_TYPES } from './notification-fanout';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let notifications: jest.Mocked<Partial<Repository<Notification>>>;
  let pushTokens: jest.Mocked<Partial<Repository<UserPushToken>>>;
  let service: NotificationService;

  const userId = '11111111-1111-4111-8111-111111111111';
  const notifId = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    notifications = {
      query: jest.fn(),
    };
    pushTokens = {
      query: jest.fn(),
      delete: jest.fn(),
    };
    service = new NotificationService(
      notifications as Repository<Notification>,
      pushTokens as Repository<UserPushToken>,
    );
  });

  it('upserts a push token and reassigns user_id on conflict', async () => {
    const updatedAt = new Date('2026-12-06T07:00:00.000Z');
    pushTokens.query!.mockResolvedValue([
      { id: 'tok-1', platform: 'android', updated_at: updatedAt },
    ]);

    const result = await service.registerPushToken(userId, {
      token: 'fcm:token:123',
      platform: 'android',
      device_id: 'dev-1',
      app_id: 'id.pintarpintar.app',
    });

    const [sql, params] = pushTokens.query!.mock.calls[0];
    expect(sql).toContain('ON CONFLICT (token) DO UPDATE');
    expect(sql).toContain('user_id = EXCLUDED.user_id');
    expect(params).toEqual([
      userId,
      'fcm:token:123',
      'android',
      'dev-1',
      'id.pintarpintar.app',
    ]);
    expect(result).toEqual({
      data: {
        id: 'tok-1',
        platform: 'android',
        updated_at: '2026-12-06T07:00:00.000Z',
      },
      responseMessage: 'Push token registered successfully',
    });
  });

  it('unregisters a push token scoped strictly to the caller', async () => {
    pushTokens.delete!.mockResolvedValue({ affected: 0, raw: [] });

    await expect(
      service.unregisterPushToken(userId, 'fcm:token:123'),
    ).resolves.toBeUndefined();
    expect(pushTokens.delete).toHaveBeenCalledWith({
      userId,
      token: 'fcm:token:123',
    });
  });

  it('lists paginated companion-safe notifications and includes unread_count', async () => {
    notifications
      .query!.mockResolvedValueOnce([{ total: 25, unread_count: 4 }])
      .mockResolvedValueOnce([
        {
          id: notifId,
          type: 'certificate_issued',
          title: 'Sertifikat kamu sudah terbit',
          body: 'Lihat sertifikat kamu.',
          deep_link_path: '/profile?tab=sertifikat',
          ref_type: 'certificate',
          ref_id: null,
          is_read: false,
          created_at: new Date('2026-12-06T07:00:00.000Z'),
        },
      ]);

    const result = await service.listNotifications(userId, {
      page: 2,
      limit: 10,
      unread_only: false,
    });

    expect(notifications.query!.mock.calls[0][1]).toEqual([
      userId,
      [...COMPANION_NOTIFICATION_TYPES],
    ]);
    expect(notifications.query!.mock.calls[1][0]).toContain(
      'ORDER BY created_at DESC, id DESC',
    );
    expect(notifications.query!.mock.calls[1][1]).toEqual([
      userId,
      [...COMPANION_NOTIFICATION_TYPES],
      10,
      10,
    ]);
    expect(result.meta).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      total_page: 3,
      unread_count: 4,
    });
    expect(result.data[0]).toMatchObject({
      id: notifId,
      deep_link_path: '/profile?tab=sertifikat',
      is_read: false,
      created_at: '2026-12-06T07:00:00.000Z',
    });
  });

  it('filters by unread_only and bases pagination total on unread_count', async () => {
    notifications
      .query!.mockResolvedValueOnce([{ total: 10, unread_count: 2 }])
      .mockResolvedValueOnce([]);

    const result = await service.listNotifications(userId, {
      unread_only: true,
    });

    expect(notifications.query!.mock.calls[1][0]).toContain(
      'AND is_read = false',
    );
    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      total_page: 1,
      unread_count: 2,
    });
  });

  it('returns unread count scoped to allowlisted types', async () => {
    notifications.query!.mockResolvedValueOnce([{ unread_count: 7 }]);

    const result = await service.getUnreadCount(userId);
    expect(result).toEqual({
      data: { unread_count: 7 },
      responseMessage: 'Unread notification count retrieved successfully',
    });
    expect(notifications.query!.mock.calls[0][1]).toEqual([
      userId,
      [...COMPANION_NOTIFICATION_TYPES],
    ]);
  });

  it('marks one owned notification read and throws 404 for foreign or missing IDs', async () => {
    const updateBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };
    notifications.createQueryBuilder = jest.fn().mockReturnValue(updateBuilder);

    updateBuilder.execute.mockResolvedValueOnce({
      raw: [
        {
          id: notifId,
          is_read: true,
          read_at: new Date('2026-12-06T07:05:00.000Z'),
        },
      ],
      affected: 1,
    });

    const ok = await service.markAsRead(userId, notifId);
    expect(ok.data).toEqual({
      id: notifId,
      is_read: true,
      read_at: '2026-12-06T07:05:00.000Z',
    });

    updateBuilder.execute.mockResolvedValueOnce({ raw: [], affected: 0 });
    await expect(service.markAsRead(userId, notifId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('marks all caller unread allowlisted notifications read and returns updated count', async () => {
    const updateBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValueOnce({ affected: 2 }),
    };
    notifications.createQueryBuilder = jest.fn().mockReturnValue(updateBuilder);

    const result = await service.markAllAsRead(userId);
    expect(result).toEqual({
      data: { updated: 2 },
      responseMessage: 'All notifications marked as read',
    });
  });
});

describe('notification DTO validation', () => {
  it('validates RegisterPushTokenDto and trims whitespace', async () => {
    const valid = plainToInstance(RegisterPushTokenDto, {
      token: '  abc:123  ',
      platform: 'ios',
      device_id: '  dev-1  ',
    });
    expect(valid.token).toBe('abc:123');
    expect(valid.device_id).toBe('dev-1');
    expect(await validate(valid)).toHaveLength(0);

    const invalid = plainToInstance(RegisterPushTokenDto, {
      token: '   ',
      platform: 'web',
    });
    const errors = await validate(invalid);
    expect(errors.map((e) => e.property).sort()).toEqual(['platform', 'token']);
  });

  it('validates UnregisterPushTokenDto rejects empty token', async () => {
    const errors = await validate(
      plainToInstance(UnregisterPushTokenDto, { token: '' }),
    );
    expect(errors.map((e) => e.property)).toEqual(['token']);
  });

  it('parses ListNotificationsQueryDto booleans and enforces limit <= 50', async () => {
    const ok = plainToInstance(ListNotificationsQueryDto, {
      page: '2',
      limit: '20',
      unread_only: 'true',
    });
    expect(ok).toMatchObject({ page: 2, limit: 20, unread_only: true });
    expect(await validate(ok)).toHaveLength(0);

    const bad = plainToInstance(ListNotificationsQueryDto, {
      limit: '100',
      unread_only: 'maybe',
    });
    const errors = await validate(bad);
    expect(errors.map((e) => e.property).sort()).toEqual([
      'limit',
      'unread_only',
    ]);
  });
});
