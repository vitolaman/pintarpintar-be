import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { NumberInput } from '~/common/decorator/input.decorator';
import { MerchantWalletResponseDto } from './merchant-wallet-response.dto';

// Rules shown on the merchant balance page.
export const MINIMUM_WITHDRAWAL = 100_000;
export const WITHDRAWAL_FEE = 5_000;

// Withdrawal code rules (owner-approved defaults, 2026-12-30).
export const WITHDRAWAL_CODE_LIFETIME_MS = 10 * 60_000;
export const WITHDRAWAL_CODE_RESEND_AFTER_MS = 60_000;
export const WITHDRAWAL_CODE_MAX_ATTEMPTS = 5;
export const WITHDRAWAL_CODE_MAX_SENDS = 5;

export class RequestWithdrawalCodeDto {
  @NumberInput({
    integer: true,
    min: MINIMUM_WITHDRAWAL,
    max: 10_000_000_000,
    example: 500000,
    description: 'Whole rupiah taken from the settled (withdrawable) balance',
  })
  amount: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description: "Defaults to the merchant's primary payout account",
  })
  @IsOptional()
  @IsUUID()
  payout_account_id?: string;
}

export class WithdrawalCodeResponseDto {
  @ApiProperty({ format: 'uuid' })
  verification_id: string;

  @ApiProperty({
    example: 'bu•••@gmail.com',
    description: 'Where the code was sent, masked',
  })
  email: string;

  @ApiProperty({ description: 'The code stops working at this time' })
  expires_at: Date;

  @ApiProperty({ description: 'A new code can be asked for from this time' })
  resend_available_at: Date;

  @ApiProperty({ example: 4, description: 'New codes that can still be sent' })
  resends_left: number;
}

export class ConfirmWithdrawalDto {
  @ApiProperty({ format: 'uuid', description: 'From the code request' })
  @IsUUID()
  verification_id: string;

  @ApiProperty({
    example: '123456',
    description: 'The 6 digits from the email',
  })
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code: string;
}

export class WithdrawalResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ enum: ['pending', 'success', 'failed'], example: 'pending' })
  status: string;

  @ApiProperty({ example: 500000 })
  amount: number;

  @ApiProperty({ example: WITHDRAWAL_FEE })
  fee_amount: number;

  @ApiProperty({ example: 495000, description: 'Amount minus the fee' })
  transfer_amount: number;

  @ApiProperty({ example: 'BCA •••• 2841 a.n. Budi Santoso' })
  destination: string;

  @ApiProperty()
  requested_at: Date;

  @ApiProperty({ type: MerchantWalletResponseDto })
  wallet: MerchantWalletResponseDto;
}
