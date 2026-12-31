import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Request } from 'express';
import { Public } from '~/common/decorator/public.decorator';
import { DokuClient, DokuNotificationHeaders } from './doku/doku.client';
import { readDokuPayment, toPaymentStatus } from './doku/doku-payment';
import { DuitkuCallbackDto } from './dto/duitku-callback.dto';
import { DuitkuClient } from './duitku/duitku.client';
import { isValidCallbackSignature } from './duitku/duitku-signature';
import { OrderPaymentService } from './order-payment.service';
import { GatewayPayment } from './payment-gateway';
import { ProPaymentService } from './pro-payment.service';

@Controller('api/v1/payments')
@ApiTags('Payments')
export class PaymentCallbackController {
  private readonly logger = new Logger(PaymentCallbackController.name);

  constructor(
    private readonly duitku: DuitkuClient,
    private readonly doku: DokuClient,
    private readonly orderPayments: OrderPaymentService,
    private readonly proPayments: ProPaymentService,
  ) {}

  /**
   * Payment notifications of both gateways, for orders and Pro
   * subscriptions. DOKU posts here too, because this address was registered
   * for the platform before the gateway changed; its signature headers tell
   * it apart. Gateways retry until they receive 200, so a repeat is
   * acknowledged without applying anything twice.
   */
  @Public()
  @Post('duitku/callback')
  @HttpCode(HttpStatus.OK)
  @ApiConsumes('application/x-www-form-urlencoded', 'application/json')
  @ApiOkResponse({
    description: 'Notification processed',
    schema: {
      type: 'object',
      properties: {
        responseMessage: { type: 'string', example: 'Callback processed' },
      },
      required: ['responseMessage'],
    },
  })
  @ApiBadRequestResponse({
    description:
      'Missing or invalid fields, invalid signature, merchant code or client id, unknown order, or amount mismatch',
  })
  @ApiServiceUnavailableResponse({
    description: 'Payment gateway is not configured',
  })
  @ApiBody({ type: DuitkuCallbackDto })
  async handleCallback(
    @Body() body: Record<string, unknown>,
    @Req() request: RawBodyRequest<Request>,
  ) {
    const signed = dokuHeaders(request);
    if (signed) {
      try {
        await this.handleDoku(signed, body, request.rawBody);
      } catch (error) {
        if (error instanceof HttpException) {
          this.logger.warn(
            `DOKU notification ${signed.requestId.slice(0, 128)} refused: ${error.message}`,
          );
        }
        throw error;
      }
    } else {
      await this.handleDuitku(body);
    }
    return { responseMessage: 'Callback processed' };
  }

  private async handleDuitku(body: Record<string, unknown>): Promise<void> {
    const callback = await parseDuitkuCallback(body);
    const { merchantCode, apiKey } = this.duitku.requireConfig();
    if (
      callback.merchantCode !== merchantCode ||
      !isValidCallbackSignature(callback, callback.signature, apiKey)
    ) {
      throw new BadRequestException('Invalid callback signature');
    }

    await this.apply(callback.merchantOrderId, {
      provider: 'duitku',
      // `00` is paid; Duitku's other results are final failures.
      paid: callback.resultCode === '00',
      amount: callback.amount,
      reference: callback.reference ?? null,
      paymentMethod: callback.paymentCode ?? null,
      settlementDate: callback.settlementDate ?? null,
    });
  }

  private async handleDoku(
    headers: DokuNotificationHeaders,
    body: Record<string, unknown>,
    rawBody: Buffer | undefined,
  ): Promise<void> {
    if (!rawBody || !this.doku.isAuthentic(headers, rawBody)) {
      throw new BadRequestException('Invalid notification signature');
    }
    const payment = readDokuPayment(body);
    if (!payment) throw new BadRequestException('Invalid notification');

    const { invoiceNumber, status } = payment;
    const note = `DOKU notification ${headers.requestId}: ${invoiceNumber} ${status}`;
    if (/REFUND|VOID/.test(status)) {
      // Refunds are handled by people; access and balances stay as they are.
      this.logger.warn(`${note} needs a manual check`);
      return;
    }
    this.logger.log(note);
    // A failed attempt is not the end: the buyer can retry on DOKU's page, and
    // an unpaid order closes when it expires.
    if (status !== 'SUCCESS') return;
    await this.apply(invoiceNumber, {
      provider: 'doku',
      ...toPaymentStatus(payment),
    });
  }

  // `ORD-` numbers are orders and `PRO-` numbers are Pro subscriptions.
  private async apply(number: string, payment: GatewayPayment): Promise<void> {
    try {
      if (number.startsWith('PRO-')) {
        await this.proPayments.applyGatewayResult({
          transactionNumber: number,
          ...payment,
        });
      } else if (number.startsWith('ORD-')) {
        await this.orderPayments.applyGatewayResult({
          orderNumber: number,
          ...payment,
        });
      } else {
        throw new BadRequestException('Unknown merchant order ID format');
      }
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new BadRequestException('Unknown order or transaction');
      }
      throw error;
    }
  }
}

// The headers DOKU signs with, or null for a request that is not DOKU's.
function dokuHeaders(request: Request): DokuNotificationHeaders | null {
  const [clientId, requestId, timestamp, signature] = [
    'client-id',
    'request-id',
    'request-timestamp',
    'signature',
  ].map((name) => request.headers[name]);
  return typeof clientId === 'string' &&
    typeof requestId === 'string' &&
    typeof timestamp === 'string' &&
    typeof signature === 'string'
    ? { clientId, requestId, timestamp, signature }
    : null;
}

// Duitku is an external contract: its notification carries fields this API
// does not use (productDetail, merchantUserId, spUserHash, ...), so the body is
// typed without the global unknown-field rejection, which would answer every
// real notification with 400. The fields that are used are still validated.
async function parseDuitkuCallback(
  body: Record<string, unknown>,
): Promise<DuitkuCallbackDto> {
  const callback = plainToInstance(DuitkuCallbackDto, body ?? {});
  const errors = await validate(callback, { whitelist: true });
  if (errors.length > 0) {
    throw new BadRequestException(
      errors.flatMap((error) => Object.values(error.constraints ?? {})),
    );
  }
  return callback;
}
