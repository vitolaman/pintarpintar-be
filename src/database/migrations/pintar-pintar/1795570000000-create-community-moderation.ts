import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds community_reports (UGC report/moderation queue) and community_user_blocks
 * (per-user block list for immediate feed filtering). Every statement is guarded
 * so startup migrations are safe to re-run, and down drops in reverse order.
 */
export class CreateCommunityModeration1795570000000
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS community_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reporter_id uuid NOT NULL REFERENCES users(id),
        target_type varchar(20) NOT NULL
          CHECK (target_type IN ('thread', 'reply', 'group', 'discussion')),
        target_id uuid NOT NULL,
        target_author_id uuid NULL REFERENCES users(id),
        reason varchar(30) NOT NULL
          CHECK (reason IN ('spam', 'harassment', 'hate_speech', 'inappropriate', 'scam', 'other')),
        details text NULL,
        status varchar(20) NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'reviewed', 'resolved', 'dismissed')),
        reviewed_by uuid NULL REFERENCES users(id),
        reviewed_at timestamptz NULL,
        resolution_note text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz NULL
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_reports_reporter_id ON community_reports (reporter_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_reports_target ON community_reports (target_type, target_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_reports_target_author_id ON community_reports (target_author_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_reports_reviewed_by ON community_reports (reviewed_by)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_reports_status_created ON community_reports (status, created_at DESC)',
    );
    await queryRunner.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_community_reports_open_reporter_target ON community_reports (reporter_id, target_type, target_id) WHERE status = 'open' AND deleted_at IS NULL",
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS community_user_blocks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        blocker_id uuid NOT NULL REFERENCES users(id),
        blocked_user_id uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (blocker_id <> blocked_user_id)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_user_blocks_blocker_id ON community_user_blocks (blocker_id)',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS idx_community_user_blocks_blocked_user_id ON community_user_blocks (blocked_user_id)',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_community_user_blocks_pair ON community_user_blocks (blocker_id, blocked_user_id)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS uq_community_user_blocks_pair',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_user_blocks_blocked_user_id',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_user_blocks_blocker_id',
    );
    await queryRunner.query('DROP TABLE IF EXISTS community_user_blocks');

    await queryRunner.query(
      'DROP INDEX IF EXISTS uq_community_reports_open_reporter_target',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_reports_status_created',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_reports_reviewed_by',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_reports_target_author_id',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_reports_target',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_community_reports_reporter_id',
    );
    await queryRunner.query('DROP TABLE IF EXISTS community_reports');
  }
}
