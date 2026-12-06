import { QueryRunner } from 'typeorm';
import { CreatePushAndExtendNotifications1795580000000 } from './pintar-pintar/1795580000000-create-push-and-extend-notifications';

describe('CreatePushAndExtendNotifications1795580000000', () => {
  const run = async (step: 'up' | 'down') => {
    const query = jest.fn();
    await new CreatePushAndExtendNotifications1795580000000()[step]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => (sql as string).trim());
  };

  it('uses idempotent DDL statements and indexes every foreign key', async () => {
    const statements = await run('up');
    const joined = statements.join('\n');

    for (const sql of statements) {
      expect(sql).toMatch(
        /^(CREATE TABLE IF NOT EXISTS|CREATE (?:UNIQUE )?INDEX IF NOT EXISTS|ALTER TABLE notifications ADD COLUMN IF NOT EXISTS)/,
      );
    }

    expect(joined).toContain('CREATE TABLE IF NOT EXISTS user_push_tokens');
    expect(joined).toContain('ON user_push_tokens (user_id)');
    expect(joined).toContain('ON user_push_tokens (token)');
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS push_outbox');
    expect(joined).toContain('ON push_outbox (user_id)');
    expect(joined).toContain('ON push_outbox (dedupe_key)');
    expect(joined).toContain('ON notifications (user_id)');
    expect(joined).toContain(
      'ON notifications (user_id, created_at DESC, id DESC)',
    );
    expect(joined).toContain('ON notifications (user_id, is_read)');
    expect(joined).toContain(
      'ON notifications (dedupe_key) WHERE dedupe_key IS NOT NULL',
    );
  });

  it('drops every created index, column, and table cleanly in down()', async () => {
    const down = await run('down');
    for (const sql of down) {
      expect(sql).toMatch(
        /^(DROP INDEX IF EXISTS|DROP TABLE IF EXISTS|ALTER TABLE notifications DROP COLUMN IF EXISTS)/,
      );
    }

    const joined = down.join('\n');
    expect(joined).toContain('DROP TABLE IF EXISTS push_outbox');
    expect(joined).toContain('DROP TABLE IF EXISTS user_push_tokens');
    expect(joined).toContain('DROP COLUMN IF EXISTS deep_link_path');
    expect(joined).toContain('DROP COLUMN IF EXISTS dedupe_key');
    expect(joined).toContain('DROP COLUMN IF EXISTS read_at');
  });
});
