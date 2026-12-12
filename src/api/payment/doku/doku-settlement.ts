// DOKU's settlement time per channel in working days, read 2026-12-12 from
// docs.doku.com/accept-payments/finance-and-settlement/settlement-time.
const WORKING_DAYS: Record<string, number> = {
  QRIS: 1,
  VIRTUAL_ACCOUNT_BCA: 2,
  VIRTUAL_ACCOUNT_DOKU: 2,
  VIRTUAL_ACCOUNT_BANK_MANDIRI: 1,
  VIRTUAL_ACCOUNT_BRI: 1,
  VIRTUAL_ACCOUNT_BNI: 1,
  VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI: 1,
  VIRTUAL_ACCOUNT_BANK_PERMATA: 1,
  VIRTUAL_ACCOUNT_BANK_CIMB: 1,
  VIRTUAL_ACCOUNT_BANK_DANAMON: 1,
  EMONEY_OVO: 2,
  EMONEY_SHOPEE_PAY: 2,
  EMONEY_DANA: 2,
  EMONEY_LINKAJA: 1,
};
// The longest published time, for a channel not listed above.
const FALLBACK_WORKING_DAYS = 4;

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The Asia/Jakarta date (`YYYY-MM-DD`) DOKU settles a payment made at
 * `paidAt`. Weekends are skipped. National holidays are not known here, so
 * the date can be early around them.
 */
export function dokuSettlementDate(
  channel: string | null,
  paidAt: Date,
): string {
  let remaining = WORKING_DAYS[channel ?? ''] ?? FALLBACK_WORKING_DAYS;
  // Shifted so that the UTC fields read as Jakarta wall time.
  let day = new Date(paidAt.getTime() + JAKARTA_OFFSET_MS);
  while (remaining > 0) {
    day = new Date(day.getTime() + DAY_MS);
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) remaining -= 1;
  }
  return day.toISOString().slice(0, 10);
}
