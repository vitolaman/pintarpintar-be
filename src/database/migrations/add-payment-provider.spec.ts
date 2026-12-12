import { QueryRunner } from 'typeorm';
import { AddPaymentProvider1795590000000 } from './pintar-pintar/1795590000000-add-payment-provider';

describe('AddPaymentProvider1795590000000', () => {
  const run = async (step: 'up' | 'down', tooLong = 0) => {
    const query = jest.fn(async (sql: string) =>
      sql.includes('AS too_long') ? [{ too_long: tooLong }] : undefined,
    );
    await new AddPaymentProvider1795590000000()[step]({
      query,
    } as unknown as QueryRunner);
    return query.mock.calls.map(([sql]) => sql);
  };

  it('changes both payment tables without rewriting rows', async () => {
    const statements = (await run('up')).join('\n');
    for (const table of ['orders', 'pro_transactions']) {
      expect(statements).toContain(`ALTER TABLE ${table}\n`);
      expect(statements).toContain(`chk_${table}_payment_provider`);
    }
    expect(statements).not.toMatch(/\bUPDATE\b/);
  });

  it('refuses to cut stored DOKU channel ids on down()', async () => {
    await expect(run('down', 2)).rejects.toThrow(/2 rows/);
    await expect(run('down')).resolves.toHaveLength(4);
  });
});
