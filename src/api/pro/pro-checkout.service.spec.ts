import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { PaymentGateway } from '~/api/payment/payment-gateway';
import { PaymentGateways } from '~/api/payment/payment-gateways.service';
import { ProPaymentService } from '~/api/payment/pro-payment.service';
import { Merchant } from '~/api/merchant/entities/merchant.entity';
import { ProPlan } from './entities/pro-plan.entity';
import {
  ProTransaction,
  ProTransactionStatus,
} from './entities/pro-transaction.entity';
import {
  PRO_PAYMENT_WAITING,
  ProCheckoutService,
} from './pro-checkout.service';

jest.mock('~/api/email/events/pro-subscription-emails', () => ({
  queueProSubscriptionAwaitingPaymentEmail: jest.fn(),
}));

describe('ProCheckoutService.checkout', () => {
  const pendingTransaction = {
    id: 'transaction-id',
    transactionNumber: 'PRO-20261124-0001',
    planName: 'Pro Bulanan',
    durationMonths: 1,
    totalAmount: '49000',
    discountAmount: '0',
    status: ProTransactionStatus.PENDING,
  } as ProTransaction;
  const manager = {
    findOneByOrFail: jest.fn(),
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    query: jest.fn(),
  };
  const createInvoice = jest.fn();
  const checkStatus = jest.fn();
  const failTransaction = jest.fn();
  const applyGatewayResult = jest.fn();
  const gateway = {
    assertConfigured: jest.fn(),
    createInvoice,
    checkStatus,
  } as PaymentGateway;
  const serviceOn = (provider: string) =>
    new ProCheckoutService(
      {
        manager,
        transaction: (work: (m: typeof manager) => unknown) => work(manager),
      } as unknown as DataSource,
      new PaymentGateways(
        {
          get: (key: string) =>
            key === 'PAYMENT_PROVIDER' ? provider : undefined,
        } as unknown as ConfigService,
        gateway as never,
        gateway as never,
      ),
      { failTransaction, applyGatewayResult } as unknown as ProPaymentService,
    );
  const service = serviceOn('duitku');

  // Answers the waiting-payment check with the given rows.
  const waitingPayments = (rows: Array<{ id: string }>) =>
    manager.query.mockImplementation(async (sql: string) => {
      if (sql.includes("status = 'pending'")) return rows;
      if (sql.includes('Asia/Jakarta')) return [{ date: '2026-11-24' }];
      if (sql.includes('max(substring')) return [{ last: null }];
      return [];
    });
  const waitingCheck = () =>
    manager.query.mock.calls.find(([sql]) =>
      sql.includes("status = 'pending'"),
    );

  beforeEach(() => {
    jest.clearAllMocks();
    manager.findOneByOrFail.mockResolvedValue({
      id: 'user-id',
      email: 'merchant@example.test',
      name: 'Merchant',
    });
    manager.findOne.mockImplementation(async (entity: unknown) => {
      if (entity === Merchant) return { id: 'merchant-id' };
      if (entity === ProPlan) {
        return {
          id: 'plan-id',
          name: 'Pro Bulanan',
          durationMonths: 1,
          price: '49000',
        };
      }
      return pendingTransaction;
    });
    manager.save.mockResolvedValue(pendingTransaction);
    createInvoice.mockResolvedValue({
      reference: 'DS123',
      paymentUrl: 'https://app-sandbox.duitku.com/redirect_checkout',
    });
  });

  it('refuses a second checkout while a payment is still waiting', async () => {
    waitingPayments([{ id: 'waiting-id' }]);

    await expect(service.checkout('user-id', 'plan-id')).rejects.toThrow(
      new ConflictException(PRO_PAYMENT_WAITING),
    );

    expect(manager.save).not.toHaveBeenCalled();
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('checks only unexpired pending payments of this merchant under its lock', async () => {
    waitingPayments([]);

    await service.checkout('user-id', 'plan-id');

    expect(manager.query.mock.calls[0]).toEqual([
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['pro-checkout:merchant-id'],
    ]);
    const [sql, params] = waitingCheck()!;
    expect(sql).toContain('merchant_id = $1');
    expect(sql).toContain('expires_at > now()');
    expect(sql).toContain('deleted_at IS NULL');
    expect(params).toEqual(['merchant-id']);
  });

  it('creates the transaction and a Pro invoice when nothing is waiting', async () => {
    waitingPayments([]);

    const response = await service.checkout('user-id', 'plan-id');

    expect(manager.save).toHaveBeenCalledWith(
      ProTransaction,
      expect.objectContaining({
        merchantId: 'merchant-id',
        status: ProTransactionStatus.PENDING,
        transactionNumber: 'PRO-20261124-0001',
      }),
    );
    expect(response.data.transaction_id).toBe('transaction-id');
  });

  it('returns a Pro invoice to the Pro receipt without an order id', async () => {
    waitingPayments([]);

    await service.checkout('user-id', 'plan-id');

    expect(createInvoice).toHaveBeenCalledTimes(1);
    const [request] = createInvoice.mock.calls[0];
    expect(request.returnParams).toEqual({
      type: 'pro',
      subscription_id: 'transaction-id',
    });
    expect(request).not.toHaveProperty('orderId');
    expect(request.orderNumber).toBe('PRO-20261124-0001');
  });

  it('refuses a DOKU checkout without a payment option before writing', async () => {
    waitingPayments([]);

    await expect(
      serviceOn('doku').checkout('user-id', 'plan-id'),
    ).rejects.toThrow(BadRequestException);

    expect(manager.save).not.toHaveBeenCalled();
  });

  it('charges the chosen option and offers only its channel', async () => {
    waitingPayments([]);
    manager.save.mockImplementation(async (_entity, row) => ({
      id: 'transaction-id',
      ...row,
    }));

    await serviceOn('doku').checkout('user-id', 'plan-id', 'va_bca');

    expect(manager.save).toHaveBeenCalledWith(
      ProTransaction,
      expect.objectContaining({
        totalAmount: '53995',
        paymentFeeAmount: '4995',
        paymentProvider: 'doku',
      }),
    );
    const [request] = createInvoice.mock.calls[0];
    expect(request).toMatchObject({
      amount: 53995,
      channels: ['VIRTUAL_ACCOUNT_BCA'],
      items: [
        { name: 'Pro Bulanan', price: 49000 },
        { name: 'Biaya pembayaran', price: 4995 },
      ],
    });
  });

  describe('checkPayment', () => {
    const dokuTransaction = {
      ...pendingTransaction,
      paymentProvider: 'doku',
      paymentGatewayRef: 'request-id',
    } as ProTransaction;

    it('applies a success the notification missed', async () => {
      manager.findOneBy.mockResolvedValue(dokuTransaction);
      checkStatus.mockResolvedValueOnce({
        paid: true,
        amount: '49000',
        reference: 'request-id',
        paymentMethod: 'QRIS',
        settlementDate: '2026-11-25',
      });

      await service.checkPayment('user-id', 'transaction-id');

      expect(manager.findOneBy).toHaveBeenCalledWith(ProTransaction, {
        id: 'transaction-id',
        userId: 'user-id',
      });
      expect(checkStatus).toHaveBeenCalledWith({
        number: 'PRO-20261124-0001',
        reference: 'request-id',
      });
      expect(applyGatewayResult).toHaveBeenCalledWith(
        expect.objectContaining({
          transactionNumber: 'PRO-20261124-0001',
          provider: 'doku',
          paid: true,
        }),
      );
    });

    it('changes nothing while unpaid, and does not ask about a paid one', async () => {
      manager.findOneBy.mockResolvedValue(dokuTransaction);
      checkStatus.mockResolvedValueOnce({ paid: false });
      await service.checkPayment('user-id', 'transaction-id');

      manager.findOneBy.mockResolvedValue({
        ...dokuTransaction,
        status: ProTransactionStatus.PAID,
      });
      await service.checkPayment('user-id', 'transaction-id');

      expect(checkStatus).toHaveBeenCalledTimes(1);
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });

    it('hides a transaction of another user', async () => {
      manager.findOneBy.mockResolvedValue(null);
      await expect(
        service.checkPayment('user-id', 'transaction-id'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
