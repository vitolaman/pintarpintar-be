import { ApiProperty } from '@nestjs/swagger';

export const paymentOptionCodes = [
  'qris',
  'va_bca',
  'va_other',
  'ovo',
  'shopeepay',
  'dana',
  'linkaja',
] as const;
export type PaymentOptionCode = (typeof paymentOptionCodes)[number];

interface OptionRule {
  code: PaymentOptionCode;
  label: string;
  channels: readonly string[];
  // DOKU's price before PPN: rupiah, or hundredths of a percent of the total.
  flatFee?: number;
  percentFeeBps?: number;
  // Largest total DOKU accepts for the channel, in rupiah.
  maximum?: number;
}

// DOKU's public prices and limits, read 2026-12-12 (doku.com/pricing and
// docs.doku.com requirements-and-limitations). Where DOKU publishes a range,
// this is its lowest rate, so no buyer pays more than the real fee. Replace
// them with the contract rates (dashboard: Settings > Fee Scheme).
// QRIS adds nothing to the price: Bank Indonesia forbids charging its buyers.
const OPTION_RULES: readonly OptionRule[] = [
  {
    code: 'qris',
    label: 'QRIS',
    channels: ['QRIS'],
    maximum: 10_000_000,
  },
  {
    code: 'va_bca',
    label: 'BCA Virtual Account',
    channels: ['VIRTUAL_ACCOUNT_BCA'],
    flatFee: 4_500,
    maximum: 50_000_000,
  },
  {
    code: 'va_other',
    label: 'Virtual Account bank lain',
    channels: [
      'VIRTUAL_ACCOUNT_BANK_MANDIRI',
      'VIRTUAL_ACCOUNT_BRI',
      'VIRTUAL_ACCOUNT_BNI',
      'VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI',
      'VIRTUAL_ACCOUNT_BANK_PERMATA',
      'VIRTUAL_ACCOUNT_BANK_CIMB',
      'VIRTUAL_ACCOUNT_BANK_DANAMON',
      'VIRTUAL_ACCOUNT_DOKU',
    ],
    flatFee: 4_000,
    maximum: 50_000_000,
  },
  {
    code: 'ovo',
    label: 'OVO',
    channels: ['EMONEY_OVO'],
    percentFeeBps: 200,
    maximum: 20_000_000,
  },
  {
    code: 'shopeepay',
    label: 'ShopeePay',
    channels: ['EMONEY_SHOPEE_PAY'],
    percentFeeBps: 200,
    maximum: 20_000_000,
  },
  {
    code: 'dana',
    label: 'DANA',
    channels: ['EMONEY_DANA'],
    percentFeeBps: 150,
    maximum: 20_000_000,
  },
  {
    code: 'linkaja',
    label: 'LinkAja',
    channels: ['EMONEY_LINKAJA'],
    percentFeeBps: 200,
    maximum: 20_000_000,
  },
];

const PPN_PERCENT = 11;

export interface PaymentOption {
  code: PaymentOptionCode;
  label: string;
  channels: readonly string[];
  fee: number;
  // The amount the buyer pays, including the fee.
  total: number;
}

/** The options a buyer can use to pay `total` rupiah; none for a free order. */
export function paymentOptionsFor(total: number): PaymentOption[] {
  if (total <= 0) return [];
  return OPTION_RULES.map((rule) => {
    const fee = buyerFee(rule, total);
    return { rule, fee, total: total + fee };
  })
    .filter(({ rule, total }) => total <= (rule.maximum ?? Infinity))
    .map(({ rule: { code, label, channels }, fee, total }) => ({
      code,
      label,
      channels,
      fee,
      total,
    }));
}

/**
 * What the buyer adds so that the total, less DOKU's fee and the PPN on it,
 * still covers `total`. DOKU takes a percentage fee from the amount paid,
 * which includes this fee. Whole-number arithmetic, rounded up.
 */
function buyerFee(rule: OptionRule, total: number): number {
  if (rule.flatFee) {
    return Math.ceil((rule.flatFee * (100 + PPN_PERCENT)) / 100);
  }
  if (rule.percentFeeBps) {
    const taken = rule.percentFeeBps * (100 + PPN_PERCENT);
    return Math.ceil((total * taken) / (1_000_000 - taken));
  }
  return 0;
}

/** A payment option as the API returns it. */
export class PaymentOptionResponseDto {
  @ApiProperty({ enum: paymentOptionCodes, example: 'va_bca' })
  code: PaymentOptionCode;

  @ApiProperty({ example: 'BCA Virtual Account' })
  label: string;

  @ApiProperty({
    example: 4995,
    description: 'Biaya pembayaran the buyer adds; always 0 for QRIS',
  })
  fee_amount: number;

  @ApiProperty({
    example: 552995,
    description: 'Amount to pay with this option, including its fee',
  })
  total_amount: number;
}

export function toPaymentOptionResponse(
  option: PaymentOption,
): PaymentOptionResponseDto {
  return {
    code: option.code,
    label: option.label,
    fee_amount: option.fee,
    total_amount: option.total,
  };
}

export const PAYMENT_OPTIONS_DESCRIPTION =
  'Ways to pay with their fees; send the chosen code as `payment_option`. Empty when the payment page offers the methods itself or nothing is due. `total_amount` beside this list excludes the fee';

export const PAYMENT_OPTION_DESCRIPTION =
  'Code of the chosen entry of `payment_options`; required at checkout when the preview lists any, ignored by the preview';
