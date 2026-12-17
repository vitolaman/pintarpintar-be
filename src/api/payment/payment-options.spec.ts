import { paymentChannelName } from './payment-methods';
import {
  parseActiveChannels,
  paymentOptionCodes,
  paymentOptionsFor,
} from './payment-options';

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

describe('parseActiveChannels', () => {
  it('means every channel when unset or blank', () => {
    expect(parseActiveChannels(undefined)).toBeNull();
    expect(parseActiveChannels('')).toBeNull();
    expect(parseActiveChannels(' , ')).toBeNull();
  });

  it('reads a comma-separated list in any case and spacing', () => {
    expect(
      parseActiveChannels(' virtual_account_bri , QRIS,EMONEY_DANA '),
    ).toEqual(new Set(['VIRTUAL_ACCOUNT_BRI', 'QRIS', 'EMONEY_DANA']));
  });

  it('names every unknown channel', () => {
    expect(() =>
      parseActiveChannels('VIRTUAL_ACCOUNT_BRI,VIRTUAL_ACCOUNT_BRII,GOPAY'),
    ).toThrow(/unknown DOKU channels: VIRTUAL_ACCOUNT_BRII, GOPAY\./);
  });
});

describe('payment option names', () => {
  const vaOther = (channels: string | undefined) =>
    paymentOptionsFor(10_000, parseActiveChannels(channels)).find(
      (option) => option.code === 'va_other',
    );

  it('lists every bank of the other-bank virtual account', () => {
    expect(vaOther(undefined)).toMatchObject({
      label: 'Virtual Account bank lain',
      description:
        'Mandiri, BRI, BNI, BSI, Permata, CIMB Niaga, Danamon, dan bank lain',
    });
  });

  it('lists only the active banks', () => {
    expect(
      vaOther(
        'VIRTUAL_ACCOUNT_BANK_MANDIRI,VIRTUAL_ACCOUNT_BRI,VIRTUAL_ACCOUNT_DOKU',
      ),
    ).toMatchObject({
      label: 'Virtual Account bank lain',
      description: 'Mandiri, BRI, dan bank lain',
      channels: [
        'VIRTUAL_ACCOUNT_BANK_MANDIRI',
        'VIRTUAL_ACCOUNT_BRI',
        'VIRTUAL_ACCOUNT_DOKU',
      ],
    });
    expect(vaOther('VIRTUAL_ACCOUNT_BRI,VIRTUAL_ACCOUNT_DOKU')).toMatchObject({
      description: 'BRI dan bank lain',
    });
    expect(vaOther('VIRTUAL_ACCOUNT_BRI,VIRTUAL_ACCOUNT_BNI')).toMatchObject({
      description: 'BRI dan BNI',
    });
  });

  it('names the option after its only bank', () => {
    expect(vaOther('VIRTUAL_ACCOUNT_BRI')).toMatchObject({
      label: 'BRI Virtual Account',
      description: null,
    });
  });

  it('keeps the general name when only DOKU accepts any bank', () => {
    expect(vaOther('VIRTUAL_ACCOUNT_DOKU')).toMatchObject({
      label: 'Virtual Account bank lain',
      description: null,
    });
  });

  it('describes no other option', () => {
    const others = paymentOptionsFor(10_000).filter(
      (option) => option.code !== 'va_other',
    );
    expect(others.map((option) => option.description)).toEqual(
      others.map(() => null),
    );
  });

  it('leaves out every option without an active channel', () => {
    expect(
      paymentOptionsFor(10_000, parseActiveChannels('QRIS,EMONEY_DANA')).map(
        (option) => option.code,
      ),
    ).toEqual(['qris', 'dana']);
  });
});
