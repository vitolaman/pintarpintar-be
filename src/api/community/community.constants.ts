import {
  REPLY_MAX_LENGTH,
  TEACHING_TEXT_MAX_LENGTH,
} from '~/common/text-limits';

export const GROUP_ACCESS = ['public', 'request'] as const;
export type GroupAccess = (typeof GROUP_ACCESS)[number];

export type MemberRole = 'owner' | 'member';
export type MemberStatus = 'active' | 'pending';

// The caller's relation to a group, as the page shows it.
export type Membership = 'owner' | 'member' | 'pending' | 'none';

export const AUTHOR_BADGES = ['Merchant', 'Mentor', 'Siswa'] as const;
export type AuthorBadge = (typeof AUTHOR_BADGES)[number];

export const MAX_GROUP_NAME = 80;
export const MAX_GROUP_DESCRIPTION = 500;
export const MAX_THREAD_CONTENT = TEACHING_TEXT_MAX_LENGTH;
export const MAX_REPLY_CONTENT = REPLY_MAX_LENGTH;

export const REPORT_TARGET_TYPES = [
  'thread',
  'reply',
  'group',
  'discussion',
] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = [
  'spam',
  'harassment',
  'hate_speech',
  'inappropriate',
  'scam',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = [
  'open',
  'reviewed',
  'resolved',
  'dismissed',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REVIEW_REPORT_STATUSES = [
  'reviewed',
  'resolved',
  'dismissed',
] as const;
export type ReviewReportStatus = (typeof REVIEW_REPORT_STATUSES)[number];

export const MAX_REPORT_DETAILS = 1000;
export const MAX_RESOLUTION_NOTE = 1000;
