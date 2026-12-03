import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { Comment } from '~/class/entities/comment.entity';
import { DiscussionThread } from '~/class/entities/discussion-thread.entity';
import { IS_ADMIN_ENDPOINT } from '~/common/decorator/is-admin.decorator';
import { DiscussionService } from '../discussion/discussion.service';
import { EmailOutbox } from '../email/entities/email-outbox.entity';
import { User } from '../user/entities/user.entity';
import { AdminCommunityReportController } from './admin-community-report.controller';
import { CommunityGroupService } from './community-group.service';
import {
  BLOCK_TARGET_USER_NOT_FOUND,
  CANNOT_BLOCK_SELF,
  CANNOT_REPORT_OWN_CONTENT,
  CommunityModerationService,
  DUPLICATE_OPEN_REPORT,
  REPORT_NOT_FOUND,
  TARGET_NOT_FOUND,
} from './community-moderation.service';
import { CommunityThreadService } from './community-thread.service';
import { CommunityGroup } from './entities/community-group.entity';
import { CommunityReply } from './entities/community-reply.entity';
import { CommunityReport } from './entities/community-report.entity';
import { CommunityThread } from './entities/community-thread.entity';
import { CommunityUserBlock } from './entities/community-user-block.entity';

const USER_A = '10000000-0000-4000-8000-000000000001';
const USER_B = '10000000-0000-4000-8000-000000000002';
const ADMIN_ID = '10000000-0000-4000-8000-000000000099';
const TARGET_ID = '20000000-0000-4000-8000-000000000001';
const REPORT_ID = '30000000-0000-4000-8000-000000000001';
const BLOCK_ID = '40000000-0000-4000-8000-000000000001';
const GROUP_ID = '50000000-0000-4000-8000-000000000001';
const CLASS_ID = '60000000-0000-4000-8000-000000000001';

function createMockDb() {
  const manager = {
    findOneBy: jest.fn(),
    create: jest.fn((_entity, data) => ({
      id: REPORT_ID,
      created_at: new Date('2026-12-03T04:00:00Z'),
      updated_at: new Date('2026-12-03T04:00:00Z'),
      ...data,
    })),
    save: jest.fn(async (_entity, data) => ({
      id: REPORT_ID,
      created_at: new Date('2026-12-03T04:00:00Z'),
      updated_at: new Date('2026-12-03T04:00:00Z'),
      ...data,
    })),
    softDelete: jest.fn(async () => ({ affected: 1 })),
    query: jest.fn(),
    createQueryBuilder: jest.fn(() => ({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({}),
    })),
  };

  const dataSource = {
    manager,
    query: jest.fn(),
    transaction: jest.fn(
      async <T>(work: (m: EntityManager) => Promise<T>): Promise<T> =>
        work(manager as unknown as EntityManager),
    ),
  };

  return {
    manager,
    dataSource: dataSource as unknown as DataSource & {
      query: jest.Mock;
      transaction: jest.Mock;
    },
  };
}

describe('CommunityModerationService', () => {
  it('creates an open report for a thread and queues an internal moderation alert email', async () => {
    const { manager, dataSource } = createMockDb();
    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === CommunityThread) {
        return {
          id: TARGET_ID,
          authorUserId: USER_B,
          content: 'Spam link content',
        };
      }
      if (entity === CommunityReport) return null;
      if (entity === User) {
        return { id: USER_A, name: 'Ayu', email: 'ayu@example.test' };
      }
      return null;
    });

    const service = new CommunityModerationService(dataSource);
    const result = await service.createReport(USER_A, {
      target_type: 'thread',
      target_id: TARGET_ID,
      reason: 'spam',
      details: 'Repeated unsolicited links',
    });

    expect(result.data).toMatchObject({
      id: REPORT_ID,
      target_type: 'thread',
      target_id: TARGET_ID,
      reason: 'spam',
      status: 'open',
    });
    expect(manager.save).toHaveBeenCalledWith(
      CommunityReport,
      expect.objectContaining({
        reporterId: USER_A,
        targetAuthorId: USER_B,
        status: 'open',
      }),
    );
    expect(manager.createQueryBuilder).toHaveBeenCalled();
    const qb = manager.createQueryBuilder.mock.results[0].value;
    expect(qb.into).toHaveBeenCalledWith(EmailOutbox);
    expect(qb.values).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: 'internal_community_report',
        dedupeKey: `internal:community-report:${REPORT_ID}`,
      }),
    ]);
  });

  it('resolves class discussion comments when target_type is discussion', async () => {
    const { manager, dataSource } = createMockDb();
    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === DiscussionThread) return null;
      if (entity === Comment) {
        return { id: TARGET_ID, author_id: USER_B, content: 'Rude comment' };
      }
      if (entity === CommunityReport) return null;
      if (entity === User) {
        return { id: USER_A, name: 'Ayu', email: 'ayu@example.test' };
      }
      return null;
    });

    const service = new CommunityModerationService(dataSource);
    const result = await service.createReport(USER_A, {
      target_type: 'discussion',
      target_id: TARGET_ID,
      reason: 'harassment',
    });

    expect(result.data.target_type).toBe('discussion');
    expect(manager.save).toHaveBeenCalledWith(
      CommunityReport,
      expect.objectContaining({ targetAuthorId: USER_B }),
    );
  });

  it('rejects missing target (404), own content (400), and duplicate open report (409)', async () => {
    const { manager, dataSource } = createMockDb();
    const service = new CommunityModerationService(dataSource);

    manager.findOneBy.mockResolvedValue(null);
    await expect(
      service.createReport(USER_A, {
        target_type: 'reply',
        target_id: TARGET_ID,
        reason: 'spam',
      }),
    ).rejects.toThrow(new NotFoundException(TARGET_NOT_FOUND));

    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === CommunityReply) {
        return { id: TARGET_ID, authorUserId: USER_A, content: 'Mine' };
      }
      return null;
    });
    await expect(
      service.createReport(USER_A, {
        target_type: 'reply',
        target_id: TARGET_ID,
        reason: 'spam',
      }),
    ).rejects.toThrow(new BadRequestException(CANNOT_REPORT_OWN_CONTENT));

    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === CommunityGroup) {
        return { id: TARGET_ID, ownerUserId: USER_B, name: 'Spam Group' };
      }
      if (entity === CommunityReport) {
        return { id: REPORT_ID, status: 'open' };
      }
      return null;
    });
    await expect(
      service.createReport(USER_A, {
        target_type: 'group',
        target_id: TARGET_ID,
        reason: 'scam',
      }),
    ).rejects.toThrow(new ConflictException(DUPLICATE_OPEN_REPORT));
  });

  it('maps a unique-index race on report creation to 409 Conflict', async () => {
    const { manager, dataSource } = createMockDb();
    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === CommunityThread) {
        return { id: TARGET_ID, authorUserId: USER_B, content: 'Spam' };
      }
      return null;
    });
    manager.save.mockRejectedValueOnce(
      new QueryFailedError('INSERT', [], { code: '23505' } as never),
    );

    const service = new CommunityModerationService(dataSource);
    await expect(
      service.createReport(USER_A, {
        target_type: 'thread',
        target_id: TARGET_ID,
        reason: 'spam',
      }),
    ).rejects.toThrow(new ConflictException(DUPLICATE_OPEN_REPORT));
  });

  it('blocks a user, stays idempotent on repeat, and rejects self-block or missing user', async () => {
    const { manager, dataSource } = createMockDb();
    const service = new CommunityModerationService(dataSource);

    await expect(service.blockUser(USER_A, USER_A)).rejects.toThrow(
      new BadRequestException(CANNOT_BLOCK_SELF),
    );

    manager.findOneBy.mockResolvedValueOnce(null);
    await expect(service.blockUser(USER_A, USER_B)).rejects.toThrow(
      new NotFoundException(BLOCK_TARGET_USER_NOT_FOUND),
    );

    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === User) return { id: USER_B };
      if (entity === CommunityUserBlock) return null;
      return null;
    });
    manager.save.mockResolvedValueOnce({
      id: BLOCK_ID,
      blockerId: USER_A,
      blockedUserId: USER_B,
      created_at: new Date('2026-12-03T04:00:00Z'),
    });
    const created = await service.blockUser(USER_A, USER_B);
    expect(created.created).toBe(true);
    expect(created.data.blocked_user_id).toBe(USER_B);

    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === User) return { id: USER_B };
      if (entity === CommunityUserBlock) {
        return {
          id: BLOCK_ID,
          blockerId: USER_A,
          blockedUserId: USER_B,
          created_at: new Date('2026-12-03T04:00:00Z'),
        };
      }
      return null;
    });
    const existing = await service.blockUser(USER_A, USER_B);
    expect(existing.created).toBe(false);
    expect(existing.data.id).toBe(BLOCK_ID);
  });

  it('lists and unblocks blocked users', async () => {
    const { dataSource } = createMockDb();
    dataSource.query.mockResolvedValueOnce([
      {
        user_id: USER_B,
        name: 'Budi',
        avatar_key: null,
        blocked_at: new Date('2026-12-03T04:00:00Z'),
      },
    ]);
    const service = new CommunityModerationService(dataSource);
    const list = await service.listBlockedUsers(USER_A);
    expect(list.data).toEqual([
      {
        user_id: USER_B,
        name: 'Budi',
        avatar_url: null,
        blocked_at: new Date('2026-12-03T04:00:00Z'),
      },
    ]);

    dataSource.query.mockResolvedValueOnce([]);
    await service.unblockUser(USER_A, USER_B);
    expect(dataSource.query).toHaveBeenLastCalledWith(
      'DELETE FROM community_user_blocks WHERE blocker_id = $1 AND blocked_user_id = $2',
      [USER_A, USER_B],
    );
  });

  it('reviews a report as admin and optionally soft-deletes the offending target', async () => {
    const { manager, dataSource } = createMockDb();
    const service = new CommunityModerationService(dataSource);

    manager.findOneBy.mockResolvedValueOnce(null);
    await expect(
      service.reviewAdminReport(ADMIN_ID, REPORT_ID, { status: 'dismissed' }),
    ).rejects.toThrow(new NotFoundException(REPORT_NOT_FOUND));

    manager.findOneBy.mockResolvedValueOnce({
      id: REPORT_ID,
      targetType: 'thread',
      targetId: TARGET_ID,
      status: 'open',
      updated_at: new Date('2026-12-03T04:05:00Z'),
    });
    const reviewed = await service.reviewAdminReport(ADMIN_ID, REPORT_ID, {
      status: 'resolved',
      resolution_note: 'Violated UGC policy',
      remove_target: true,
    });
    expect(reviewed.data).toMatchObject({
      id: REPORT_ID,
      status: 'resolved',
      reviewed_by: ADMIN_ID,
      resolution_note: 'Violated UGC policy',
      target_removed: true,
    });
    expect(manager.softDelete).toHaveBeenCalledWith(CommunityThread, {
      id: TARGET_ID,
    });
  });

  it('protects AdminCommunityReportController with @IsAdmin()', () => {
    expect(
      Reflect.getMetadata(IS_ADMIN_ENDPOINT, AdminCommunityReportController),
    ).toBe(true);
  });
});

describe('Blocked-user server-side feed filtering', () => {
  it('filters blocked authors out of community thread feeds and returns 404 for a blocked thread author', async () => {
    const { manager, dataSource } = createMockDb();
    const config = {
      get: jest.fn(() => undefined),
    } as unknown as ConfigService;
    const threads = new CommunityThreadService(dataSource, config);

    dataSource.query
      .mockResolvedValueOnce([{ total: 0 }])
      .mockResolvedValueOnce([]);
    await threads.findFeed(USER_A, { page: 1, limit: 20 });
    expect(dataSource.query.mock.calls[0][0]).toContain(
      'community_user_blocks',
    );
    expect(dataSource.query.mock.calls[1][0]).toContain(
      'community_user_blocks',
    );

    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === CommunityThread) {
        return { id: TARGET_ID, groupId: GROUP_ID, authorUserId: USER_B };
      }
      if (entity === CommunityGroup) {
        return { id: GROUP_ID, access: 'public', ownerUserId: USER_B };
      }
      return null;
    });
    dataSource.query.mockResolvedValueOnce([]);
    await expect(threads.findOne(USER_A, TARGET_ID)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('filters blocked group owners out of community group listing', async () => {
    const { dataSource } = createMockDb();
    const groups = new CommunityGroupService(dataSource);
    dataSource.query
      .mockResolvedValueOnce([{ total: 0 }])
      .mockResolvedValueOnce([]);

    await groups.findAll(USER_A, { page: 1, limit: 20 });
    expect(dataSource.query.mock.calls[0][0]).toContain(
      'community_user_blocks',
    );
    expect(dataSource.query.mock.calls[1][0]).toContain(
      'community_user_blocks',
    );
  });

  it('filters blocked authors out of class discussions and comments', async () => {
    const { manager, dataSource } = createMockDb();
    const discussions = new DiscussionService(dataSource);
    manager.query.mockResolvedValueOnce([{ role: 'student' }]);
    dataSource.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([
        {
          id: TARGET_ID,
          class_id: CLASS_ID,
          title: 'Diskusi 1',
          content: 'Halo',
          badge: 'tanya_jawab',
          created_at: new Date(),
          author_role: 'mentor',
          author_id: USER_B,
          author_name: 'Mentor',
          author_avatar_object_key: null,
          comment_count: 0,
        },
      ])
      .mockResolvedValueOnce([]);

    await discussions.findThreads(USER_A, CLASS_ID, { page: 1, limit: 20 });
    expect(dataSource.query.mock.calls[0][0]).toContain(
      'community_user_blocks',
    );
    expect(dataSource.query.mock.calls[1][0]).toContain(
      'community_user_blocks',
    );
    expect(dataSource.query.mock.calls[2][0]).toContain(
      'community_user_blocks',
    );
  });
});
