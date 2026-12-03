import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MAX_REPORT_DETAILS,
  MAX_RESOLUTION_NOTE,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  REVIEW_REPORT_STATUSES,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
  type ReviewReportStatus,
} from '../community.constants';

const trimOptional = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class CreateCommunityReportDto {
  @ApiProperty({ enum: REPORT_TARGET_TYPES })
  @IsIn(REPORT_TARGET_TYPES)
  target_type: ReportTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  target_id: string;

  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS)
  reason: ReportReason;

  @ApiPropertyOptional({ maxLength: MAX_REPORT_DETAILS })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(MAX_REPORT_DETAILS)
  details?: string;
}

export class CommunityReportResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: REPORT_TARGET_TYPES })
  target_type: ReportTargetType;

  @ApiProperty({ format: 'uuid' })
  target_id: string;

  @ApiProperty({ enum: REPORT_REASONS })
  reason: ReportReason;

  @ApiProperty({ enum: REPORT_STATUSES })
  status: ReportStatus;

  @ApiProperty()
  created_at: Date;
}

export class CreateCommunityBlockDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  blocked_user_id: string;
}

export class CommunityBlockResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  blocked_user_id: string;

  @ApiProperty()
  created_at: Date;
}

export class BlockedUserDto {
  @ApiProperty({ format: 'uuid' })
  user_id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ type: String, nullable: true })
  avatar_url: string | null;

  @ApiProperty()
  blocked_at: Date;
}

export class AdminCommunityReportListQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ enum: REPORT_STATUSES })
  @IsOptional()
  @IsIn(REPORT_STATUSES)
  status?: ReportStatus;
}

export class AdminReportUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  email: string;
}

export class AdminCommunityReportItemDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: REPORT_TARGET_TYPES })
  target_type: ReportTargetType;

  @ApiProperty({ format: 'uuid' })
  target_id: string;

  @ApiProperty({ enum: REPORT_REASONS })
  reason: ReportReason;

  @ApiProperty({ type: String, nullable: true })
  details: string | null;

  @ApiProperty({ enum: REPORT_STATUSES })
  status: ReportStatus;

  @ApiProperty({ type: AdminReportUserDto })
  reporter: AdminReportUserDto;

  @ApiProperty({ type: AdminReportUserDto, nullable: true })
  target_author: AdminReportUserDto | null;

  @ApiProperty({ type: String, nullable: true })
  target_excerpt: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  reviewed_by: string | null;

  @ApiProperty({ type: Date, nullable: true })
  reviewed_at: Date | null;

  @ApiProperty({ type: String, nullable: true })
  resolution_note: string | null;

  @ApiProperty()
  created_at: Date;

  @ApiProperty()
  updated_at: Date;
}

export class ReviewCommunityReportDto {
  @ApiProperty({ enum: REVIEW_REPORT_STATUSES })
  @IsIn(REVIEW_REPORT_STATUSES)
  status: ReviewReportStatus;

  @ApiPropertyOptional({ maxLength: MAX_RESOLUTION_NOTE })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(MAX_RESOLUTION_NOTE)
  resolution_note?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  remove_target?: boolean;
}

export class AdminReviewReportResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: REPORT_TARGET_TYPES })
  target_type: ReportTargetType;

  @ApiProperty({ format: 'uuid' })
  target_id: string;

  @ApiProperty({ enum: REPORT_STATUSES })
  status: ReportStatus;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  reviewed_by: string | null;

  @ApiProperty({ type: Date, nullable: true })
  reviewed_at: Date | null;

  @ApiProperty({ type: String, nullable: true })
  resolution_note: string | null;

  @ApiProperty()
  target_removed: boolean;

  @ApiProperty()
  updated_at: Date;
}
