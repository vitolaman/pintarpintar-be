import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import type { EmailToQueue } from '../email/email-queue';
import { wib } from '../email/templates/layout';
import type { EmailKind } from '../email/templates/payloads';
import { Notification } from './entities/notification.entity';
import { PushOutbox } from './entities/push-outbox.entity';

const INSERT_BATCH_SIZE = 500;
const MAX_TITLE_LENGTH = 255;
const MAX_BODY_LENGTH = 1000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Strictly non-transactional event types surfaced in the in-app notification
 * inbox and queued for mobile push delivery. Excludes all checkout, payment,
 * Pro subscription, merchant financial/level, internal admin, and password
 * reset kinds.
 */
export const COMPANION_NOTIFICATION_TYPES = [
  'certificate_issued',
  'order_paid',
  'meeting_created',
  'meeting_updated',
  'meeting_cancelled',
  'meeting_reminder',
  'submission_graded',
  'class_announcement',
  'meeting_mentor_reminder',
  'class_tutor_assigned',
  'application_submitted',
  'interview_scheduled',
  'application_accepted',
  'application_rejected',
  'merchant_new_applicant',
  'password_changed',
] as const satisfies readonly EmailKind[];

export type CompanionNotificationType =
  (typeof COMPANION_NOTIFICATION_TYPES)[number];

export interface CompanionNotificationDraft {
  type: CompanionNotificationType;
  title: string;
  body: string;
  deepLinkPath: string;
  refType: string | null;
  refId: string | null;
}

const TUTOR_ROLE_LABELS: Record<'lead' | 'assistant' | 'moderator', string> = {
  lead: 'Lead Tutor',
  assistant: 'Asisten Tutor',
  moderator: 'Moderator Kelas',
};

function clamp(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function asUuidOrNull(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : null;
}

function classDeepLink(
  classId?: string | null,
  classType?: string | null,
): string {
  const id = classId?.trim();
  if (!id) return '/portal-saya';
  const segment = classType === 'live-bootcamp' ? 'bootcamp' : 'kelas';
  return `/${segment}/${encodeURIComponent(id)}`;
}

/**
 * Maps an outbound transactional email event to a companion-safe notification
 * and mobile push payload, or returns null when the event is email-only.
 * Exhaustive over EmailKind so newly added kinds must be classified explicitly.
 */
export function buildCompanionNotification(
  email: EmailToQueue,
): CompanionNotificationDraft | null {
  switch (email.kind) {
    case 'certificate_issued':
      return {
        type: 'certificate_issued',
        title: 'Sertifikat kamu sudah terbit',
        body: clamp(
          `Sertifikat kelas ${email.payload.class_title} dari ${email.payload.store_name} sudah bisa kamu lihat di profil.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/profile?tab=sertifikat',
        refType: 'certificate',
        refId: asUuidOrNull(email.payload.certificate_id),
      };

    case 'order_paid':
      // Strictly access-ready wording only: no price, order number, or payment words.
      return {
        type: 'order_paid',
        title: 'Akses belajar baru tersedia',
        body: 'Materi kelas atau produk digital baru kamu sudah bisa dibuka di Portal Saya.',
        deepLinkPath: '/portal-saya',
        refType: null,
        refId: null,
      };

    case 'meeting_created':
      return {
        type: 'meeting_created',
        title: clamp(
          `Jadwal sesi baru: ${email.payload.meeting_title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `Sesi di ${email.payload.class_title} dijadwalkan pada ${wib(email.payload.starts_at)}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: classDeepLink(
          email.payload.class_id,
          email.payload.class_type,
        ),
        refType: 'meeting',
        refId: asUuidOrNull(email.payload.meeting_id),
      };

    case 'meeting_updated':
      return {
        type: 'meeting_updated',
        title: clamp(
          `Jadwal sesi diubah: ${email.payload.meeting_title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `Sesi di ${email.payload.class_title} dipindah ke ${wib(email.payload.starts_at)}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: classDeepLink(
          email.payload.class_id,
          email.payload.class_type,
        ),
        refType: 'meeting',
        refId: asUuidOrNull(email.payload.meeting_id),
      };

    case 'meeting_cancelled':
      return {
        type: 'meeting_cancelled',
        title: clamp(
          `Sesi dibatalkan: ${email.payload.meeting_title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `Sesi di ${email.payload.class_title} pada ${wib(email.payload.starts_at)} dibatalkan.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: classDeepLink(
          email.payload.class_id,
          email.payload.class_type,
        ),
        refType: 'meeting',
        refId: asUuidOrNull(email.payload.meeting_id),
      };

    case 'meeting_reminder':
      return {
        type: 'meeting_reminder',
        title: 'Sesi dimulai dalam 60 menit',
        body: clamp(
          `${email.payload.meeting_title} (${email.payload.class_title}) mulai pada ${wib(email.payload.starts_at)}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: classDeepLink(
          email.payload.class_id,
          email.payload.class_type,
        ),
        refType: 'meeting',
        refId: asUuidOrNull(email.payload.meeting_id),
      };

    case 'submission_graded':
      return {
        type: 'submission_graded',
        title: clamp(
          `Tugas sudah dinilai: ${email.payload.assignment_title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `Nilai tugas kamu di ${email.payload.class_title} adalah ${email.payload.score}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: classDeepLink(
          email.payload.class_id,
          email.payload.class_type,
        ),
        refType: 'class',
        refId: asUuidOrNull(email.payload.class_id),
      };

    case 'class_announcement': {
      const deepLinkPath =
        email.payload.audience === 'tutor'
          ? '/mentor/diskusi'
          : email.payload.audience === 'merchant'
            ? '/merchant/dashboard'
            : classDeepLink(email.payload.class_id, email.payload.class_type);
      return {
        type: 'class_announcement',
        title: clamp(
          `Pengumuman baru: ${email.payload.title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `${email.payload.author_name} di ${email.payload.class_title}: ${email.payload.excerpt}`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath,
        refType: email.payload.class_id ? 'class' : null,
        refId: asUuidOrNull(email.payload.class_id),
      };
    }

    case 'meeting_mentor_reminder':
      return {
        type: 'meeting_mentor_reminder',
        title: 'Jadwal mengajar dalam 60 menit',
        body: clamp(
          `Kamu dijadwalkan mengajar ${email.payload.meeting_title} di ${email.payload.class_title} pada ${wib(email.payload.starts_at)}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/dashboard',
        refType: 'meeting',
        refId: asUuidOrNull(email.payload.meeting_id),
      };

    case 'class_tutor_assigned':
      return {
        type: 'class_tutor_assigned',
        title: clamp(
          `Kamu ditugaskan di kelas ${email.payload.class_title}`,
          MAX_TITLE_LENGTH,
        ),
        body: clamp(
          `${email.payload.store_name} menambahkan kamu sebagai ${TUTOR_ROLE_LABELS[email.payload.role]} di kelas ${email.payload.class_title}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/kelas',
        refType: null,
        refId: null,
      };

    case 'application_submitted':
      return {
        type: 'application_submitted',
        title: 'Lamaran kamu terkirim',
        body: clamp(
          `Lamaran kamu untuk posisi ${email.payload.job_title} di ${email.payload.store_name} sudah diterima.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/progress-lamaran',
        refType: null,
        refId: null,
      };

    case 'interview_scheduled':
      return {
        type: 'interview_scheduled',
        title: email.payload.rescheduled
          ? 'Jadwal wawancara diubah'
          : 'Undangan wawancara',
        body: clamp(
          `Wawancara untuk posisi ${email.payload.job_title} di ${email.payload.store_name} dijadwalkan pada ${wib(email.payload.interview_at)}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/progress-lamaran',
        refType: null,
        refId: null,
      };

    case 'application_accepted':
      return {
        type: 'application_accepted',
        title: 'Lamaran kamu diterima',
        body: clamp(
          `Selamat! Kamu diterima untuk posisi ${email.payload.job_title} di ${email.payload.store_name}${email.payload.class_title ? ` (${email.payload.class_title})` : ''}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/progress-lamaran',
        refType: null,
        refId: null,
      };

    case 'application_rejected':
      return {
        type: 'application_rejected',
        title: 'Pembaruan status lamaran',
        body: clamp(
          `Lamaran kamu untuk posisi ${email.payload.job_title} di ${email.payload.store_name} belum dapat dilanjutkan.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/mentor/progress-lamaran',
        refType: null,
        refId: null,
      };

    case 'merchant_new_applicant':
      return {
        type: 'merchant_new_applicant',
        title: 'Lamaran mentor baru',
        body: clamp(
          `${email.payload.applicant_name} melamar posisi ${email.payload.job_title} di ${email.payload.store_name}.`,
          MAX_BODY_LENGTH,
        ),
        deepLinkPath: '/merchant/dashboard',
        refType: null,
        refId: null,
      };

    case 'password_changed':
      return {
        type: 'password_changed',
        title: 'Kata sandi akun diubah',
        body: 'Kata sandi akun Pintar Pintar kamu baru saja diubah. Periksa keamanan akun kamu jika ini bukan kamu.',
        deepLinkPath: '/settings/security',
        refType: null,
        refId: null,
      };

    // Email-only kinds (strictly excluded from mobile push and inbox):
    case 'internal_help_ticket':
    case 'internal_merchant_pro_request':
    case 'internal_merchant_registration_request':
    case 'internal_certification_request':
    case 'internal_community_report':
    case 'password_reset':
    case 'order_awaiting_payment':
    case 'order_expired':
    case 'order_failed':
    case 'pro_awaiting_payment':
    case 'pro_paid':
    case 'pro_failed':
    case 'pro_expiring':
    case 'pro_not_renewed':
    case 'pro_ended':
    case 'merchant_new_sale':
    case 'merchant_balance_settled':
    case 'withdrawal_code':
    case 'withdrawal_requested':
    case 'withdrawal_succeeded':
    case 'withdrawal_failed':
    case 'payout_account_changed':
    case 'merchant_weekly_report':
    case 'merchant_level_result':
    case 'merchant_inactivity_warning':
    case 'merchant_items_removed':
    case 'merchant_registered':
      return null;

    default: {
      const exhaustive: never = email;
      return exhaustive;
    }
  }
}

export interface FanOutItem {
  email: EmailToQueue;
  expiresAt: Date;
}

/**
 * Fans out enabled user-facing non-transactional events into `notifications`
 * and `push_outbox` inside the caller's transaction, sharing `dedupeKey` for
 * idempotency and linking both rows with the same `notification_id`.
 */
export async function fanOutNotifications(
  manager: EntityManager,
  items: FanOutItem[],
): Promise<void> {
  const notificationRows: Array<Partial<Notification>> = [];
  const pushRows: Array<Partial<PushOutbox>> = [];
  const now = new Date();

  for (const item of items) {
    const userId = item.email.userId?.trim();
    if (!userId) continue;
    const draft = buildCompanionNotification(item.email);
    if (!draft) continue;

    const notificationId = randomUUID();
    const data: Record<string, string> = {
      type: draft.type,
      deep_link_path: draft.deepLinkPath,
      notification_id: notificationId,
    };
    if (draft.refType) data.ref_type = draft.refType;
    if (draft.refId) data.ref_id = draft.refId;

    notificationRows.push({
      id: notificationId,
      userId,
      type: draft.type,
      title: draft.title,
      body: draft.body,
      deepLinkPath: draft.deepLinkPath,
      dedupeKey: item.email.dedupeKey,
      refType: draft.refType,
      refId: draft.refId,
      isRead: false,
      readAt: null,
    });

    pushRows.push({
      userId,
      kind: draft.type,
      dedupeKey: item.email.dedupeKey,
      title: draft.title,
      body: draft.body,
      deepLinkPath: draft.deepLinkPath,
      data,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: now,
      claimedAt: null,
      expiresAt: item.expiresAt,
      lastError: null,
    });
  }

  for (
    let start = 0;
    start < notificationRows.length;
    start += INSERT_BATCH_SIZE
  ) {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values(notificationRows.slice(start, start + INSERT_BATCH_SIZE))
      .orIgnore()
      .execute();
  }

  for (let start = 0; start < pushRows.length; start += INSERT_BATCH_SIZE) {
    await manager
      .createQueryBuilder()
      .insert()
      .into(PushOutbox)
      .values(pushRows.slice(start, start + INSERT_BATCH_SIZE))
      .orIgnore()
      .execute();
  }
}
