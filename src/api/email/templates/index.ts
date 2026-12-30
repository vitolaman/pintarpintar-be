import { applicationAccepted } from './application-accepted.template';
import { applicationRejected } from './application-rejected.template';
import { applicationSubmitted } from './application-submitted.template';
import { certificateIssued } from './certificate-issued.template';
import { classAnnouncement } from './class-announcement.template';
import { classTutorAssigned } from './class-tutor-assigned.template';
import { interviewScheduled } from './interview-scheduled.template';
import { EmailUrls, FrontendPath, layout, RenderedEmail } from './layout';
import {
  meetingCancelled,
  meetingCreated,
  meetingUpdated,
} from './meeting.template';
import {
  meetingMentorReminder,
  meetingReminder,
} from './meeting-reminder.template';
import { merchantBalanceSettled } from './merchant-balance-settled.template';
import { merchantInactivityWarning } from './merchant-inactivity-warning.template';
import { merchantItemsRemoved } from './merchant-items-removed.template';
import { merchantLevelResult } from './merchant-level-result.template';
import { merchantNewApplicant } from './merchant-new-applicant.template';
import { merchantNewSale } from './merchant-new-sale.template';
import { merchantRegistered } from './merchant-registered.template';
import { merchantWeeklyReport } from './merchant-weekly-report.template';
import { orderAwaitingPayment } from './order-awaiting-payment.template';
import { orderExpired } from './order-expired.template';
import { orderFailed } from './order-failed.template';
import { orderPaid } from './order-paid.template';
import type { EmailKind, EmailPayloads } from './payloads';
import { passwordChanged } from './password-changed.template';
import { proEnded, proExpiring, proNotRenewed } from './pro-expiry.template';
import {
  proAwaitingPayment,
  proFailed,
  proPaid,
} from './pro-subscription.template';
import { passwordReset } from './password-reset.template';
import { payoutAccountChanged } from './payout-account-changed.template';
import { submissionGraded } from './submission-graded.template';
import type { EmailTemplate } from './template';
import {
  withdrawalFailed,
  withdrawalSucceeded,
} from './withdrawal-outcome.template';
import { withdrawalCode } from './withdrawal-code.template';
import { withdrawalRequested } from './withdrawal-requested.template';
import {
  internalCertificationRequest,
  internalCommunityReport,
  internalHelpTicket,
  internalMerchantProRequest,
  internalMerchantRegistrationRequest,
} from './internal-request.template';

const TEMPLATES: { [K in EmailKind]: EmailTemplate<EmailPayloads[K]> } = {
  internal_help_ticket: internalHelpTicket,
  internal_merchant_pro_request: internalMerchantProRequest,
  internal_merchant_registration_request: internalMerchantRegistrationRequest,
  internal_certification_request: internalCertificationRequest,
  internal_community_report: internalCommunityReport,
  order_awaiting_payment: orderAwaitingPayment,
  order_paid: orderPaid,
  order_expired: orderExpired,
  order_failed: orderFailed,
  merchant_new_sale: merchantNewSale,
  merchant_registered: merchantRegistered,
  merchant_weekly_report: merchantWeeklyReport,
  merchant_level_result: merchantLevelResult,
  merchant_inactivity_warning: merchantInactivityWarning,
  merchant_items_removed: merchantItemsRemoved,
  merchant_balance_settled: merchantBalanceSettled,
  withdrawal_code: withdrawalCode,
  withdrawal_requested: withdrawalRequested,
  withdrawal_succeeded: withdrawalSucceeded,
  withdrawal_failed: withdrawalFailed,
  merchant_new_applicant: merchantNewApplicant,
  pro_expiring: proExpiring,
  pro_not_renewed: proNotRenewed,
  pro_ended: proEnded,
  pro_awaiting_payment: proAwaitingPayment,
  pro_paid: proPaid,
  pro_failed: proFailed,
  payout_account_changed: payoutAccountChanged,
  password_changed: passwordChanged,
  password_reset: passwordReset,
  application_submitted: applicationSubmitted,
  interview_scheduled: interviewScheduled,
  application_accepted: applicationAccepted,
  application_rejected: applicationRejected,
  meeting_created: meetingCreated,
  meeting_updated: meetingUpdated,
  meeting_cancelled: meetingCancelled,
  meeting_reminder: meetingReminder,
  meeting_mentor_reminder: meetingMentorReminder,
  submission_graded: submissionGraded,
  certificate_issued: certificateIssued,
  class_tutor_assigned: classTutorAssigned,
  class_announcement: classAnnouncement,
};

export const emailKinds = Object.keys(TEMPLATES) as EmailKind[];

/**
 * Payload fields that must not stay stored after delivery; they are removed
 * when the email is sent, failed or discarded.
 */
export const SENSITIVE_PAYLOAD_FIELDS: Partial<Record<EmailKind, string[]>> = {
  password_reset: ['reset_token'],
  withdrawal_code: ['code'],
  internal_help_ticket: ['user_name', 'user_email', 'message'],
  internal_merchant_pro_request: ['user_name', 'user_email', 'message'],
  internal_merchant_registration_request: [
    'user_name',
    'user_email',
    'message',
  ],
  internal_certification_request: [
    'user_name',
    'user_email',
    'organization_name',
    'organization_profile',
    'organization_email',
    'organization_phone',
  ],
  internal_community_report: [
    'user_name',
    'user_email',
    'details',
    'target_excerpt',
  ],
};

export function isEmailKind(kind: string): kind is EmailKind {
  return Object.prototype.hasOwnProperty.call(TEMPLATES, kind);
}

/** Renders a queued email. */
export function renderEmail<K extends EmailKind>(
  kind: K,
  payload: EmailPayloads[K],
  urls: EmailUrls,
): RenderedEmail {
  const template = TEMPLATES[kind] as EmailTemplate<EmailPayloads[K]>;
  const link = (path: FrontendPath) => `${urls.frontend}${path}`;
  return layout(template(payload, link), urls);
}

export type { EmailKind, EmailPayloads } from './payloads';
