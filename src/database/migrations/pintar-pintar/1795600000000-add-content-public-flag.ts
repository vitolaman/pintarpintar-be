import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLES = ['videos', 'file_resources'] as const;

/**
 * Lets a class editor mark a chapter video or resource as public. Existing
 * rows become not public, so nothing they show changes. Safe to re-run.
 */
export class AddContentPublicFlag1795600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(
        `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      await queryRunner.query(
        `ALTER TABLE ${table} DROP COLUMN IF EXISTS is_public`,
      );
    }
  }
}
