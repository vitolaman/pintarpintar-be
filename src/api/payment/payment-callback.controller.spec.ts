import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { DokuClient } from './doku/doku.client';
import { dokuSignature } from './doku/doku-signature';
import { DuitkuClient } from './duitku/duitku.client';
import { OrderPaymentService } from './order-payment.service';
import { PaymentCallbackController } from './payment-callback.controller';
import { ProPaymentService } from './pro-payment.service';

// HMAC-SHA256('DMOCK1' + '150000' + 'ORD-20260930-0001', 'secret-key').
const SIGNATURE =
  '0cef7caae789e3416f1612ee5bcb5fabb8e54701e201f152a1dc62e048d7c8bd';

const dokuSettings: Record<string, string> = {
  DOKU_API_URL: 'https://api-sandbox.doku.com',
  DOKU_CLIENT_ID: 'BRN-TEST',
  DOKU_SECRET_KEY: 'doku-secret',
  PAYMENT_CALLBACK_URL: 'https://api.test/api/v1/payments/duitku/callback',
  PAYMENT_RETURN_URL: 'https://fe.test/payment',
};

describe('PaymentCallbackController', () => {
  const applyGatewayResult = jest.fn();
  const applyProGatewayResult = jest.fn();
  const controller = new PaymentCallbackController(
    {
      requireConfig: () => ({ merchantCode: 'DMOCK1', apiKey: 'secret-key' }),
    } as unknown as DuitkuClient,
    new DokuClient({
      get: (key: string) => dokuSettings[key],
    } as unknown as ConfigService),
    { applyGatewayResult } as unknown as OrderPaymentService,
    {
      applyGatewayResult: applyProGatewayResult,
    } as unknown as ProPaymentService,
  );
  const handle = (body: Record<string, unknown>) =>
    controller.handleCallback(body, { headers: {} } as never);
  const signed = (merchantOrderId: string) =>
    createHmac('sha256', 'secret-key')
      .update(`DMOCK1150000${merchantOrderId}`)
      .digest('hex');
  const callback = (override: Record<string, unknown> = {}) =>
    ({
      merchantCode: 'DMOCK1',
      amount: '150000',
      merchantOrderId: 'ORD-20260930-0001',
      resultCode: '00',
      signature: SIGNATURE,
      reference: 'DS123',
      paymentCode: 'BC',
      settlementDate: '2026-10-02',
      ...override,
    }) as Record<string, unknown>;

  beforeEach(() => {
    applyGatewayResult.mockReset();
    applyProGatewayResult.mockReset();
  });

  it('applies a verified notification', async () => {
    await expect(handle(callback())).resolves.toEqual({
      responseMessage: 'Callback processed',
    });
    expect(applyGatewayResult).toHaveBeenCalledWith({
      orderNumber: 'ORD-20260930-0001',
      provider: 'duitku',
      paid: true,
      amount: '150000',
      reference: 'DS123',
      paymentMethod: 'BC',
      settlementDate: '2026-10-02',
    });
    expect(applyProGatewayResult).not.toHaveBeenCalled();
  });

  it('routes a Pro subscription notification to the Pro payments', async () => {
    const id = 'PRO-20261010-0001';
    await expect(
      handle(callback({ merchantOrderId: id, signature: signed(id) })),
    ).resolves.toEqual({ responseMessage: 'Callback processed' });
    expect(applyProGatewayResult).toHaveBeenCalledWith(
      expect.objectContaining({ transactionNumber: id, paid: true }),
    );
    expect(applyGatewayResult).not.toHaveBeenCalled();
  });

  it('rejects an order id of an unknown format', async () => {
    const id = 'XYZ-1';
    await expect(
      handle(callback({ merchantOrderId: id, signature: signed(id) })),
    ).rejects.toThrow(BadRequestException);
    expect(applyGatewayResult).not.toHaveBeenCalled();
    expect(applyProGatewayResult).not.toHaveBeenCalled();
  });

  it.each([
    ['a wrong signature', { signature: 'f'.repeat(64) }],
    ['another merchant code', { merchantCode: 'DOTHER' }],
    ['an altered amount', { amount: '1' }],
  ])('rejects %s without applying it', async (_case, override) => {
    await expect(handle(callback(override))).rejects.toThrow(
      BadRequestException,
    );
    expect(applyGatewayResult).not.toHaveBeenCalled();
  });

  it('accepts the fields Duitku sends that this API does not use', async () => {
    await expect(
      handle(
        callback({
          productDetail: 'Pembayaran ORD-20260930-0001',
          additionalParam: '',
          merchantUserId: 'buyer@example.com',
          publisherOrderId: 'PUB123',
          spUserHash: 'hash',
          issuerCode: '93600014',
        }),
      ),
    ).resolves.toEqual({ responseMessage: 'Callback processed' });
    expect(applyGatewayResult).toHaveBeenCalledTimes(1);
  });

  it('still validates the fields it uses', async () => {
    await expect(handle(callback({ signature: undefined }))).rejects.toThrow(
      BadRequestException,
    );
    expect(applyGatewayResult).not.toHaveBeenCalled();
  });

  it('reports an unknown order or Pro transaction as a bad request', async () => {
    applyGatewayResult.mockRejectedValueOnce(new NotFoundException());

    await expect(handle(callback())).rejects.toThrow(
      new BadRequestException('Unknown order or transaction'),
    );
  });

  describe('for DOKU', () => {
    const notification = (status = 'SUCCESS', override = {}) => ({
      service: { id: 'VIRTUAL_ACCOUNT' },
      channel: { id: 'VIRTUAL_ACCOUNT_BCA' },
      // A Friday in Jakarta; BCA settles after two working days.
      transaction: {
        status,
        date: '2026-12-11T03:00:00Z',
        original_request_id: 'request-id',
      },
      order: { invoice_number: 'ORD-20261211-0001', amount: 104995 },
      a_field_doku_adds_later: { nested: true },
      ...override,
    });
    // Spacing differs from JSON.stringify, as a gateway's may.
    const send = (
      body: object,
      {
        sent = JSON.stringify(body, null, 2),
        signedBody = sent,
        clientId = 'BRN-TEST',
        secret = 'doku-secret',
        target = '/api/v1/payments/duitku/callback',
      } = {},
    ) => {
      const signature = dokuSignature(
        {
          clientId,
          requestId: 'notification-id',
          timestamp: '2026-12-11T03:00:05Z',
          target,
          body: signedBody,
        },
        secret,
      );
      return controller.handleCallback(JSON.parse(sent), {
        rawBody: Buffer.from(sent),
        headers: {
          'client-id': clientId,
          'request-id': 'notification-id',
          'request-timestamp': '2026-12-11T03:00:05Z',
          signature,
        },
      } as never);
    };

    it('applies a verified success with its channel and settlement date', async () => {
      await expect(send(notification())).resolves.toEqual({
        responseMessage: 'Callback processed',
      });
      expect(applyGatewayResult).toHaveBeenCalledWith({
        orderNumber: 'ORD-20261211-0001',
        provider: 'doku',
        paid: true,
        amount: '104995',
        reference: 'request-id',
        paymentMethod: 'VIRTUAL_ACCOUNT_BCA',
        settlementDate: '2026-12-15',
      });
    });

    it('routes a Pro number to the Pro payments', async () => {
      await send(
        notification('SUCCESS', {
          order: { invoice_number: 'PRO-20261211-0001', amount: 53440 },
        }),
      );
      expect(applyProGatewayResult).toHaveBeenCalledWith(
        expect.objectContaining({
          transactionNumber: 'PRO-20261211-0001',
          provider: 'doku',
        }),
      );
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });

    it.each([
      'FAILED',
      'PENDING',
      'EXPIRED',
      'TIMEOUT',
      'REDIRECT',
      'REFUNDED',
      'PARTIAL_REFUNDED',
      'VOIDED',
      'SOMETHING_NEW',
    ])('acknowledges %s and changes nothing', async (status) => {
      await expect(send(notification(status))).resolves.toEqual({
        responseMessage: 'Callback processed',
      });
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });

    it.each([
      [
        'one altered byte',
        {
          signedBody: JSON.stringify(notification(), null, 2).replace(
            '104995',
            '104994',
          ),
        },
      ],
      ['another secret', { secret: 'other' }],
      ['another client', { clientId: 'BRN-OTHER' }],
      ['a signature for another path', { target: '/api/v1/payments/other' }],
    ])('rejects %s', async (_case, options) => {
      await expect(send(notification(), options)).rejects.toThrow(
        BadRequestException,
      );
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });

    it.each([
      ['no order', { order: undefined }],
      ['no amount', { order: { invoice_number: 'ORD-20261211-0001' } }],
      ['no status', { transaction: {} }],
      [
        'an unknown number format',
        { order: { invoice_number: 'X', amount: 1 } },
      ],
    ])('rejects a signed body with %s', async (_case, override) => {
      await expect(send(notification('SUCCESS', override))).rejects.toThrow(
        BadRequestException,
      );
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });

    it('logs a refusal by its request id and reason only', async () => {
      const warn = jest
        .spyOn(controller['logger'], 'warn')
        .mockImplementation();
      try {
        await expect(send(notification(), { secret: 'other' })).rejects.toThrow(
          BadRequestException,
        );
        expect(warn.mock.calls).toEqual([
          [
            'DOKU notification notification-id refused: Invalid notification signature',
          ],
        ]);
      } finally {
        warn.mockRestore();
      }
    });

    it('never falls back to the Duitku check', async () => {
      const call = controller.handleCallback(callback(), {
        rawBody: Buffer.from('{}'),
        headers: {
          'client-id': 'BRN-TEST',
          'request-id': 'x',
          'request-timestamp': 'x',
          signature: 'HMACSHA256=x',
        },
      } as never);
      await expect(call).rejects.toThrow(BadRequestException);
      expect(applyGatewayResult).not.toHaveBeenCalled();
    });
  });
});
