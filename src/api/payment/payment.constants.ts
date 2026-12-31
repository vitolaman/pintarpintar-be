// Unpaid orders, and their gateway invoices, stay payable for this long.
export const PAYMENT_EXPIRY_MINUTES = 60;

// DOKU asks to wait at least 60 seconds after a payment before a status check.
export const FIRST_PAYMENT_CHECK_MINUTES = 2;

// Duitku, and most DOKU channels, reject payments below this amount (IDR).
export const MINIMUM_PAYMENT_AMOUNT = 10_000;

// Settlement lag when the gateway gives no date: the longest documented
// channel settlement (credit cards, H+4).
export const SETTLEMENT_FALLBACK_DAYS = 4;
