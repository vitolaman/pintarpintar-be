import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Withdrawal codes: a merchant's request for a code fixes the amount and the
 * payout account; the withdrawal is created only when the emailed code is sent
 * back. Only a hash of the code is stored. One open verification per merchant
 * (not used and not replaced). No rows are inserted. Safe to re-run.
 */
export class CreateMerchantWithdrawalVerifications1795610000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS merchant_withdrawal_verifications (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        merchant_id uuid NOT NULL REFERENCES merchants (id) ON DELETE RESTRICT,
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
        payout_account_id uuid NOT NULL REFERENCES merchant_payout_accounts (id) ON DELETE RESTRICT,
        amount numeric NOT NULL,
        code_hash char(64) NOT NULL,
        expires_at timestamptz NOT NULL,
        attempts integer NOT NULL DEFAULT 0,
        sends integer NOT NULL DEFAULT 1,
        last_sent_at timestamptz NOT NULL,
        used_at timestamptz,
        replaced_at timestamptz,
        payout_id uuid REFERENCES merchant_payouts (id) ON DELETE RESTRICT,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        deleted_at timestamp,
        CONSTRAINT chk_merchant_withdrawal_verifications_amount CHECK (amount > 0),
        CONSTRAINT chk_merchant_withdrawal_verifications_attempts CHECK (attempts >= 0),
        CONSTRAINT chk_merchant_withdrawal_verifications_sends CHECK (sends >= 1),
        CONSTRAINT chk_merchant_withdrawal_verifications_used
          CHECK ((used_at IS NULL) = (payout_id IS NULL))
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_merchant_withdrawal_verifications_open ON merchant_withdrawal_verifications (merchant_id) WHERE used_at IS NULL AND replaced_at IS NULL AND deleted_at IS NULL',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_merchant_withdrawal_verifications_payout ON merchant_withdrawal_verifications (payout_id) WHERE payout_id IS NOT NULL',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_merchant_withdrawal_verifications_user ON merchant_withdrawal_verifications (user_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_merchant_withdrawal_verifications_account ON merchant_withdrawal_verifications (payout_account_id)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS merchant_withdrawal_verifications',
    );
  }
}
