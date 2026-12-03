import { Column, Entity } from 'typeorm';
import { BaseEntity } from '~/common/entities/base-entity';
import type {
  ReportReason,
  ReportStatus,
  ReportTargetType,
} from '../community.constants';

@Entity({ name: 'community_reports' })
export class CommunityReport extends BaseEntity {
  @Column({ name: 'reporter_id', type: 'uuid' })
  reporterId: string;

  @Column({ name: 'target_type', type: 'varchar', length: 20 })
  targetType: ReportTargetType;

  @Column({ name: 'target_id', type: 'uuid' })
  targetId: string;

  @Column({ name: 'target_author_id', type: 'uuid', nullable: true })
  targetAuthorId: string | null;

  @Column({ name: 'reason', type: 'varchar', length: 30 })
  reason: ReportReason;

  @Column({ name: 'details', type: 'text', nullable: true })
  details: string | null;

  @Column({ name: 'status', type: 'varchar', length: 20, default: 'open' })
  status: ReportStatus;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'resolution_note', type: 'text', nullable: true })
  resolutionNote: string | null;
}
