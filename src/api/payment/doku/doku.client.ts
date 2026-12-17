import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { randomUUID } from 'crypto';
import { PAYMENT_EXPIRY_MINUTES } from '../payment.constants';
import {
  Invoice,
  InvoiceRequest,
  PaymentGateway,
  PaymentStatus,
} from '../payment-gateway';
import { readDokuPayment, toPaymentStatus } from './doku-payment';
import { dokuSignature, isValidDokuSignature } from './doku-signature';
import { dokuBuyerName, dokuItemName } from './doku-text';

const REQUEST_TIMEOUT_MS = 15_000;
const CREATE_PATH = '/checkout/v1/payment';
const STATUS_PATH = '/orders/v1/status/';

interface DokuConfig {
  // `https://api-sandbox.doku.com` or `https://api.doku.com`.
  apiUrl: string;
  clientId: string;
  secretKey: string;
  callbackUrl: string;
  returnUrl: string;
}

export interface DokuNotificationHeaders {
  clientId: string;
  requestId: string;
  timestamp: string;
  signature: string;
}

/**
 * DOKU Checkout client: opens DOKU's payment page, checks a payment's status,
 * and verifies notifications. Credentials never leave this class.
 */
@Injectable()
export class DokuClient implements PaymentGateway {
  private readonly logger = new Logger(DokuClient.name);
  private readonly http: AxiosInstance;
  private readonly config: DokuConfig | null;

  constructor(configService: ConfigService) {
    this.http = axios.create({ timeout: REQUEST_TIMEOUT_MS });
    const values = {
      apiUrl: configService.get<string>('DOKU_API_URL'),
      clientId: configService.get<string>('DOKU_CLIENT_ID'),
      secretKey: configService.get<string>('DOKU_SECRET_KEY'),
      callbackUrl: configService.get<string>('PAYMENT_CALLBACK_URL'),
      returnUrl: configService.get<string>('PAYMENT_RETURN_URL'),
    };
    // Fails at startup, not at the first buyer's checkout.
    if (values.apiUrl && !/^https?:\/\/[^/\s]+\/?$/.test(values.apiUrl)) {
      throw new Error(
        'DOKU_API_URL must be a full address such as https://api-sandbox.doku.com',
      );
    }
    this.config = Object.values(values).every(Boolean)
      ? (values as DokuConfig)
      : null;
  }

  assertConfigured(): void {
    this.requireConfig();
  }

  async createInvoice(request: InvoiceRequest): Promise<Invoice> {
    const config = this.requireConfig();
    const returnUrl = new URL(config.returnUrl);
    for (const [name, value] of Object.entries(request.returnParams)) {
      returnUrl.searchParams.set(name, value);
    }
    // Kept as the payment's reference: a status check by this id is exact,
    // while DOKU accepts the same invoice number more than once.
    const requestId = randomUUID();
    try {
      const data = await this.send('POST', CREATE_PATH, requestId, {
        order: {
          amount: request.amount,
          invoice_number: request.orderNumber,
          currency: 'IDR',
          callback_url: returnUrl.toString(),
          auto_redirect: true,
          language: 'ID',
          line_items: request.items.map((item, index) => ({
            id: String(index + 1),
            name: dokuItemName(item.name),
            quantity: 1,
            price: item.price,
          })),
        },
        payment: {
          payment_due_date: PAYMENT_EXPIRY_MINUTES,
          ...(request.channels && {
            payment_method_types: request.channels,
          }),
        },
        customer: {
          name: dokuBuyerName(request.customerName),
          email: request.email,
        },
        // Sends each environment its own notifications. The path must equal
        // the one registered in DOKU's dashboard.
        additional_info: { override_notification_url: config.callbackUrl },
      });
      const paymentUrl = data?.response?.payment?.url;
      if (typeof paymentUrl !== 'string' || !paymentUrl) {
        throw new Error('the response has no payment URL');
      }
      return { reference: requestId, paymentUrl };
    } catch (error) {
      this.logger.error(
        `DOKU payment for ${request.orderNumber} failed: ${describe(error)}`,
      );
      throw isChannelInactive(error)
        ? paymentMethodUnavailable()
        : gatewayUnavailable();
    }
  }

  async checkStatus(payment: {
    number: string;
    reference: string;
  }): Promise<PaymentStatus> {
    this.requireConfig();
    try {
      const data = await this.send(
        'GET',
        STATUS_PATH + encodeURIComponent(payment.reference),
        randomUUID(),
      );
      const status = readDokuPayment(data);
      if (!status) throw new Error('the response has no payment status');
      if (status.invoiceNumber !== payment.number) {
        throw new Error('the response is for another payment');
      }
      return toPaymentStatus(status);
    } catch (error) {
      // DOKU may not know a payment until the buyer picks a method.
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return {
          paid: false,
          amount: null,
          reference: null,
          paymentMethod: null,
          settlementDate: null,
        };
      }
      this.logger.error(
        `DOKU status check for ${payment.number} failed: ${describe(error)}`,
      );
      throw gatewayUnavailable();
    }
  }

  /** True when DOKU signed exactly these bytes for this API's callback URL. */
  isAuthentic(headers: DokuNotificationHeaders, body: Buffer): boolean {
    const config = this.requireConfig();
    if (headers.clientId !== config.clientId) return false;
    return isValidDokuSignature(
      {
        clientId: headers.clientId,
        requestId: headers.requestId,
        timestamp: headers.timestamp,
        target: new URL(config.callbackUrl).pathname,
        body,
      },
      headers.signature,
      config.secretKey,
    );
  }

  private requireConfig(): DokuConfig {
    if (!this.config) {
      throw new ServiceUnavailableException(
        'Payment gateway is not configured',
      );
    }
    return this.config;
  }

  private async send(
    method: 'GET' | 'POST',
    path: string,
    requestId: string,
    payload?: object,
  ): Promise<any> {
    const { apiUrl, clientId, secretKey } = this.requireConfig();
    // Signed and sent as one string, so the digest covers the sent bytes.
    const body = payload && JSON.stringify(payload);
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const { data } = await this.http.request({
      method,
      url: new URL(path, apiUrl).toString(),
      data: body,
      headers: {
        Accept: 'application/json',
        ...(body && { 'Content-Type': 'application/json' }),
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': timestamp,
        Signature: dokuSignature(
          { clientId, requestId, timestamp, target: path, body },
          secretKey,
        ),
      },
    });
    return data;
  }
}

// 503, not 502: Cloudflare replaces an origin 502 with its own page, which
// the browser cannot read, so the buyer would only see a network error.
function gatewayUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException('Payment gateway is unavailable');
}

// The reason lets the web ask the buyer to choose another method.
function paymentMethodUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    message: 'This payment method is not available right now',
    details: { reason: 'payment_method_unavailable' },
  });
}

/** True when DOKU refused because none of the requested channels is active. */
function isChannelInactive(error: unknown): boolean {
  if (!axios.isAxiosError(error) || error.response?.status !== 400) {
    return false;
  }
  const body = error.response.data;
  const message = body?.error?.message ?? body?.message;
  return /payment channel is inactive/i.test(String(message ?? ''));
}

// Logs DOKU's status and message only, never request headers.
function describe(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data;
    const message = body?.error?.message ?? body?.message ?? error.message;
    return `HTTP ${error.response?.status ?? error.code}: ${String(message).slice(0, 300)}`;
  }
  return error instanceof Error ? error.message : String(error);
}
