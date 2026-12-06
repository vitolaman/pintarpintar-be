import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { UndeclaredQueryGuard } from '~/common/guard/undeclared-query.guard';
import { NotificationController } from './notification.controller';
import {
  NOTIFICATION_NOT_FOUND,
  NotificationService,
} from './notification.service';

const CALLER_ID = '11111111-1111-4111-8111-111111111111';
const NOTIF_ID = '22222222-2222-4222-8222-222222222222';

class TestBearerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    if (req.headers.authorization !== 'Bearer valid-token') {
      throw new UnauthorizedException();
    }
    req.user = { id: CALLER_ID };
    return true;
  }
}

describe('NotificationController (HTTP contract)', () => {
  let app: INestApplication;
  const service = {
    registerPushToken: jest.fn(),
    unregisterPushToken: jest.fn(),
    listNotifications: jest.fn(),
    getUnreadCount: jest.fn(),
    markAsRead: jest.fn(),
    markAllAsRead: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [{ provide: NotificationService, useValue: service }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalGuards(new TestBearerGuard(), new UndeclaredQueryGuard());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires authentication on all notification and push-token endpoints', async () => {
    const server = app.getHttpServer();
    await request(server).post('/api/v1/profile/push-tokens').expect(401);
    await request(server)
      .post('/api/v1/profile/push-tokens/unregister')
      .expect(401);
    await request(server).get('/api/v1/notifications').expect(401);
    await request(server).get('/api/v1/notifications/unread-count').expect(401);
    await request(server)
      .patch(`/api/v1/notifications/${NOTIF_ID}/read`)
      .expect(401);
    await request(server).post('/api/v1/notifications/read-all').expect(401);
  });

  it('registers and unregisters FCM tokens with strict payload validation', async () => {
    const server = app.getHttpServer();
    service.registerPushToken.mockResolvedValue({
      data: {
        id: 'tok-1',
        platform: 'android',
        updated_at: '2026-12-06T07:00:00.000Z',
      },
      responseMessage: 'Push token registered successfully',
    });

    await request(server)
      .post('/api/v1/profile/push-tokens')
      .set('Authorization', 'Bearer valid-token')
      .send({
        token: 'fcm:device:token:123',
        platform: 'android',
        device_id: 'pixel-9',
        app_id: 'id.pintarpintar.app',
      })
      .expect(200)
      .expect({
        data: {
          id: 'tok-1',
          platform: 'android',
          updated_at: '2026-12-06T07:00:00.000Z',
        },
        responseMessage: 'Push token registered successfully',
      });

    expect(service.registerPushToken).toHaveBeenCalledWith(CALLER_ID, {
      token: 'fcm:device:token:123',
      platform: 'android',
      device_id: 'pixel-9',
      app_id: 'id.pintarpintar.app',
    });

    await request(server)
      .post('/api/v1/profile/push-tokens')
      .set('Authorization', 'Bearer valid-token')
      .send({ token: 'abc', platform: 'android', unexpected: true })
      .expect(400);

    service.unregisterPushToken.mockResolvedValue(undefined);
    await request(server)
      .post('/api/v1/profile/push-tokens/unregister')
      .set('Authorization', 'Bearer valid-token')
      .send({ token: 'fcm:device:token:123' })
      .expect(204);
    expect(service.unregisterPushToken).toHaveBeenCalledWith(
      CALLER_ID,
      'fcm:device:token:123',
    );
  });

  it('lists notifications, parses query params, and rejects undeclared query keys', async () => {
    const server = app.getHttpServer();
    service.listNotifications.mockResolvedValue({
      data: [],
      meta: { page: 2, limit: 10, total: 0, total_page: 0, unread_count: 0 },
      responseMessage: 'Notifications retrieved successfully',
    });

    await request(server)
      .get('/api/v1/notifications?page=2&limit=10&unread_only=true')
      .set('Authorization', 'Bearer valid-token')
      .expect(200);

    expect(service.listNotifications).toHaveBeenCalledWith(CALLER_ID, {
      page: 2,
      limit: 10,
      unread_only: true,
    });

    await request(server)
      .get('/api/v1/notifications?extra=1')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);

    await request(server)
      .get('/api/v1/notifications/unread-count?extra=1')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);
  });

  it('validates UUID on mark-read, propagates 404, and handles read-all', async () => {
    const server = app.getHttpServer();
    await request(server)
      .patch('/api/v1/notifications/not-a-uuid/read')
      .set('Authorization', 'Bearer valid-token')
      .expect(400);

    service.markAsRead.mockRejectedValueOnce(
      new NotFoundException(NOTIFICATION_NOT_FOUND),
    );
    await request(server)
      .patch(`/api/v1/notifications/${NOTIF_ID}/read`)
      .set('Authorization', 'Bearer valid-token')
      .expect(404);

    service.markAllAsRead.mockResolvedValue({
      data: { updated: 3 },
      responseMessage: 'All notifications marked as read',
    });
    await request(server)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', 'Bearer valid-token')
      .expect(200)
      .expect({
        data: { updated: 3 },
        responseMessage: 'All notifications marked as read',
      });
  });
});
