import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { createHash, createHmac } from 'node:crypto';
import { InvoiceRequest } from '../payment-gateway';
import { DokuClient } from './doku.client';

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  const request = jest.fn();
  return {
    __esModule: true,
    default: { ...actual, create: () => ({ request }), request },
  };
});
const request = (axios as unknown as { request: jest.Mock }).request;

const settings: Record<string, string> = {
  DOKU_API_URL: 'https://api-sandbox.doku.com',
  DOKU_CLIENT_ID: 'BRN-TEST',
  DOKU_SECRET_KEY: 'doku-secret',
  PAYMENT_CALLBACK_URL: 'https://api.test/api/v1/payments/duitku/callback',
  PAYMENT_RETURN_URL: 'https://fe.test/payment?from=checkout',
};
const client = (overrides: Record<string, string | undefined> = {}) =>
  new DokuClient({
    get: (key: string) => ({ ...settings, ...overrides })[key],
  } as unknown as ConfigService);

const invoice: InvoiceRequest = {
  returnParams: { type: 'pro', subscription_id: 'pro-id' },
  orderNumber: 'ORD-20261212-0001',
  amount: 104995,
  productDetails: 'unused by DOKU',
  email: 'budi@example.test',
  customerName: 'José & Ani',
  items: [
    { name: 'UI & UX "Dasar" #1 🚀', price: 100000 },
    { name: 'Biaya pembayaran', price: 4995 },
  ],
  channels: ['VIRTUAL_ACCOUNT_BCA'],
};
const httpError = (status: number, data: unknown) =>
  Object.assign(new Error('http'), {
    isAxiosError: true,
    response: { status, data },
  });

describe('DokuClient', () => {
  const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  beforeEach(() => {
    request.mockReset();
    error.mockClear();
  });

  it.each(Object.keys(settings))('needs %s', async (name) => {
    const incomplete = client({ [name]: undefined });
    expect(() => incomplete.assertConfigured()).toThrow(
      ServiceUnavailableException,
    );
    await expect(incomplete.createInvoice(invoice)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    'api-sandbox.doku.com',
    'https://',
    '"https://api-sandbox.doku.com"',
    'https://api-sandbox.doku.com/checkout',
  ])('stops startup on the address %j and names the setting', (address) => {
    expect(() => client({ DOKU_API_URL: address })).toThrow(/DOKU_API_URL/);
  });

  it('opens a payment page with a signed request', async () => {
    request.mockResolvedValueOnce({
      data: { response: { payment: { url: 'https://doku.test/pay' } } },
    });

    const result = await client().createInvoice(invoice);

    const [sent] = request.mock.calls[0];
    expect(sent).toMatchObject({
      method: 'POST',
      url: 'https://api-sandbox.doku.com/checkout/v1/payment',
    });
    // The signature, written out from DOKU's documentation.
    const h = sent.headers;
    const digest = createHash('sha256').update(sent.data).digest('base64');
    expect(h['Request-Timestamp']).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(h.Signature).toBe(
      'HMACSHA256=' +
        createHmac('sha256', 'doku-secret')
          .update(
            `Client-Id:BRN-TEST\nRequest-Id:${h['Request-Id']}\nRequest-Timestamp:${h['Request-Timestamp']}\nRequest-Target:/checkout/v1/payment\nDigest:${digest}`,
          )
          .digest('base64'),
    );
    expect(result).toEqual({
      reference: h['Request-Id'],
      paymentUrl: 'https://doku.test/pay',
    });
    const body = JSON.parse(sent.data);
    expect(body).toMatchObject({
      order: {
        amount: 104995,
        invoice_number: 'ORD-20261212-0001',
        callback_url:
          'https://fe.test/payment?from=checkout&type=pro&subscription_id=pro-id',
        line_items: [
          { name: 'UI dan UX Dasar 1', price: 100000, quantity: 1 },
          { name: 'Biaya pembayaran', price: 4995, quantity: 1 },
        ],
      },
      payment: {
        payment_due_date: 60,
        payment_method_types: ['VIRTUAL_ACCOUNT_BCA'],
      },
      customer: { name: 'Jose dan Ani', email: 'budi@example.test' },
      additional_info: {
        override_notification_url: settings.PAYMENT_CALLBACK_URL,
      },
    });
  });

  // 503, because Cloudflare replaces an origin 502 with a page the browser
  // cannot read.
  const refusal = async () => {
    const caught = await client()
      .createInvoice(invoice)
      .catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(ServiceUnavailableException);
    return (caught as ServiceUnavailableException).getResponse();
  };

  it.each([
    ['a refusal', () => httpError(400, { message: ['Invalid character'] })],
    ['a server error', () => httpError(500, { message: ['Internal error'] })],
    [
      'a timeout',
      () => Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }),
    ],
  ])('maps %s to 503 without logging a credential', async (_case, failure) => {
    request.mockRejectedValueOnce(failure());
    const body = await refusal();
    expect(JSON.stringify(body)).toContain('Payment gateway is unavailable');
    expect(JSON.stringify(body)).not.toContain('reason');
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain('ORD-20261212-0001');
    expect(logged).not.toMatch(/doku-secret|BRN-TEST|HMACSHA256|budi@/);
  });

  it.each([
    ['as DOKU sends it', { message: ['PAYMENT CHANNEL IS INACTIVE'] }],
    [
      'in an error object',
      { error: { message: 'Payment channel is inactive' } },
    ],
  ])('names an inactive channel %s', async (_case, data) => {
    request.mockRejectedValueOnce(httpError(400, data));
    expect(await refusal()).toEqual({
      message: 'This payment method is not available right now',
      details: { reason: 'payment_method_unavailable' },
    });
  });

  it('refuses a response without a payment page', async () => {
    request.mockResolvedValueOnce({ data: { response: {} } });
    expect(JSON.stringify(await refusal())).toContain(
      'Payment gateway is unavailable',
    );
  });

  describe('checkStatus', () => {
    const payment = { number: 'ORD-20261212-0001', reference: 'request-id' };
    const status = (value: string, number = payment.number) => ({
      data: {
        order: { invoice_number: number, amount: 104995.0 },
        transaction: {
          status: value,
          date: '2026-12-11T03:00:00Z',
          original_request_id: 'request-id',
        },
        channel: { id: 'QRIS' },
      },
    });

    it('asks by our request id, signed without a digest', async () => {
      request.mockResolvedValueOnce(status('SUCCESS'));
      await expect(client().checkStatus(payment)).resolves.toEqual({
        paid: true,
        amount: '104995',
        reference: 'request-id',
        paymentMethod: 'QRIS',
        settlementDate: '2026-12-14',
      });
      const [sent] = request.mock.calls[0];
      expect(sent.url).toBe(
        'https://api-sandbox.doku.com/orders/v1/status/request-id',
      );
      expect(sent.data).toBeUndefined();
      expect(sent.headers.Signature).toBe(
        'HMACSHA256=' +
          createHmac('sha256', 'doku-secret')
            .update(
              `Client-Id:BRN-TEST\nRequest-Id:${sent.headers['Request-Id']}\nRequest-Timestamp:${sent.headers['Request-Timestamp']}\nRequest-Target:/orders/v1/status/request-id`,
            )
            .digest('base64'),
      );
    });

    it.each(['PENDING', 'FAILED', 'EXPIRED', 'REFUNDED'])(
      'does not read %s as paid',
      async (value) => {
        request.mockResolvedValueOnce(status(value));
        await expect(client().checkStatus(payment)).resolves.toMatchObject({
          paid: false,
        });
      },
    );

    it('reads an unknown payment as unpaid', async () => {
      request.mockRejectedValueOnce(httpError(404, { error: {} }));
      await expect(client().checkStatus(payment)).resolves.toMatchObject({
        paid: false,
      });
    });

    it('refuses a status of another payment', async () => {
      request.mockResolvedValueOnce(status('SUCCESS', 'ORD-20261212-0002'));
      await expect(client().checkStatus(payment)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('answers 503 when DOKU fails', async () => {
      request.mockRejectedValueOnce(httpError(500, { message: ['down'] }));
      await expect(client().checkStatus(payment)).rejects.toThrow(
        'Payment gateway is unavailable',
      );
    });
  });
});
