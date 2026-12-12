import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '~/api/user/entities/user.entity';
import { VoucherService } from '~/api/voucher/voucher.service';
import { CheckoutQuote, CheckoutQuoteService } from './checkout-quote.service';
import { paymentOptionsFor } from '~/api/payment/payment-options';
import { CheckoutService, invoiceLines, withOption } from './checkout.service';

const userId = '10000000-0000-4000-8000-000000000001';
const classId = '20000000-0000-4000-8000-000000000001';
const pendingOrderId = '40000000-0000-4000-8000-000000000001';

const quoteResult = (override: Partial<CheckoutQuote> = {}): CheckoutQuote => ({
  pricing: {
    items: [
      {
        type: 'kelas',
        id: classId,
        title: 'AutoCAD',
        imageUrl: 'https://cdn.example.com/uploads/cover.png',
        merchantId: 'merchant-id',
        merchantName: 'Toko',
        price: 500000,
        discountAmount: 0,
        platformFee: 12500,
        platformFeePaidBy: 'merchant',
      },
    ],
    codes: [],
    subtotal: 500000,
    discountTotal: 0,
    platformFeeTotal: 0,
    total: 500000,
  },
  references: [{ classId, productId: null, bundleId: null }],
  voucher: null,
  discountCode: null,
  rejectedCodes: [],
  ...override,
});

describe('CheckoutService', () => {
  let manager: Record<string, jest.Mock>;
  let quotes: { quote: jest.Mock };
  let vouchers: { checkoutVouchers: jest.Mock };
  let gateways: { options: jest.Mock };
  let service: CheckoutService;

  beforeEach(() => {
    manager = {
      query: jest.fn(async () => []),
      findOneByOrFail: jest.fn(async () => ({ id: userId })),
    };
    quotes = { quote: jest.fn(async () => quoteResult()) };
    vouchers = {
      checkoutVouchers: jest.fn(async () => ({
        claimed: [{ id: 'claimed' }],
        recommended: [{ id: 'other' }],
      })),
    };
    gateways = { options: jest.fn(() => []) };
    service = new CheckoutService(
      {
        manager,
        transaction: jest.fn((callback) => callback(manager)),
      } as unknown as DataSource,
      quotes as unknown as CheckoutQuoteService,
      gateways as never,
      {} as never,
      {} as never,
      vouchers as unknown as VoucherService,
    );
  });

  it('previews leniently and lists the rejected codes', async () => {
    const baseUrl = process.env.ASSET_PUBLIC_BASE_URL;
    process.env.ASSET_PUBLIC_BASE_URL = 'https://cdn.example.com';
    try {
      quotes.quote.mockResolvedValueOnce(
        quoteResult({ rejectedCodes: [{ code: 'TYPO', reason: 'not_found' }] }),
      );
      const request = { items: [{ id: classId }], codes: ['typo'] };

      const { data } = await service.preview(userId, request as never);

      expect(quotes.quote).toHaveBeenCalledWith(manager, userId, request, {
        lockCodes: false,
        lenient: true,
      });
      expect(data.rejected_codes).toEqual([
        { code: 'TYPO', reason: 'not_found' },
      ]);
      expect(data.items[0]).toMatchObject({
        image_url: 'https://cdn.example.com/uploads/cover.png',
      });
      expect(data.items[0]).not.toHaveProperty('image');
      expect(data.platform_fee_amount).toBe(0);
      expect(data.total_amount).toBe(500000);
      expect(vouchers.checkoutVouchers).toHaveBeenCalledWith(userId, [
        'merchant-id',
      ]);
      expect(data.claimed_vouchers).toEqual([{ id: 'claimed' }]);
      expect(data.recommended_vouchers).toEqual([{ id: 'other' }]);
    } finally {
      process.env.ASSET_PUBLIC_BASE_URL = baseUrl;
      if (baseUrl === undefined) delete process.env.ASSET_PUBLIC_BASE_URL;
    }
  });

  it('lists payment options without adding a fee to the totals', async () => {
    gateways.options.mockImplementation(paymentOptionsFor);

    const { data } = await service.preview(userId, {
      items: [{ id: classId }],
    } as never);

    expect(gateways.options).toHaveBeenCalledWith(500000, 0);
    expect(data.total_amount).toBe(500000);
    expect(data.payment_options).toContainEqual({
      code: 'va_bca',
      label: 'BCA Virtual Account',
      fee_amount: 4995,
      platform_fee_amount: 0,
      total_amount: 504995,
    });
  });

  it('quotes checkout strictly and names the pending order of a conflict', async () => {
    manager.query.mockImplementation(async (sql: string) =>
      sql.includes('FROM orders purchase')
        ? [{ id: pendingOrderId, item_id: classId }]
        : [],
    );

    const attempt = service.checkout(userId, {
      items: [{ id: classId }],
    } as never);

    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    const error: ConflictException = await attempt.catch((caught) => caught);
    expect(error.getResponse()).toMatchObject({
      message: `Item ${classId} is awaiting payment in order ${pendingOrderId}`,
      details: { order_id: pendingOrderId },
    });
    expect(manager.findOneByOrFail).toHaveBeenCalledWith(User, { id: userId });
    expect(quotes.quote).toHaveBeenCalledWith(
      manager,
      userId,
      expect.anything(),
      { lockCodes: true },
    );
  });
});

describe('withOption', () => {
  const base = quoteResult().pricing;
  const pricing = {
    ...base,
    items: [
      { ...base.items[0], platformFeePaidBy: 'buyer' as const },
      { ...base.items[0], platformFeePaidBy: 'merchant' as const },
    ],
    platformFeeTotal: 12500,
    total: 1012500,
  };
  const option = (code: string) =>
    paymentOptionsFor(pricing.total, pricing.platformFeeTotal).find(
      (candidate) => candidate.code === code,
    )!;

  it('makes the merchant pay the platform fee of a QRIS order', () => {
    const charged = withOption(pricing, option('qris'));
    expect(charged.items.map((item) => item.platformFeePaidBy)).toEqual([
      'merchant',
      'merchant',
    ]);
    expect(charged.items.map((item) => item.platformFee)).toEqual([
      12500, 12500,
    ]);
    expect(charged).toMatchObject({ platformFeeTotal: 0, total: 1000000 });
    const lines = invoiceLines(charged, option('qris').fee);
    expect(lines.map((line) => line.name)).not.toContain('Biaya layanan');
    expect(lines.reduce((sum, line) => sum + line.price, 0)).toBe(
      option('qris').total,
    );
  });

  it('keeps the pricing for other options and for Duitku', () => {
    expect(withOption(pricing, option('va_bca'))).toBe(pricing);
    expect(withOption(pricing, null)).toBe(pricing);
  });
});

describe('invoiceLines', () => {
  const pricing = quoteResult().pricing;
  const priced = (price: number, discountAmount: number) => ({
    ...pricing.items[0],
    price,
    discountAmount,
  });

  it('adds the buyer-paid fee as Biaya layanan, summing to the total', () => {
    const lines = invoiceLines({
      ...pricing,
      items: [priced(200000, 20000), priced(50000, 50000)],
      platformFeeTotal: 4500,
      total: 184500,
    });

    expect(lines).toEqual([
      { name: 'AutoCAD', price: 180000 },
      { name: 'Biaya layanan', price: 4500 },
    ]);
    expect(lines.reduce((sum, line) => sum + line.price, 0)).toBe(184500);
  });

  it('adds the payment fee as its own line', () => {
    const lines = invoiceLines({ ...pricing, platformFeeTotal: 4500 }, 4995);

    expect(lines).toEqual([
      { name: 'AutoCAD', price: 500000 },
      { name: 'Biaya layanan', price: 4500 },
      { name: 'Biaya pembayaran', price: 4995 },
    ]);
  });

  it('has no fee line when every merchant absorbs the fee', () => {
    expect(invoiceLines(pricing)).toEqual([{ name: 'AutoCAD', price: 500000 }]);
  });
});
