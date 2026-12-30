import { Column, Entity } from 'typeorm';
import { BaseEntity } from '~/common/entities/base-entity';

/**
 * A withdrawal waiting for the code emailed to the merchant owner. The amount
 * and payout account are fixed when the code is sent, so the code confirms
 * exactly this withdrawal. The code itself is never stored.
 */
@Entity({ name: 'merchant_withdrawal_verifications' })
export class MerchantWithdrawalVerification extends BaseEntity {
  @Column({ name: 'merchant_id', type: 'uuid' })
  merchantId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'payout_account_id', type: 'uuid' })
  payoutAccountId: string;

  // Whole rupiah.
  @Column({ type: 'numeric' })
  amount: string;

  // Hex SHA-256 of `<id>:<code>`.
  @Column({ name: 'code_hash', type: 'char', length: 64 })
  codeHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  // Wrong codes sent; the verification is locked at the limit.
  @Column({ type: 'integer', default: 0 })
  attempts: number;

  // Codes emailed, the first included.
  @Column({ type: 'integer', default: 1 })
  sends: number;

  @Column({ name: 'last_sent_at', type: 'timestamptz' })
  lastSentAt: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  // Set when a newer verification of the same merchant starts.
  @Column({ name: 'replaced_at', type: 'timestamptz', nullable: true })
  replacedAt: Date | null;

  @Column({ name: 'payout_id', type: 'uuid', nullable: true })
  payoutId: string | null;
}
