import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds user_push_tokens and push_outbox for FCM push delivery, and extends
 * notifications with deep_link_path, dedupe_key, read_at, and query/FK indexes.
 * Every statement is guarded for safe startup re-runs, and down reverses up.
 */
export class CreatePushAndExtendNotifications1795580000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS user_push_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        token text NOT NULL,
        platform varchar(16) NOT NULL
          CHECK (platform IN ('android', 'ios')),
        device_id varchar(128) NULL,
        app_id varchar(128) NULL,
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_user_push_tokens_user_id ON user_push_tokens (user_id)',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_user_push_tokens_token ON user_push_tokens (token)',
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS push_outbox (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        kind varchar(64) NOT NULL,
        dedupe_key varchar(200) NOT NULL,
        title varchar(255) NOT NULL,
        body text NOT NULL,
        deep_link_path varchar(500) NOT NULL,
        data jsonb NOT NULL DEFAULT '{}'::jsonb,
        status varchar(16) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'claimed', 'sent', 'failed', 'discarded')),
        attempts int NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        claimed_at timestamptz NULL,
        expires_at timestamptz NOT NULL,
        last_error varchar(500) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_push_outbox_user_id ON push_outbox (user_id)',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_push_outbox_dedupe_key ON push_outbox (dedupe_key)',
    );
    await queryRunner.query(
      "CREATE INDEX IF NOT EXISTS idx_push_outbox_due ON push_outbox (next_attempt_at, created_at, id) WHERE status IN ('pending', 'claimed')",
    );
    await queryRunner.query(
      "CREATE INDEX IF NOT EXISTS idx_push_outbox_cleanup ON push_outbox (created_at) WHERE status IN ('sent', 'failed', 'discarded')",
    );

    await queryRunner.query(
      'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS deep_link_path varchar(500) NULL',
    );
    await queryRunner.query(
      'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key varchar(200) NULL',
    );
    await queryRunner.query(
      'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at timestamptz NULL',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications (user_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_at DESC, id DESC) WHERE deleted_at IS NULL',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications (user_id, is_read) WHERE deleted_at IS NULL',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedupe_key ON notifications (dedupe_key) WHERE dedupe_key IS NOT NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS uq_notifications_dedupe_key');
    await queryRunner.query('DROP INDEX IF EXISTS idx_notifications_user_read');
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_notifications_user_created',
    );
    await queryRunner.query('DROP INDEX IF EXISTS idx_notifications_user_id');
    await queryRunner.query(
      'ALTER TABLE notifications DROP COLUMN IF EXISTS read_at',
    );
    await queryRunner.query(
      'ALTER TABLE notifications DROP COLUMN IF EXISTS dedupe_key',
    );
    await queryRunner.query(
      'ALTER TABLE notifications DROP COLUMN IF EXISTS deep_link_path',
    );

    await queryRunner.query('DROP INDEX IF EXISTS idx_push_outbox_cleanup');
    await queryRunner.query('DROP INDEX IF EXISTS idx_push_outbox_due');
    await queryRunner.query('DROP INDEX IF EXISTS uq_push_outbox_dedupe_key');
    await queryRunner.query('DROP INDEX IF EXISTS idx_push_outbox_user_id');
    await queryRunner.query('DROP TABLE IF EXISTS push_outbox');

    await queryRunner.query('DROP INDEX IF EXISTS uq_user_push_tokens_token');
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_user_push_tokens_user_id',
    );
    await queryRunner.query('DROP TABLE IF EXISTS user_push_tokens');
  }
}
