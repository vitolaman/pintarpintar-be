import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DokuClient } from './doku/doku.client';
import { DuitkuClient } from './duitku/duitku.client';
import {
  PaymentGateway,
  PaymentProvider,
  paymentProviders,
} from './payment-gateway';
import {
  PaymentOption,
  parseActiveChannels,
  paymentOptionsFor,
} from './payment-options';

/**
 * Chooses the gateway: the configured one for new payments, and the stored
 * one for payments already opened, so switching never strands a buyer.
 */
@Injectable()
export class PaymentGateways {
  /** The provider of new payments. */
  readonly provider: PaymentProvider;

  // The DOKU channels active on the account; null means every channel.
  private readonly activeChannels: ReadonlySet<string> | null;

  constructor(
    config: ConfigService,
    private readonly duitku: DuitkuClient,
    private readonly doku: DokuClient,
  ) {
    const provider =
      config.get<string>('PAYMENT_PROVIDER')?.trim().toLowerCase() || 'duitku';
    if (!paymentProviders.includes(provider as PaymentProvider)) {
      throw new Error(
        `PAYMENT_PROVIDER must be one of: ${paymentProviders.join(', ')}`,
      );
    }
    this.provider = provider as PaymentProvider;
    this.activeChannels = parseActiveChannels(
      config.get<string>('DOKU_PAYMENT_METHOD_TYPES'),
    );
  }

  get current(): PaymentGateway {
    return this.of(this.provider);
  }

  of(provider: PaymentProvider): PaymentGateway {
    return provider === 'doku' ? this.doku : this.duitku;
  }

  /**
   * The ways to pay `total` with their fees, limited to the channels active
   * on the DOKU account. Empty on Duitku, whose own page offers the methods
   * and adds the fee.
   */
  options(total: number): PaymentOption[] {
    return this.provider === 'doku'
      ? paymentOptionsFor(total, this.activeChannels)
      : [];
  }

  /**
   * The chosen option for `total`, or null when there is nothing to choose.
   * Always priced here: no amount is taken from the client.
   */
  choose(total: number, code: string | undefined): PaymentOption | null {
    const options = this.options(total);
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
