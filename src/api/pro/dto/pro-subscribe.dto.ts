import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmpty, IsIn, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import {
  PAYMENT_OPTIONS_DESCRIPTION,
  PAYMENT_OPTION_DESCRIPTION,
  PaymentOptionCode,
  PaymentOptionResponseDto,
  paymentOptionCodes,
} from '~/api/payment/payment-options';

// Pro has no discount codes yet. A code is refused rather than ignored, so a
// merchant never expects a discount and is charged the full price.
export const PRO_CODE_NOT_APPLICABLE =
  'Discount codes do not apply to Pro subscriptions';

export class ProSubscribeRequestDto {
  @ApiProperty({
    format: 'uuid',
    description: 'The Pro plan ID to subscribe to',
  })
  @IsUUID()
  @IsNotEmpty()
  plan_id: string;

  @ApiPropertyOptional({
    description:
      'Leave out, or send null or an empty string: Pro has no discount codes, so any other value is a 400',
  })
  // An empty promo field (null, "" or spaces) means no code was entered.
  @Transform(({ value }) =>
    value === null || (typeof value === 'string' && value.trim() === '')
      ? undefined
      : value,
  )
  @IsOptional()
  @IsEmpty({ message: PRO_CODE_NOT_APPLICABLE })
  code?: string;

  @ApiPropertyOptional({
    enum: paymentOptionCodes,
    description: PAYMENT_OPTION_DESCRIPTION,
  })
  @IsOptional()
  @IsIn(paymentOptionCodes)
  payment_option?: PaymentOptionCode;
}

export class ProSubscriptionCheckoutResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Unique transaction identifier',
  })
  transaction_id: string;

  @ApiProperty({
    description: 'Reference number for this Pro subscription',
    example: 'PRO-20261009-0001',
  })
  transaction_number: string;

  @ApiProperty({
    example: 49000,
    description: 'Price in rupiah',
  })
  amount: number;

  @ApiProperty({
    example: 0,
    description: 'Discount amount in rupiah',
  })
  discount_amount: number;

  @ApiProperty({
    example: 0,
    description: 'Biaya pembayaran: the gateway fee the merchant pays',
  })
  payment_fee_amount: number;

  @ApiProperty({
    example: 49000,
    description: 'Total amount to pay in rupiah, including the payment fee',
  })
  total_amount: number;

  @ApiProperty({
    example: 'pending',
    enum: ['pending', 'paid', 'failed', 'cancelled'],
    description: 'Current status of the subscription',
  })
  status: string;

  @ApiProperty({
    nullable: true,
    description: "The gateway's reference of the payment",
  })
  payment_reference: string | null;

  @ApiProperty({
    nullable: true,
    description: "The gateway's payment page URL",
  })
  payment_url: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When this subscription was initiated',
  })
  created_at: Date;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date-time',
    description: 'When this subscription expires (pending orders)',
  })
  expires_at: Date | null;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date-time',
    description: 'When payment was received',
  })
  paid_at: Date | null;
}

export class ProSubscriptionPreviewDto {
  @ApiProperty({
    format: 'uuid',
  })
  plan_id: string;

  @ApiProperty({
    example: 'Pro Bulanan',
  })
  plan_name: string;

  @ApiProperty({
    example: 1,
  })
  duration_months: number;

  @ApiProperty({
    example: 49000,
  })
  base_price: number;

  @ApiProperty({
    example: 0,
  })
  discount_amount: number;

  @ApiProperty({
    example: 49000,
  })
  total_amount: number;

  @ApiProperty({
    type: [PaymentOptionResponseDto],
    description: PAYMENT_OPTIONS_DESCRIPTION,
  })
  payment_options: PaymentOptionResponseDto[];
}
