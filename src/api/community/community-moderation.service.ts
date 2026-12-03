import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { Comment } from '~/class/entities/comment.entity';
import { DiscussionThread } from '~/class/entities/discussion-thread.entity';
import { paginationMeta } from '~/common/dto/response-meta.dto';
import { assetUrl } from '~/common/storage/asset-url';
import { queueInternalCommunityReportEmail } from '../email/events/internal-request-emails';
import { User } from '../user/entities/user.entity';
import type { ReportStatus, ReportTargetType } from './community.constants';
import {
  AdminCommunityReportItemDto,
  AdminCommunityReportListQueryDto,
  AdminReviewReportResponseDto,
  BlockedUserDto,
  CommunityBlockResponseDto,
  CommunityReportResponseDto,
  CreateCommunityReportDto,
  ReviewCommunityReportDto,
} from './dto/community-moderation.dto';
import { CommunityGroup } from './entities/community-group.entity';
import { CommunityReply } from './entities/community-reply.entity';
import { CommunityReport } from './entities/community-report.entity';
import { CommunityThread } from './entities/community-thread.entity';
import { CommunityUserBlock } from './entities/community-user-block.entity';

export const TARGET_NOT_FOUND = 'Target content not found';
export const CANNOT_REPORT_OWN_CONTENT = 'You cannot report your own content';
export const DUPLICATE_OPEN_REPORT = 'You have already reported this content';
export const CANNOT_BLOCK_SELF = 'You cannot block yourself';
export const BLOCK_TARGET_USER_NOT_FOUND = 'User not found';
export const REPORT_NOT_FOUND = 'Community report not found';

const EXCERPT_LIMIT = 300;

interface ResolvedTarget {
  authorId: string;
  excerpt: string | null;
}

interface BlockedUserRow {
  user_id: string;
  name: string;
  avatar_key: string | null;
  blocked_at: Date;
}

interface AdminReportRow {
  id: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: AdminCommunityReportItemDto['reason'];
  details: string | null;
  status: ReportStatus;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
  target_author_id: string | null;
  target_author_name: string | null;
  target_author_email: string | null;
  target_excerpt: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  resolution_note: string | null;
  created_at: Date;
  updated_at: Date;
}

function truncateExcerpt(text: string | null | undefined): string | null {
  const cleaned = text?.trim();
  if (!cleaned) return null;
  return cleaned.length > EXCERPT_LIMIT
    ? `${cleaned.slice(0, EXCERPT_LIMIT)}...`
    : cleaned;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error as { driverError?: { code?: string } }).driverError?.code === '23505'
  );
}

@Injectable()
export class CommunityModerationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async createReport(
    reporterId: string,
    input: CreateCommunityReportDto,
  ): Promise<{ data: CommunityReportResponseDto; responseMessage: string }> {
    const report = await this.dataSource.transaction(async (manager) => {
      const target = await this.resolveTarget(
        manager,
        input.target_type,
        input.target_id,
      );
      if (!target) {
        throw new NotFoundException(TARGET_NOT_FOUND);
      }
      if (target.authorId === reporterId) {
        throw new BadRequestException(CANNOT_REPORT_OWN_CONTENT);
      }
      const duplicate = await manager.findOneBy(CommunityReport, {
        reporterId,
        targetType: input.target_type,
        targetId: input.target_id,
        status: 'open',
      });
      if (duplicate) {
        throw new ConflictException(DUPLICATE_OPEN_REPORT);
      }

      let saved: CommunityReport;
      try {
        saved = await manager.save(
          CommunityReport,
          manager.create(CommunityReport, {
            reporterId,
            targetType: input.target_type,
            targetId: input.target_id,
            targetAuthorId: target.authorId,
            reason: input.reason,
            details: input.details ?? null,
            status: 'open',
          }),
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(DUPLICATE_OPEN_REPORT);
        }
        throw error;
      }

      const reporter = await manager.findOneBy(User, { id: reporterId });
      await queueInternalCommunityReportEmail(
        manager,
        saved,
        reporter,
        target.excerpt,
      );
      return saved;
    });

    return {
      data: {
        id: report.id,
        target_type: report.targetType,
        target_id: report.targetId,
        reason: report.reason,
        status: report.status,
        created_at: report.created_at,
      },
      responseMessage: 'Create community report success',
    };
  }

  async blockUser(
    blockerId: string,
    blockedUserId: string,
  ): Promise<{
    created: boolean;
    data: CommunityBlockResponseDto;
    responseMessage: string;
  }> {
    if (blockerId === blockedUserId) {
      throw new BadRequestException(CANNOT_BLOCK_SELF);
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const targetUser = await manager.findOneBy(User, { id: blockedUserId });
      if (!targetUser) {
        throw new NotFoundException(BLOCK_TARGET_USER_NOT_FOUND);
      }

      const existing = await manager.findOneBy(CommunityUserBlock, {
        blockerId,
        blockedUserId,
      });
      if (existing) {
        return { created: false, block: existing };
      }

      try {
        const block = await manager.save(
          CommunityUserBlock,
          manager.create(CommunityUserBlock, { blockerId, blockedUserId }),
        );
        return { created: true, block };
      } catch (error) {
        if (isUniqueViolation(error)) {
          const raced = await manager.findOneBy(CommunityUserBlock, {
            blockerId,
            blockedUserId,
          });
          if (raced) return { created: false, block: raced };
        }
        throw error;
      }
    });

    return {
      created: result.created,
      data: {
        id: result.block.id,
        blocked_user_id: result.block.blockedUserId,
        created_at: result.block.created_at,
      },
      responseMessage: result.created
        ? 'Block user success'
        : 'User already blocked',
    };
  }

  async unblockUser(blockerId: string, blockedUserId: string): Promise<void> {
    await this.dataSource.query(
      'DELETE FROM community_user_blocks WHERE blocker_id = $1 AND blocked_user_id = $2',
      [blockerId, blockedUserId],
    );
  }

  async listBlockedUsers(
    blockerId: string,
  ): Promise<{ data: BlockedUserDto[]; responseMessage: string }> {
    const rows: BlockedUserRow[] = await this.dataSource.query(
      `SELECT u.id AS user_id, u.name, avatar.object_key AS avatar_key, b.created_at AS blocked_at
       FROM community_user_blocks b
       INNER JOIN users u ON u.id = b.blocked_user_id AND u.deleted_at IS NULL
       LEFT JOIN user_profiles profile ON profile.user_id = u.id AND profile.deleted_at IS NULL
       LEFT JOIN file_assets avatar ON avatar.id = profile.avatar_asset_id AND avatar.deleted_at IS NULL
       WHERE b.blocker_id = $1
       ORDER BY b.created_at DESC, b.id DESC`,
      [blockerId],
    );

    return {
      data: rows.map((row) => ({
        user_id: row.user_id,
        name: row.name,
        avatar_url: assetUrl(row.avatar_key),
        blocked_at: row.blocked_at,
      })),
      responseMessage: 'Get blocked users success',
    };
  }

  async listAdminReports(query: AdminCommunityReportListQueryDto) {
    const { page, limit, status } = query;
    const conditions = ['r.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (status) {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;

    const [{ total }] = await this.dataSource.query(
      `SELECT count(*)::integer AS total
       FROM community_reports r
       ${where}`,
      params,
    );

    const rows: AdminReportRow[] = await this.dataSource.query(
      `SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.status,
              r.reviewed_by, r.reviewed_at, r.resolution_note, r.created_at, r.updated_at,
              reporter.id AS reporter_id, reporter.name AS reporter_name, reporter.email AS reporter_email,
              author.id AS target_author_id, author.name AS target_author_name, author.email AS target_author_email,
              CASE r.target_type
                WHEN 'thread' THEN (
                  SELECT t.content FROM community_threads t
                  WHERE t.id = r.target_id AND t.deleted_at IS NULL
                )
                WHEN 'reply' THEN (
                  SELECT rp.content FROM community_replies rp
                  WHERE rp.id = r.target_id AND rp.deleted_at IS NULL
                )
                WHEN 'group' THEN (
                  SELECT CONCAT_WS(' - ', g.name, NULLIF(g.description, '')) FROM community_groups g
                  WHERE g.id = r.target_id AND g.deleted_at IS NULL
                )
                WHEN 'discussion' THEN COALESCE(
                  (SELECT CONCAT_WS(': ', dt.title, dt.content) FROM discussion_threads dt
                   WHERE dt.id = r.target_id AND dt.deleted_at IS NULL),
                  (SELECT c.content FROM comments c
                   WHERE c.id = r.target_id AND c.deleted_at IS NULL)
                )
                ELSE NULL
              END AS target_excerpt
       FROM community_reports r
       INNER JOIN users reporter ON reporter.id = r.reporter_id
       LEFT JOIN users author ON author.id = r.target_author_id
       ${where}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );

    const data: AdminCommunityReportItemDto[] = rows.map((row) => ({
      id: row.id,
      target_type: row.target_type,
      target_id: row.target_id,
      reason: row.reason,
      details: row.details,
      status: row.status,
      reporter: {
        id: row.reporter_id,
        name: row.reporter_name,
        email: row.reporter_email,
      },
      target_author: row.target_author_id
        ? {
            id: row.target_author_id,
            name: row.target_author_name ?? '',
            email: row.target_author_email ?? '',
          }
        : null,
      target_excerpt: truncateExcerpt(row.target_excerpt),
      reviewed_by: row.reviewed_by,
      reviewed_at: row.reviewed_at,
      resolution_note: row.resolution_note,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    return {
      data,
      meta: paginationMeta(page, limit, total),
      responseMessage: 'Get community reports success',
    };
  }

  async reviewAdminReport(
    adminId: string,
    reportId: string,
    input: ReviewCommunityReportDto,
  ): Promise<{ data: AdminReviewReportResponseDto; responseMessage: string }> {
    const result = await this.dataSource.transaction(async (manager) => {
      const report = await manager.findOneBy(CommunityReport, { id: reportId });
      if (!report) {
        throw new NotFoundException(REPORT_NOT_FOUND);
      }

      report.status = input.status;
      report.reviewedBy = adminId;
      report.reviewedAt = new Date();
      report.resolutionNote = input.resolution_note ?? null;
      const saved = await manager.save(CommunityReport, report);

      let targetRemoved = false;
      if (input.remove_target) {
        targetRemoved = await this.softDeleteTarget(
          manager,
          saved.targetType,
          saved.targetId,
        );
      }

      return { saved, targetRemoved };
    });

    return {
      data: {
        id: result.saved.id,
        target_type: result.saved.targetType,
        target_id: result.saved.targetId,
        status: result.saved.status,
        reviewed_by: result.saved.reviewedBy,
        reviewed_at: result.saved.reviewedAt,
        resolution_note: result.saved.resolutionNote,
        target_removed: result.targetRemoved,
        updated_at: result.saved.updated_at,
      },
      responseMessage: 'Review community report success',
    };
  }

  private async resolveTarget(
    manager: EntityManager,
    targetType: ReportTargetType,
    targetId: string,
  ): Promise<ResolvedTarget | null> {
    if (targetType === 'thread') {
      const thread = await manager.findOneBy(CommunityThread, { id: targetId });
      if (!thread) return null;
      return {
        authorId: thread.authorUserId,
        excerpt: truncateExcerpt(thread.content),
      };
    }
    if (targetType === 'reply') {
      const reply = await manager.findOneBy(CommunityReply, { id: targetId });
      if (!reply) return null;
      return {
        authorId: reply.authorUserId,
        excerpt: truncateExcerpt(reply.content),
      };
    }
    if (targetType === 'group') {
      const group = await manager.findOneBy(CommunityGroup, { id: targetId });
      if (!group) return null;
      return {
        authorId: group.ownerUserId,
        excerpt: truncateExcerpt(
          [group.name, group.description].filter(Boolean).join(' - '),
        ),
      };
    }
    const discussion = await manager.findOneBy(DiscussionThread, {
      id: targetId,
    });
    if (discussion) {
      return {
        authorId: discussion.author_id,
        excerpt: truncateExcerpt(`${discussion.title}: ${discussion.content}`),
      };
    }
    const comment = await manager.findOneBy(Comment, { id: targetId });
    if (comment) {
      return {
        authorId: comment.author_id,
        excerpt: truncateExcerpt(comment.content),
      };
    }
    return null;
  }

  private async softDeleteTarget(
    manager: EntityManager,
    targetType: ReportTargetType,
    targetId: string,
  ): Promise<boolean> {
    if (targetType === 'thread') {
      const res = await manager.softDelete(CommunityThread, { id: targetId });
      return (res.affected ?? 0) > 0;
    }
    if (targetType === 'reply') {
      const res = await manager.softDelete(CommunityReply, { id: targetId });
      return (res.affected ?? 0) > 0;
    }
    if (targetType === 'group') {
      const res = await manager.softDelete(CommunityGroup, { id: targetId });
      return (res.affected ?? 0) > 0;
    }
    const threadRes = await manager.softDelete(DiscussionThread, {
      id: targetId,
    });
    if ((threadRes.affected ?? 0) > 0) return true;
    const commentRes = await manager.softDelete(Comment, { id: targetId });
    return (commentRes.affected ?? 0) > 0;
  }
}
