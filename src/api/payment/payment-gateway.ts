export const paymentProviders = ['duitku', 'doku'] as const;
export type PaymentProvider = (typeof paymentProviders)[number];

// Length of `payment_method`; DOKU's channel ids reach 36 characters.
export const PAYMENT_METHOD_MAX_LENGTH = 50;

export interface InvoiceRequest {
  // Query parameters added to the configured return URL so the payment page
  // knows what was paid: `order_id` for an order, `type` and
  // `subscription_id` for a Pro transaction.
  returnParams: Record<string, string>;
  orderNumber: string;
  amount: number;
  productDetails: string;
  email: string;
  customerName: string;
  // Net line totals; they must sum to `amount`.
  items: Array<{ name: string; price: number }>;
  // Gateway channels the buyer may use; the gateway's own choice when absent.
  channels?: readonly string[];
}

export interface Invoice {
  reference: string;
  paymentUrl: string;
}

export interface PaymentStatus {
  paid: boolean;
  // Paid amount as reported by the gateway.
  amount: string | null;
  reference: string | null;
  paymentMethod: string | null;
  // `YYYY-MM-DD` on which the gateway settles the payment, when known.
  settlementDate: string | null;
}

/** A gateway's verdict on one payment, from a notification or status check. */
export interface GatewayPayment extends PaymentStatus {
  // Null when no gateway is involved, such as a free Pro plan.
  provider: PaymentProvider | null;
  amount: string;
}

export type GatewayOutcome = 'paid' | 'failed' | 'unchanged';

export interface PaymentGateway {
  /** Throws 503 when a required setting is missing. */
  assertConfigured(): void;
  createInvoice(request: InvoiceRequest): Promise<Invoice>;
  checkStatus(payment: {
    number: string;
    reference: string;
  }): Promise<PaymentStatus>;
}

/**
 * The gateway a stored payment belongs to. Rows without one were written
 * before the column existed, or by an older image, when only Duitku was used.
 */
export function providerOf(payment: {
  paymentProvider: string | null;
}): PaymentProvider {
  return (payment.paymentProvider as PaymentProvider | null) ?? 'duitku';
}
