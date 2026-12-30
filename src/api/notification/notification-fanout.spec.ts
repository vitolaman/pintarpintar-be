import { EntityManager } from 'typeorm';
import { EmailToQueue, queueEmails } from '../email/email-queue';
import { EmailOutbox } from '../email/entities/email-outbox.entity';
import { emailKinds, EmailKind, EmailPayloads } from '../email/templates';
import { Notification } from './entities/notification.entity';
import { PushOutbox } from './entities/push-outbox.entity';
import {
  buildCompanionNotification,
  COMPANION_NOTIFICATION_TYPES,
} from './notification-fanout';

const SAMPLE_USER_ID = '11111111-1111-4111-8111-111111111111';
const SAMPLE_CLASS_ID = '22222222-2222-4222-8222-222222222222';
const SAMPLE_MEETING_ID = '33333333-3333-4333-8333-333333333333';
const SAMPLE_CERT_ID = '44444444-4444-4444-8444-444444444444';

const BASE_ORDER = {
  order_number: 'ORD-20261206-0099',
  buyer_name: 'Ayu',
  items: [{ title: 'Kelas AutoCAD', type: 'kelas' as const, amount: 150000 }],
  discount_amount: 0,
  total_amount: 150000,
};

const BASE_MEETING = {
  learner_name: 'Ayu',
  class_title: 'Bootcamp Struktur',
  meeting_title: 'Sesi 1: Pengantar',
  starts_at: '2026-12-10T12:00:00Z',
  previous_starts_at: '2026-12-09T12:00:00Z',
  duration_minutes: 90,
  live_url: 'https://meet.example/1',
  meeting_id: SAMPLE_MEETING_ID,
  class_id: SAMPLE_CLASS_ID,
  class_type: 'live-bootcamp',
};

const BASE_APP = {
  applicant_name: 'Fajar',
  job_title: 'Mentor AutoCAD',
  store_name: 'Studio Sipil',
};

const BASE_PRO = {
  transaction_number: 'PRO-20261206-0001',
  owner_name: 'Bambang',
  plan_name: 'Pro 3 Bulan',
  duration_months: 3,
  total_amount: 297000,
};

const PAYLOADS: EmailPayloads = {
  internal_help_ticket: {
    request_id: 't1',
    requested_at: '2026-12-06T00:00:00Z',
    user_id: SAMPLE_USER_ID,
    user_name: 'Ayu',
    user_email: 'ayu@x.test',
    ticket_type: 'saran',
    message: 'Help',
  },
  internal_merchant_pro_request: {
    request_id: 'p1',
    requested_at: '2026-12-06T00:00:00Z',
    user_id: SAMPLE_USER_ID,
    user_name: 'Ayu',
    user_email: 'ayu@x.test',
    message: 'Pro',
  },
  internal_merchant_registration_request: {
    request_id: 'r1',
    requested_at: '2026-12-06T00:00:00Z',
    user_id: SAMPLE_USER_ID,
    user_name: 'Ayu',
    user_email: 'ayu@x.test',
    message: 'Reg',
  },
  internal_certification_request: {
    request_id: 'c1',
    requested_at: '2026-12-06T00:00:00Z',
    user_id: SAMPLE_USER_ID,
    user_name: 'Ayu',
    user_email: 'ayu@x.test',
    organization_name: 'Org',
    organization_profile: 'Profile',
    organization_email: 'org@x.test',
    organization_phone: '6281234',
  },
  internal_community_report: {
    request_id: 'rep1',
    requested_at: '2026-12-06T00:00:00Z',
    user_id: SAMPLE_USER_ID,
    user_name: 'Ayu',
    user_email: 'ayu@x.test',
    target_type: 'thread',
    target_id: SAMPLE_CLASS_ID,
    target_author_id: null,
    reason: 'spam',
    details: 'Spam',
    target_excerpt: 'Spam',
  },
  order_awaiting_payment: {
    ...BASE_ORDER,
    expires_at: '2026-12-07T00:00:00Z',
    payment_url: 'https://pay.example/x',
  },
  order_paid: {
    ...BASE_ORDER,
    paid_at: '2026-12-06T00:00:00Z',
    payment_method: 'BC',
  },
  order_expired: BASE_ORDER,
  order_failed: BASE_ORDER,
  merchant_registered: { owner_name: 'Bambang', store_name: 'Studio Sipil' },
  merchant_new_sale: {
    order_number: 'ORD-1',
    buyer_name: 'Ayu',
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    paid_at: '2026-12-06T00:00:00Z',
    items: [{ title: 'Kelas', type: 'kelas', amount: 100000 }],
    net_total: 100000,
    settlement_date: '2026-12-09',
  },
  merchant_weekly_report: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    week_start: '2026-11-30',
    week_end: '2026-12-06',
    revenue: 100000,
    previous_revenue: 50000,
    transactions: 2,
    buyers: 2,
    top_items: [],
    new_reviews: 0,
    average_rating: null,
    withdrawable_balance: 100000,
  },
  merchant_level_result: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    month: '2026-11',
    revenue: 100000,
    level_before: 'basic',
    level_after: 'silver',
  },
  merchant_inactivity_warning: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    quiet_months: ['2026-10', '2026-11'],
    deadline_month: '2026-12',
  },
  merchant_items_removed: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    removed_count: 2,
  },
  merchant_balance_settled: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    amount: 100000,
    order_count: 1,
    settled_at: '2026-12-06T00:00:00Z',
  },
  withdrawal_code: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    code: '123456',
    amount: 100000,
    fee_amount: 5000,
    bank_name: 'BCA',
    masked_account_number: '•••• 1234',
    account_holder_name: 'Bambang',
    expires_at: '2026-12-06T00:10:00Z',
  },
  withdrawal_requested: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    amount: 100000,
    fee_amount: 5000,
    bank_name: 'BCA',
    masked_account_number: '•••• 1234',
    account_holder_name: 'Bambang',
    requested_at: '2026-12-06T00:00:00Z',
  },
  withdrawal_succeeded: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    amount: 100000,
    fee_amount: 5000,
    destination: 'BCA •••• 1234',
    requested_at: '2026-12-06T00:00:00Z',
  },
  withdrawal_failed: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    amount: 100000,
    fee_amount: 5000,
    destination: 'BCA •••• 1234',
    requested_at: '2026-12-06T00:00:00Z',
  },
  merchant_new_applicant: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    applicant_name: 'Fajar',
    job_title: 'Mentor AutoCAD',
    applied_at: '2026-12-06T00:00:00Z',
  },
  pro_expiring: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    end_date: '2026-12-31',
  },
  pro_not_renewed: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    end_date: '2026-12-31',
  },
  pro_ended: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    end_date: '2026-12-31',
  },
  pro_awaiting_payment: {
    ...BASE_PRO,
    expires_at: '2026-12-07T00:00:00Z',
    payment_url: 'https://pay.example/pro',
  },
  pro_paid: {
    ...BASE_PRO,
    paid_at: '2026-12-06T00:00:00Z',
    payment_method: 'NQ',
    pro_until: '2027-03-06',
  },
  pro_failed: BASE_PRO,
  payout_account_changed: {
    owner_name: 'Bambang',
    store_name: 'Studio Sipil',
    action: 'added',
    bank_name: 'BCA',
    masked_account_number: '•••• 1234',
    account_holder_name: 'Bambang',
    changed_at: '2026-12-06T00:00:00Z',
  },
  password_changed: {
    user_name: 'Ayu',
    email: 'ayu@x.test',
    changed_at: '2026-12-06T00:00:00Z',
  },
  password_reset: {
    user_name: 'Ayu',
    reset_token: 'secret-reset-token',
    expires_at: '2026-12-06T01:00:00Z',
  },
  application_submitted: BASE_APP,
  interview_scheduled: {
    ...BASE_APP,
    interview_at: '2026-12-09T03:00:00Z',
    interview_url: null,
    rescheduled: false,
  },
  application_accepted: { ...BASE_APP, class_title: 'AutoCAD Dasar' },
  application_rejected: BASE_APP,
  meeting_created: BASE_MEETING,
  meeting_updated: BASE_MEETING,
  meeting_cancelled: BASE_MEETING,
  meeting_reminder: BASE_MEETING,
  meeting_mentor_reminder: BASE_MEETING,
  submission_graded: {
    learner_name: 'Ayu',
    class_title: 'AutoCAD Dasar',
    assignment_title: 'Tugas 1',
    score: 90,
    max_score: null,
    graded_at: '2026-12-06T00:00:00Z',
    feedback: null,
    class_id: SAMPLE_CLASS_ID,
    class_type: 'video',
  },
  certificate_issued: {
    learner_name: 'Ayu',
    class_title: 'AutoCAD Dasar',
    certificate_number: 'PP-CERT-2026-0001',
    store_name: 'Studio Sipil',
    issued_at: '2026-12-06T00:00:00Z',
    certificate_id: SAMPLE_CERT_ID,
  },
  class_tutor_assigned: {
    mentor_name: 'Rexi',
    class_title: 'AutoCAD Dasar',
    store_name: 'Studio Sipil',
    role: 'lead',
  },
  class_announcement: {
    recipient_name: 'Ayu',
    audience: 'learner',
    class_title: 'AutoCAD Dasar',
    author_name: 'Studio Sipil',
    title: 'Jadwal Ujian',
    excerpt: 'Ujian dimulai Senin.',
    class_id: SAMPLE_CLASS_ID,
    class_type: 'live-bootcamp',
  },
};

function makeEmail<K extends EmailKind>(
  kind: K,
  overrides?: Partial<EmailPayloads[K]>,
): EmailToQueue {
  return {
    kind,
    to: 'user@example.test',
    userId: SAMPLE_USER_ID,
    dedupeKey: `${kind}:1`,
    payload: { ...PAYLOADS[kind], ...overrides },
  } as EmailToQueue;
}

describe('buildCompanionNotification', () => {
  const allowlist = new Set<string>(COMPANION_NOTIFICATION_TYPES);
  const excludedKinds = emailKinds.filter((kind) => !allowlist.has(kind));

  it('classifies all 43 EmailKinds strictly into 16 allowlisted and 27 excluded', () => {
    expect(COMPANION_NOTIFICATION_TYPES).toHaveLength(16);
    expect(excludedKinds).toHaveLength(27);
  });

  it.each(excludedKinds)(
    'returns null for excluded email-only kind %s',
    (kind) => {
      expect(buildCompanionNotification(makeEmail(kind))).toBeNull();
    },
  );

  it.each(COMPANION_NOTIFICATION_TYPES)(
    'produces companion-safe Indonesian kamu copy for allowlisted kind %s',
    (kind) => {
      const draft = buildCompanionNotification(makeEmail(kind));
      expect(draft).not.toBeNull();
      expect(draft!.type).toBe(kind);
      expect(draft!.title.trim()).not.toBe('');
      expect(draft!.body.trim()).not.toBe('');
      expect(draft!.deepLinkPath.startsWith('/')).toBe(true);
      const combined = `${draft!.title} ${draft!.body}`;
      expect(combined).not.toMatch(/\bAnda\b/);
      expect(combined).not.toMatch(/Rp\s?\d|ORD-|PRO-|pembayaran|transaksi/i);
    },
  );

  it('uses strictly access-ready non-commerce wording for order_paid', () => {
    const draft = buildCompanionNotification(makeEmail('order_paid'));
    expect(draft).toEqual({
      type: 'order_paid',
      title: 'Akses belajar baru tersedia',
      body: 'Materi kelas atau produk digital baru kamu sudah bisa dibuka di Portal Saya.',
      deepLinkPath: '/portal-saya',
      refType: null,
      refId: null,
    });
  });

  it.each([
    'meeting_created',
    'meeting_updated',
    'meeting_cancelled',
    'meeting_reminder',
  ] as const)(
    'links %s to the class page and keeps the meeting as its reference',
    (kind) => {
      expect(buildCompanionNotification(makeEmail(kind))).toMatchObject({
        deepLinkPath: `/bootcamp/${SAMPLE_CLASS_ID}`,
        refType: 'meeting',
        refId: SAMPLE_MEETING_ID,
      });
    },
  );

  it('routes deep links accurately with safe /portal-saya fallbacks when optional IDs are absent', () => {
    expect(
      buildCompanionNotification(makeEmail('certificate_issued'))?.deepLinkPath,
    ).toBe('/profile?tab=sertifikat');
    expect(
      buildCompanionNotification(
        makeEmail('meeting_reminder', { class_id: undefined }),
      )?.deepLinkPath,
    ).toBe('/portal-saya');
    expect(
      buildCompanionNotification(makeEmail('submission_graded'))?.deepLinkPath,
    ).toBe(`/kelas/${SAMPLE_CLASS_ID}`);
    expect(
      buildCompanionNotification(
        makeEmail('submission_graded', { class_type: 'live-bootcamp' }),
      )?.deepLinkPath,
    ).toBe(`/bootcamp/${SAMPLE_CLASS_ID}`);
    expect(
      buildCompanionNotification(
        makeEmail('submission_graded', { class_id: undefined }),
      )?.deepLinkPath,
    ).toBe('/portal-saya');
    expect(
      buildCompanionNotification(makeEmail('class_announcement'))?.deepLinkPath,
    ).toBe(`/bootcamp/${SAMPLE_CLASS_ID}`);
    expect(
      buildCompanionNotification(
        makeEmail('class_announcement', { audience: 'tutor' }),
      )?.deepLinkPath,
    ).toBe('/mentor/diskusi');
    expect(
      buildCompanionNotification(
        makeEmail('class_announcement', { audience: 'merchant' }),
      )?.deepLinkPath,
    ).toBe('/merchant/dashboard');
    expect(
      buildCompanionNotification(makeEmail('meeting_mentor_reminder'))
        ?.deepLinkPath,
    ).toBe('/mentor/dashboard');
    expect(
      buildCompanionNotification(makeEmail('class_tutor_assigned'))
        ?.deepLinkPath,
    ).toBe('/mentor/kelas');
    expect(
      buildCompanionNotification(makeEmail('merchant_new_applicant'))
        ?.deepLinkPath,
    ).toBe('/merchant/dashboard');
    expect(
      buildCompanionNotification(makeEmail('password_changed'))?.deepLinkPath,
    ).toBe('/settings/security');
  });
});

describe('queueEmails fan-out integration', () => {
  function recordingManager(preferences: Record<string, unknown>[] = []) {
    const inserts: Array<{ target: unknown; rows: unknown[] }> = [];
    const manager = {
      query: jest.fn().mockResolvedValue(preferences),
      createQueryBuilder: jest.fn(() => {
        let target: unknown;
        let rows: unknown[] = [];
        const builder = {
          insert: jest.fn().mockReturnThis(),
          into: jest.fn((entity: unknown) => {
            target = entity;
            return builder;
          }),
          values: jest.fn((values: unknown[]) => {
            rows = values;
            return builder;
          }),
          orIgnore: jest.fn().mockReturnThis(),
          execute: jest.fn(async () => {
            inserts.push({ target, rows });
          }),
        };
        return builder;
      }),
    } as unknown as EntityManager;
    return { manager, inserts };
  }

  it('fans out enabled allowlisted events into notifications and push_outbox with matching notification_id', async () => {
    const { manager, inserts } = recordingManager();

    await queueEmails(manager, [
      makeEmail('certificate_issued'),
      makeEmail('merchant_new_sale'),
      makeEmail('password_reset'),
      makeEmail('pro_paid'),
    ]);

    const emailInsert = inserts.find((entry) => entry.target === EmailOutbox);
    const notifInsert = inserts.find((entry) => entry.target === Notification);
    const pushInsert = inserts.find((entry) => entry.target === PushOutbox);

    expect(emailInsert?.rows).toHaveLength(4);
    expect(notifInsert?.rows).toHaveLength(1);
    expect(pushInsert?.rows).toHaveLength(1);

    const notif = notifInsert!.rows[0] as Record<string, unknown>;
    const push = pushInsert!.rows[0] as Record<string, unknown>;
    expect(notif).toMatchObject({
      userId: SAMPLE_USER_ID,
      type: 'certificate_issued',
      deepLinkPath: '/profile?tab=sertifikat',
      dedupeKey: 'certificate_issued:1',
      refType: 'certificate',
      refId: SAMPLE_CERT_ID,
    });
    expect(push).toMatchObject({
      userId: SAMPLE_USER_ID,
      kind: 'certificate_issued',
      dedupeKey: 'certificate_issued:1',
      deepLinkPath: '/profile?tab=sertifikat',
      status: 'pending',
      data: {
        type: 'certificate_issued',
        deep_link_path: '/profile?tab=sertifikat',
        notification_id: notif.id,
        ref_type: 'certificate',
        ref_id: SAMPLE_CERT_ID,
      },
    });
  });

  it('does not fan out when user opted out of the preference or has no userId', async () => {
    const { manager, inserts } = recordingManager([
      { user_id: SAMPLE_USER_ID, email_order_paid: false },
    ]);

    await queueEmails(manager, [
      makeEmail('order_paid'),
      { ...makeEmail('certificate_issued'), userId: null },
    ]);

    expect(inserts.some((entry) => entry.target === Notification)).toBe(false);
    expect(inserts.some((entry) => entry.target === PushOutbox)).toBe(false);
  });
});
