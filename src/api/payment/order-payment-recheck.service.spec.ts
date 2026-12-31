import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Order } from '~/api/order/entities/order.entity';
import { OrderPaymentRecheckService } from './order-payment-recheck.service';
import { OrderPaymentService } from './order-payment.service';
import { PaymentGateways } from './payment-gateways.service';

const due = (number: number, override: Record<string, unknown> = {}) => ({
  id: `order-${number}`,
  order_number: `ORD-20261231-000${number}`,
  payment_gateway_ref: `request-${number}`,
  total_amount: '104995',
  is_last_check: false,
  is_overdue: false,
  ...override,
});
const paid = {
  paid: true,
  amount: '104995',
  reference: 'request-1',
  paymentMethod: 'VIRTUAL_ACCOUNT_BRI',
  settlementDate: '2027-01-04',
};
const unpaid = {
  paid: false,
  amount: '104995',
  reference: null,
  paymentMethod: null,
  settlementDate: null,
};

describe('OrderPaymentRecheckService', () => {
  const query = jest.fn();
  const update = jest.fn();
  const checkStatus = jest.fn();
  const of = jest.fn().mockReturnValue({ checkStatus });
  const applyGatewayResult = jest.fn();
  const service = new OrderPaymentRecheckService(
    { query, manager: { update } } as unknown as DataSource,
    { of } as unknown as PaymentGateways,
    { applyGatewayResult } as unknown as OrderPaymentService,
  );
  const logger = {
    warn: jest.spyOn(service['logger'], 'warn').mockImplementation(),
    error: jest.spyOn(service['logger'], 'error').mockImplementation(),
  };
  const claim = (...orders: object[]) =>
    query.mockResolvedValueOnce([orders, orders.length]);
  const expectStopped = (id = 'order-1') =>
    expect(update).toHaveBeenCalledWith(
      Order,
      { id },
      { paymentCheckDueAt: null },
    );

  beforeEach(() => {
    jest.clearAllMocks();
    checkStatus.mockReset();
    applyGatewayResult.mockReset().mockResolvedValue('paid');
  });

  it('applies a success like a notification and logs the missing one', async () => {
    claim(due(1));
    checkStatus.mockResolvedValueOnce(paid);

    await expect(service.recheckDue()).resolves.toBe(1);

    expect(of).toHaveBeenCalledWith('doku');
    expect(checkStatus).toHaveBeenCalledWith({
      number: 'ORD-20261231-0001',
      reference: 'request-1',
    });
    expect(applyGatewayResult).toHaveBeenCalledWith({
      ...paid,
      provider: 'doku',
      orderNumber: 'ORD-20261231-0001',
    });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).toMatch(
      /ORD-20261231-0001.*VIRTUAL_ACCOUNT_BRI/,
    );
  });

  it('stays quiet when the notification was applied during the check', async () => {
    claim(due(1));
    checkStatus.mockResolvedValueOnce(paid);
    applyGatewayResult.mockResolvedValueOnce('unchanged');

    await expect(service.recheckDue()).resolves.toBe(0);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('leaves an unpaid order as it is, with its next check', async () => {
    claim(due(1));
    checkStatus.mockResolvedValueOnce(unpaid);

    await expect(service.recheckDue()).resolves.toBe(0);
    expect(applyGatewayResult).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('stops after an answer 60 minutes past expiry', async () => {
    claim(due(1, { is_last_check: true }));
    checkStatus.mockResolvedValueOnce(unpaid);

    await service.recheckDue();
    expectStopped();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each(['104994', null])(
    'never applies a success of another amount (%p)',
    async (amount) => {
      claim(due(1));
      checkStatus.mockResolvedValueOnce({ ...paid, amount });

      await expect(service.recheckDue()).resolves.toBe(0);
      expect(applyGatewayResult).not.toHaveBeenCalled();
      expectStopped();
      expect(logger.error.mock.calls[0][0]).toContain('ORD-20261231-0001');
    },
  );

  it('keeps checking an order DOKU gives no answer for', async () => {
    claim(due(1, { is_last_check: true }));
    checkStatus.mockRejectedValueOnce(new ServiceUnavailableException());

    await service.recheckDue();
    expect(update).not.toHaveBeenCalled();
  });

  it('gives up without an answer 7 days past expiry', async () => {
    claim(due(1, { is_last_check: true, is_overdue: true }));
    checkStatus.mockRejectedValueOnce(new ServiceUnavailableException());

    await service.recheckDue();
    expectStopped();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('retries a success that could not be saved, and still checks the others', async () => {
    claim(due(1), due(2));
    checkStatus.mockResolvedValue(paid);
    applyGatewayResult.mockRejectedValueOnce(new Error('connection lost'));

    await expect(service.recheckDue()).resolves.toBe(1);
    expect(update).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('gives up saving a success 7 days past expiry', async () => {
    claim(due(1, { is_last_check: true, is_overdue: true }));
    checkStatus.mockResolvedValueOnce(paid);
    applyGatewayResult.mockRejectedValueOnce(new Error('broken order'));

    await service.recheckDue();
    expectStopped();
    expect(logger.error.mock.calls[0][0]).toContain('needs a manual check');
  });

  it('stops the run after 3 failures in a row', async () => {
    claim(...[1, 2, 3, 4, 5, 6, 7].map((number) => due(number)));
    checkStatus.mockRejectedValue(new ServiceUnavailableException());

    await service.recheckDue();
    // One group of 5 is asked at a time; the last two are not asked.
    expect(checkStatus).toHaveBeenCalledTimes(5);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('goes on when an answer comes between failures', async () => {
    claim(...[1, 2, 3, 4, 5, 6].map((number) => due(number)));
    checkStatus.mockImplementation(async ({ reference }) => {
      if (reference === 'request-3') return unpaid;
      throw new ServiceUnavailableException();
    });

    await service.recheckDue();
    expect(checkStatus).toHaveBeenCalledTimes(6);
  });
});
