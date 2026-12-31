import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Schedules status checks of unpaid DOKU orders, so a payment is found even
 * when its notification never arrives. Orders that are still open, or expired
 * in the last 7 days, are scheduled now; an order that was ever paid is left
 * alone. Safe to re-run.
 */
export class AddOrderPaymentCheck1795620000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_check_due_at timestamp`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_orders_payment_check_due
        ON orders (payment_check_due_at) WHERE payment_check_due_at IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE orders SET payment_check_due_at = now()
      WHERE payment_provider = 'doku' AND payment_gateway_ref IS NOT NULL
        AND status <> 'paid' AND paid_at IS NULL AND deleted_at IS NULL
        AND expires_at > now() - interval '7 days'
        AND payment_check_due_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_orders_payment_check_due`,
    );
    await queryRunner.query(
      `ALTER TABLE orders DROP COLUMN IF EXISTS payment_check_due_at`,
    );
  }
}
