import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentGateways } from './payment-gateways.service';

describe('PaymentGateways', () => {
  const duitku = { name: 'duitku' };
  const doku = { name: 'doku' };
  const gateways = (provider?: string, activeChannels?: string) =>
    new PaymentGateways(
      {
        get: (key: string) =>
          ({
            PAYMENT_PROVIDER: provider,
            DOKU_PAYMENT_METHOD_TYPES: activeChannels,
          })[key],
      } as unknown as ConfigService,
      duitku as never,
      doku as never,
    );

  it('opens new payments on Duitku unless told otherwise', () => {
    expect(gateways().current).toBe(duitku);
    expect(gateways(' ').current).toBe(duitku);
    expect(gateways('doku').current).toBe(doku);
    expect(gateways(' DOKU ').current).toBe(doku);
  });

  it('stops startup on an unknown provider and names the setting', () => {
    expect(() => gateways('dokku')).toThrow(/PAYMENT_PROVIDER/);
  });

  it('still reaches the gateway of an older payment after a switch', () => {
    expect(gateways('doku').of('duitku')).toBe(duitku);
    expect(gateways('duitku').of('doku')).toBe(doku);
  });

  it('has nothing to choose on Duitku', () => {
    expect(gateways('duitku').options(100_000)).toEqual([]);
    expect(gateways('duitku').choose(100_000, undefined)).toBeNull();
    expect(() => gateways('duitku').choose(100_000, 'qris')).toThrow(
      BadRequestException,
    );
  });

  it('requires an available option on DOKU', () => {
    expect(gateways('doku').choose(100_000, 'va_bca')).toMatchObject({
      fee: 4995,
      total: 104_995,
      channels: ['VIRTUAL_ACCOUNT_BCA'],
    });
    expect(() => gateways('doku').choose(100_000, undefined)).toThrow(
      'payment_option is required',
    );
    expect(() => gateways('doku').choose(20_000_000, 'qris')).toThrow(
      BadRequestException,
    );
  });

  describe('with DOKU_PAYMENT_METHOD_TYPES', () => {
    it('offers only the active methods, each with its active channels', () => {
      const options = gateways('doku', 'VIRTUAL_ACCOUNT_BRI').options(10_000);
      expect(options).toEqual([
        expect.objectContaining({
          code: 'va_other',
          label: 'BRI Virtual Account',
          description: null,
          channels: ['VIRTUAL_ACCOUNT_BRI'],
          fee: 4440,
          total: 14_440,
        }),
      ]);
    });

    it('refuses an option with no active channel', () => {
      const bri = gateways('doku', 'VIRTUAL_ACCOUNT_BRI');
      expect(() => bri.choose(10_000, 'qris')).toThrow(
        'Payment option qris is not available for this payment',
      );
      expect(bri.choose(10_000, 'va_other')?.channels).toEqual([
        'VIRTUAL_ACCOUNT_BRI',
      ]);
    });

    it('offers every method when unset or blank', () => {
      expect(gateways('doku').options(10_000)).toHaveLength(7);
      expect(gateways('doku', ' , ').options(10_000)).toHaveLength(7);
    });

    it('stops startup on an unknown channel and names it', () => {
      expect(() => gateways('doku', 'VIRTUAL_ACCOUNT_BRII')).toThrow(
        /DOKU_PAYMENT_METHOD_TYPES.*VIRTUAL_ACCOUNT_BRII/,
      );
    });
  });
});
