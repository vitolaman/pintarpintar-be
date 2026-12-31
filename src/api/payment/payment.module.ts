import { Module } from '@nestjs/common';
import { DokuClient } from './doku/doku.client';
import { DuitkuClient } from './duitku/duitku.client';
import { OrderFulfillmentService } from './order-fulfillment.service';
import { OrderPaymentRecheckService } from './order-payment-recheck.service';
import { OrderPaymentService } from './order-payment.service';
import { ProPaymentService } from './pro-payment.service';
import { PaymentCallbackController } from './payment-callback.controller';
import { PaymentGateways } from './payment-gateways.service';
import { PaymentJobsService } from './payment-jobs.service';

@Module({
  controllers: [PaymentCallbackController],
  providers: [
    DuitkuClient,
    DokuClient,
    PaymentGateways,
    OrderFulfillmentService,
    OrderPaymentService,
    OrderPaymentRecheckService,
    ProPaymentService,
    PaymentJobsService,
  ],
  exports: [PaymentGateways, OrderPaymentService, ProPaymentService],
})
export class PaymentModule {}
