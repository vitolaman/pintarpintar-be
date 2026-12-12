import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DokuClient } from './doku/doku.client';
import { DuitkuClient } from './duitku/duitku.client';
import {
  PaymentGateway,
  PaymentProvider,
  paymentProviders,
} from './payment-gateway';
import { PaymentOption, paymentOptionsFor } from './payment-options';

/**
 * Chooses the gateway: the configured one for new payments, and the stored
 * one for payments already opened, so switching never strands a buyer.
 */
@Injectable()
export class PaymentGateways {
  /** The provider of new payments. */
  readonly provider: PaymentProvider;

  constructor(
    config: ConfigService,
    private readonly duitku: DuitkuClient,
    private readonly doku: DokuClient,
  ) {
    const provider = config.get<string>('PAYMENT_PROVIDER')?.trim() || 'duitku';
    if (!paymentProviders.includes(provider as PaymentProvider)) {
      throw new Error(
        `PAYMENT_PROVIDER must be one of: ${paymentProviders.join(', ')}`,
      );
    }
    this.provider = provider as PaymentProvider;
  }

  get current(): PaymentGateway {
    return this.of(this.provider);
  }

  of(provider: PaymentProvider): PaymentGateway {
    return provider === 'doku' ? this.doku : this.duitku;
  }

  /**
   * The ways to pay `total`, which includes the buyer's `platformFee`. Empty on Duitku, whose own page
   * offers the methods and adds the fee.
   */
  options(total: number, platformFee = 0): PaymentOption[] {
    return this.provider === 'doku'
      ? paymentOptionsFor(total, platformFee)
      : [];
  }

  /**
   * The chosen option for `total`, or null when there is nothing to choose.
   * Always priced here: no amount is taken from the client.
   */
  choose(
    total: number,
    code: string | undefined,
    platformFee = 0,
  ): PaymentOption | null {
    const options = this.options(total, platformFee);
    if (options.length === 0 && !code) return null;
    const option = options.find((candidate) => candidate.code === code);
    if (!option) {
      throw new BadRequestException(
        code
          ? `Payment option ${code} is not available for this payment`
          : 'payment_option is required',
      );
    }
    return option;
  }
}
