import { QueryRunner } from 'typeorm';
import { CreateCommunityModeration1795570000000 } from './pintar-pintar/1795570000000-create-community-moderation';

describe('CreateCommunityModeration1795570000000', () => {
  const run = async (step: 'up' | 'down') => {
    const query = jest.fn();
    await new CreateCommunityModeration1795570000000()[step]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql as string);
  };

  it('creates both tables and indexes idempotently with all foreign keys indexed', async () => {
    const statements = await run('up');
    const joined = statements.join('\n');

    for (const sql of statements) {
      expect(sql).toMatch(/IF NOT EXISTS/);
    }
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS community_reports');
    expect(joined).toContain(
      'CREATE TABLE IF NOT EXISTS community_user_blocks',
    );
    for (const index of [
      'idx_community_reports_reporter_id',
      'idx_community_reports_target',
      'idx_community_reports_target_author_id',
      'idx_community_reports_reviewed_by',
      'idx_community_reports_status_created',
      'uq_community_reports_open_reporter_target',
      'idx_community_user_blocks_blocker_id',
      'idx_community_user_blocks_blocked_user_id',
      'uq_community_user_blocks_pair',
    ]) {
      expect(joined).toContain(index);
    }
  });

  it('drops every created index and table cleanly on down()', async () => {
    const statements = await run('down');
    for (const sql of statements) {
      expect(sql).toMatch(/^DROP (INDEX|TABLE) IF EXISTS /);
    }
    expect(statements.at(-1)).toBe('DROP TABLE IF EXISTS community_reports');
  });
});
