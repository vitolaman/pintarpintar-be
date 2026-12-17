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

// Short names of the banks grouped in `va_other`. DOKU's own virtual account
// accepts a transfer from any bank, so it reads as "bank lain".
const OTHER_BANK_NAMES: Readonly<Record<string, string>> = {
  VIRTUAL_ACCOUNT_BANK_MANDIRI: 'Mandiri',
  VIRTUAL_ACCOUNT_BRI: 'BRI',
  VIRTUAL_ACCOUNT_BNI: 'BNI',
  VIRTUAL_ACCOUNT_BANK_SYARIAH_MANDIRI: 'BSI',
  VIRTUAL_ACCOUNT_BANK_PERMATA: 'Permata',
  VIRTUAL_ACCOUNT_BANK_CIMB: 'CIMB Niaga',
  VIRTUAL_ACCOUNT_BANK_DANAMON: 'Danamon',
};
const ANY_BANK_CHANNEL = 'VIRTUAL_ACCOUNT_DOKU';

/** Every DOKU channel the fee table offers, in its order. */
export const dokuChannelCodes: readonly string[] = OPTION_RULES.flatMap(
  (rule) => rule.channels,
);

/**
 * The DOKU channels active on the account, read from
 * `DOKU_PAYMENT_METHOD_TYPES` (comma-separated). Null, meaning every channel,
 * when the setting is unset or blank. An unknown code throws and names it, so
 * a typo stops startup instead of silently hiding a method.
 */
export function parseActiveChannels(
  value: string | undefined,
): ReadonlySet<string> | null {
  const codes = (value ?? '')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  if (codes.length === 0) return null;
  const unknown = codes.filter((code) => !dokuChannelCodes.includes(code));
  if (unknown.length > 0) {
    throw new Error(
      `DOKU_PAYMENT_METHOD_TYPES has unknown DOKU channels: ${unknown.join(', ')}. Known channels: ${dokuChannelCodes.join(', ')}`,
    );
  }
  return new Set(codes);
}

export interface PaymentOption {
  code: PaymentOptionCode;
  label: string;
  // The banks of an option that groups several, for the buyer; else null.
  description: string | null;
  // The DOKU channels sent for this option: only the active ones.
  channels: readonly string[];
  fee: number;
  // The amount the buyer pays, including the fee.
  total: number;
}

/**
 * The options a buyer can use to pay `total` rupiah; none for a free order.
 * With `active`, an option keeps only its active channels and is left out
 * when it has none.
 */
export function paymentOptionsFor(
  total: number,
  active: ReadonlySet<string> | null = null,
): PaymentOption[] {
  if (total <= 0) return [];
  return OPTION_RULES.map((rule) => ({
    rule,
    channels: active
      ? rule.channels.filter((channel) => active.has(channel))
      : rule.channels,
  }))
    .filter(({ channels }) => channels.length > 0)
    .map(({ rule, channels }) => {
      const fee = buyerFee(rule, total);
      return { rule, channels, fee, total: total + fee };
    })
    .filter(({ rule, total }) => total <= (rule.maximum ?? Infinity))
    .map(({ rule, channels, fee, total }) => ({
      code: rule.code,
      ...nameOption(rule, channels),
      channels,
      fee,
      total,
    }));
}

/**
 * The label and description of an option with these active channels. The
 * other-bank virtual account names its banks; with a single named bank, that
 * bank becomes the label, because "bank lain" would then be wrong.
 */
function nameOption(
  rule: OptionRule,
  channels: readonly string[],
): { label: string; description: string | null } {
  if (rule.code !== 'va_other') return { label: rule.label, description: null };
  const banks = channels
    .filter((channel) => channel !== ANY_BANK_CHANNEL)
    .map((channel) => OTHER_BANK_NAMES[channel]);
  const anyBank = channels.includes(ANY_BANK_CHANNEL);
  if (banks.length === 1 && !anyBank) {
    return { label: `${banks[0]} Virtual Account`, description: null };
  }
  if (banks.length === 0) return { label: rule.label, description: null };
  return {
    label: rule.label,
    description: indonesianList(anyBank ? [...banks, 'bank lain'] : banks),
  };
}

/** "A", "A dan B", "A, B, dan C". */
function indonesianList(names: string[]): string {
  if (names.length <= 2) return names.join(' dan ');
  return `${names.slice(0, -1).join(', ')}, dan ${names[names.length - 1]}`;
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

  @ApiProperty({
    example: 'Virtual Account bank lain',
    description:
      'Name to show; `va_other` with a single active bank is named after it, e.g. "BRI Virtual Account"',
  })
  label: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example:
      'Mandiri, BRI, BNI, BSI, Permata, CIMB Niaga, Danamon, dan bank lain',
    description:
      'The active banks of `va_other` when it groups several, to show under the label; null for every other option',
  })
  description: string | null;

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
    description: option.description,
    fee_amount: option.fee,
    total_amount: option.total,
  };
}

export const PAYMENT_OPTIONS_DESCRIPTION =
  'Ways to pay with their fees; send the chosen code as `payment_option`. Lists only methods active on the DOKU account. Empty when the payment page offers the methods itself or nothing is due. `total_amount` beside this list excludes the fee';

export const PAYMENT_OPTION_DESCRIPTION =
  'Code of the chosen entry of `payment_options`; required at checkout when the preview lists any, ignored by the preview';
