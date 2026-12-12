import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLES = ['orders', 'pro_transactions'] as const;

/**
 * Supports a second payment gateway (DOKU): which gateway each order and Pro
 * transaction was opened on, the gateway fee its buyer pays, and room for
 * DOKU's longer channel ids. Existing rows keep a null provider, which means
 * Duitku, so nothing is rewritten. Safe to re-run.
 */
export class AddPaymentProvider1795590000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(`
        ALTER TABLE ${table}
          ADD COLUMN IF NOT EXISTS payment_provider varchar(20),
          ADD COLUMN IF NOT EXISTS payment_fee_amount numeric NOT NULL DEFAULT 0,
          ALTER COLUMN payment_method TYPE varchar(50)
      `);
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_${table}_payment_provider') THEN
            ALTER TABLE ${table} ADD CONSTRAINT chk_${table}_payment_provider
              CHECK (payment_provider IN ('duitku', 'doku'));
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_${table}_payment_fee_amount') THEN
            ALTER TABLE ${table} ADD CONSTRAINT chk_${table}_payment_fee_amount
              CHECK (payment_fee_amount >= 0 AND payment_fee_amount <= total_amount);
          END IF;
        END $$
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      // Cutting a channel id would turn several banks into the same name.
      const [{ too_long }] = await queryRunner.query(
        `SELECT count(*)::integer AS too_long FROM ${table} WHERE length(payment_method) > 20`,
      );
      if (too_long > 0) {
        throw new Error(
          `Cannot shorten ${table}.payment_method: ${too_long} rows hold DOKU channel ids.`,
        );
      }
    }
    for (const table of TABLES) {
      await queryRunner.query(`
        ALTER TABLE ${table}
          DROP CONSTRAINT IF EXISTS chk_${table}_payment_fee_amount,
          DROP CONSTRAINT IF EXISTS chk_${table}_payment_provider,
          DROP COLUMN IF EXISTS payment_fee_amount,
          DROP COLUMN IF EXISTS payment_provider,
          ALTER COLUMN payment_method TYPE varchar(20)
      `);
    }
  }
}
