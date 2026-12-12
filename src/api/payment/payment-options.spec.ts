import { paymentChannelName } from './payment-methods';
import { paymentOptionCodes, paymentOptionsFor } from './payment-options';

const fees = (total: number) =>
  Object.fromEntries(
    paymentOptionsFor(total).map((option) => [option.code, option.fee]),
  );

describe('paymentOptionsFor', () => {
  it('prices every option of a 100000 order', () => {
    expect(fees(100_000)).toEqual({
      qris: 0,
      va_bca: 4995,
      va_other: 4440,
      ovo: 2271,
      shopeepay: 2271,
      dana: 1694,
      linkaja: 2271,
    });
    expect(paymentOptionsFor(100_000).map((o) => o.code)).toEqual([
      ...paymentOptionCodes,
    ]);
  });

  it('adds the fee to the total', () => {
    for (const option of paymentOptionsFor(123_457)) {
      expect(option.total).toBe(123_457 + option.fee);
    }
  });

  // rate x 1.11 of the amount paid, per the rate table.
  it.each([
    ['dana', 0.015],
    ['ovo', 0.02],
  ])('covers what DOKU takes for %s, by less than one rupiah', (code, rate) => {
    for (let total = 10_000; total < 5_000_000; total += 7_919) {
      const option = paymentOptionsFor(total).find((o) => o.code === code)!;
      const left = option.total - option.total * rate * 1.11;
      expect(left).toBeGreaterThanOrEqual(total - 1e-6);
      expect(left).toBeLessThan(total + 1);
    }
  });

  it('charges a QRIS buyer no platform fee, and other buyers theirs', () => {
    const options = Object.fromEntries(
      paymentOptionsFor(102_500, 2_500).map((o) => [o.code, o]),
    );
    expect(options.qris).toMatchObject({
      fee: 0,
      platformFee: 0,
      total: 100_000,
    });
    expect(options.va_bca).toMatchObject({
      fee: 4_995,
      platformFee: 2_500,
      total: 107_495,
    });
    // DOKU takes its percentage from everything paid, the platform fee too.
    expect(options.dana.fee).toBe(1_736);
  });

  it('leaves out an option whose limit the total passes', () => {
    expect(fees(10_000_000)).toHaveProperty('qris', 0);
    expect(fees(10_000_001)).not.toHaveProperty('qris');
    // The limit applies to the amount paid, which includes the fee.
    expect(fees(49_995_005)).toHaveProperty('va_bca');
    expect(fees(49_995_006)).not.toHaveProperty('va_bca');
  });

  it('offers nothing for a free order', () => {
    expect(paymentOptionsFor(0)).toEqual([]);
  });

  it('gives every offered channel its own readable name', () => {
    const channels = paymentOptionsFor(50_000).flatMap((o) => o.channels);
    const names = channels.map((channel) => paymentChannelName(channel));
    expect(new Set(names).size).toBe(channels.length);
    for (const name of names) expect(name).not.toMatch(/_/);
  });
});
