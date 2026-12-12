import { PaymentStatus } from '../payment-gateway';
import { dokuSettlementDate } from './doku-settlement';

/**
 * The part of DOKU's notification and status bodies this API uses; both have
 * the same shape. DOKU adds fields over time, so the rest is ignored.
 */
export interface DokuPayment {
  invoiceNumber: string;
  // `SUCCESS` is paid. Every other status can still be followed by one,
  // because the buyer may retry on DOKU's page.
  status: string;
  amount: string;
  // Our create request's id.
  reference: string | null;
  channel: string | null;
  date: Date;
}

/** Reads a DOKU body, or returns null when a field this API needs is missing. */
export function readDokuPayment(
  body: unknown,
  now = new Date(),
): DokuPayment | null {
  const { order, transaction, channel } = (body ?? {}) as Record<string, any>;
  const invoiceNumber = text(order?.invoice_number);
  const status = text(transaction?.status);
  const amount = Number(order?.amount);
  if (!invoiceNumber || !status) return null;
  if (order?.amount == null || !Number.isFinite(amount)) return null;
  const date = new Date(text(transaction?.date) ?? NaN);
  return {
    invoiceNumber,
    status,
    amount: String(amount),
    reference: text(transaction?.original_request_id),
    channel: text(channel?.id),
    date: Number.isNaN(date.getTime()) ? now : date,
  };
}

export function toPaymentStatus(payment: DokuPayment): PaymentStatus & {
  amount: string;
} {
  const paid = payment.status === 'SUCCESS';
  return {
    paid,
    amount: payment.amount,
    reference: payment.reference,
    paymentMethod: payment.channel,
    settlementDate: paid
      ? dokuSettlementDate(payment.channel, payment.date)
      : null,
  };
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}
