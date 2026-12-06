import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { paginationMeta } from '~/common/dto/response-meta.dto';
import {
  ListNotificationsQueryDto,
  MarkAllNotificationsReadDto,
  MarkNotificationReadDto,
  NotificationItemDto,
  NotificationListMetaDto,
  PushTokenResponseDto,
  RegisterPushTokenDto,
  UnreadNotificationCountDto,
} from './dto/notification.dto';
import { Notification } from './entities/notification.entity';
import { PushPlatform, UserPushToken } from './entities/user-push-token.entity';
import { COMPANION_NOTIFICATION_TYPES } from './notification-fanout';

export const NOTIFICATION_NOT_FOUND = 'Notification not found';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;

interface UpsertedTokenRow {
  id: string;
  platform: PushPlatform;
  updated_at: Date | string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  deep_link_path: string | null;
  ref_type: string | null;
  ref_id: string | null;
  is_read: boolean;
  created_at: Date | string;
}

interface NotificationCountRow {
  total: number;
  unread_count: number;
}

interface MarkedReadRow {
  id: string;
  is_read: boolean;
  read_at: Date | string;
}

@Injectable()
export class NotificationService {
  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
    @InjectRepository(UserPushToken)
    private readonly pushTokens: Repository<UserPushToken>,
  ) {}

  /**
   * Registers or refreshes an FCM token, reassigning ownership to `userId` so
   * switching accounts on a shared device never leaks pushes to the previous user.
   */
  async registerPushToken(
    userId: string,
    input: RegisterPushTokenDto,
  ): Promise<{ data: PushTokenResponseDto; responseMessage: string }> {
    const [row]: UpsertedTokenRow[] = await this.pushTokens.query(
      `INSERT INTO user_push_tokens
         (user_id, token, platform, device_id, app_id, last_seen_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, now(), now())
       ON CONFLICT (token) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           platform = EXCLUDED.platform,
           device_id = EXCLUDED.device_id,
           app_id = EXCLUDED.app_id,
           last_seen_at = now(),
           updated_at = now()
       RETURNING id, platform, updated_at`,
      [
        userId,
        input.token,
        input.platform,
        input.device_id ?? null,
        input.app_id ?? null,
      ],
    );

    return {
      data: {
        id: row.id,
        platform: row.platform,
        updated_at: toIsoString(row.updated_at),
      },
      responseMessage: 'Push token registered successfully',
    };
  }

  /** Idempotently removes a push token owned by the caller. */
  async unregisterPushToken(userId: string, token: string): Promise<void> {
    await this.pushTokens.delete({ userId, token });
  }

  /**
   * Lists the caller's companion-safe notifications ordered newest-first,
   * excluding legacy financial/merchant-level rows so mobile companion and web
   * inbox share one non-transactional stream.
   */
  async listNotifications(
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<{
    data: NotificationItemDto[];
    meta: NotificationListMetaDto;
    responseMessage: string;
  }> {
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const unreadOnly = query.unread_only === true;
    const offset = (page - 1) * limit;
    const allowlist = [...COMPANION_NOTIFICATION_TYPES];

    const [counts]: NotificationCountRow[] = await this.notifications.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_read = false)::int AS unread_count
       FROM notifications
       WHERE user_id = $1 AND deleted_at IS NULL AND type = ANY($2::varchar[])`,
      [userId, allowlist],
    );

    const totalAll = Number(counts?.total ?? 0);
    const unreadCount = Number(counts?.unread_count ?? 0);
    const total = unreadOnly ? unreadCount : totalAll;

    const rows: NotificationRow[] = await this.notifications.query(
      `SELECT id, type, title, body, deep_link_path, ref_type, ref_id, is_read, created_at
       FROM notifications
       WHERE user_id = $1
         AND deleted_at IS NULL
         AND type = ANY($2::varchar[])
         ${unreadOnly ? 'AND is_read = false' : ''}
       ORDER BY created_at DESC, id DESC
       LIMIT $3 OFFSET $4`,
      [userId, allowlist, limit, offset],
    );

    return {
      data: rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        deep_link_path: row.deep_link_path,
        ref_type: row.ref_type,
        ref_id: row.ref_id,
        is_read: Boolean(row.is_read),
        created_at: toIsoString(row.created_at),
      })),
      meta: {
        ...paginationMeta(page, limit, total),
        unread_count: unreadCount,
      },
      responseMessage: 'Notifications retrieved successfully',
    };
  }

  async getUnreadCount(
    userId: string,
  ): Promise<{ data: UnreadNotificationCountDto; responseMessage: string }> {
    const [row]: Array<{ unread_count: number }> =
      await this.notifications.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE user_id = $1
           AND deleted_at IS NULL
           AND is_read = false
           AND type = ANY($2::varchar[])`,
        [userId, [...COMPANION_NOTIFICATION_TYPES]],
      );

    return {
      data: { unread_count: Number(row?.unread_count ?? 0) },
      responseMessage: 'Unread notification count retrieved successfully',
    };
  }

  async markAsRead(
    userId: string,
    notificationId: string,
  ): Promise<{ data: MarkNotificationReadDto; responseMessage: string }> {
    const result = await this.notifications
      .createQueryBuilder()
      .update(Notification)
      .set({
        isRead: true,
        readAt: () => 'COALESCE(read_at, now())',
        updated_at: () => 'now()',
      })
      .where('id = :id', { id: notificationId })
      .andWhere('user_id = :userId', { userId })
      .andWhere('deleted_at IS NULL')
      .andWhere('type IN (:...types)', {
        types: [...COMPANION_NOTIFICATION_TYPES],
      })
      .returning('id, is_read, read_at')
      .execute();

    const row = (result.raw as MarkedReadRow[] | undefined)?.[0];
    if (!row) {
      throw new NotFoundException(NOTIFICATION_NOT_FOUND);
    }

    return {
      data: {
        id: row.id,
        is_read: Boolean(row.is_read),
        read_at: toIsoString(row.read_at),
      },
      responseMessage: 'Notification marked as read',
    };
  }

  async markAllAsRead(
    userId: string,
  ): Promise<{ data: MarkAllNotificationsReadDto; responseMessage: string }> {
    const result = await this.notifications
      .createQueryBuilder()
      .update(Notification)
      .set({
        isRead: true,
        readAt: () => 'now()',
        updated_at: () => 'now()',
      })
      .where('user_id = :userId', { userId })
      .andWhere('deleted_at IS NULL')
      .andWhere('is_read = false')
      .andWhere('type IN (:...types)', {
        types: [...COMPANION_NOTIFICATION_TYPES],
      })
      .execute();

    return {
      data: { updated: result.affected ?? 0 },
      responseMessage: 'All notifications marked as read',
    };
  }
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}
