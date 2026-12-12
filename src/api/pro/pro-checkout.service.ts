import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ProPlan } from './entities/pro-plan.entity';
import {
  ProTransaction,
  ProTransactionStatus,
} from './entities/pro-transaction.entity';
import { Merchant } from '~/api/merchant/entities/merchant.entity';
import { User } from '~/api/user/entities/user.entity';
import { ProPaymentService } from '~/api/payment/pro-payment.service';
import {
  MINIMUM_PAYMENT_AMOUNT,
  PAYMENT_EXPIRY_MINUTES,
} from '~/api/payment/payment.constants';
import { providerOf } from '~/api/payment/payment-gateway';
import { PaymentGateways } from '~/api/payment/payment-gateways.service';
import { toPaymentOptionResponse } from '~/api/payment/payment-options';
import { queueProSubscriptionAwaitingPaymentEmail } from '~/api/email/events/pro-subscription-emails';
import { jakartaDate } from '~/api/payment/order-payment.service';

export const PRO_PAYMENT_WAITING =
  'A Pro payment is still waiting. Finish or cancel it first.';

@Injectable()
export class ProCheckoutService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly gateways: PaymentGateways,
    private readonly payments: ProPaymentService,
  ) {}

  /**
   * Preview the pricing for a Pro plan subscription. Pro has no discount codes;
   * the request DTO refuses one.
   */
  async preview(userId: string, planId: string) {
    const plan = await this.dataSource.manager.findOne(ProPlan, {
      where: { id: planId, isOffered: true },
    });
    if (!plan) throw new NotFoundException('Pro plan not found');

    const discountAmount = 0;
    const totalAmount = Number(plan.price) - discountAmount;

    if (totalAmount > 0 && totalAmount < MINIMUM_PAYMENT_AMOUNT) {
      throw new BadRequestException(
        `Minimum payment amount is ${MINIMUM_PAYMENT_AMOUNT}`,
      );
    }

    return {
      data: {
        plan_id: plan.id,
        plan_name: plan.name,
        duration_months: plan.durationMonths,
        base_price: Number(plan.price),
        discount_amount: discountAmount,
        total_amount: totalAmount,
        payment_options: this.gateways
          .options(totalAmount)
          .map(toPaymentOptionResponse),
      },
      responseMessage: 'Preview Pro subscription success',
    };
  }

  /**
   * Create a Pro subscription transaction and its gateway invoice.
   * A Rp0 subscription is marked paid immediately without invoicing.
   */
  async checkout(userId: string, planId: string, paymentOption?: string) {
    const user = await this.dataSource.manager.findOneByOrFail(User, {
      id: userId,
    });

    const merchant = await this.dataSource.manager.findOne(Merchant, {
      where: { userId },
    });
    if (!merchant) throw new NotFoundException('Merchant not found');

    const { transaction, planAmount, option } =
      await this.dataSource.transaction((manager) =>
        this.createTransaction(
          manager,
          userId,
          merchant.id,
          planId,
          paymentOption,
        ),
      );

    // For free plans (Rp0), mark as paid immediately
    if (planAmount === 0) {
      await this.payments.applyGatewayResult({
        transactionNumber: transaction.transactionNumber!,
        provider: null,
        paid: true,
        amount: '0',
        reference: null,
        paymentMethod: null,
        settlementDate: null,
      });
      const updated = await this.dataSource.manager.findOne(ProTransaction, {
        where: { id: transaction.id },
      });
      return {
        data: toCheckoutResponse(updated!),
        responseMessage: 'Pro subscription purchased successfully',
      };
    }

    // Open the gateway's invoice for paid plans
    try {
      const invoice = await this.gateways
        .of(providerOf(transaction))
        .createInvoice({
          returnParams: { type: 'pro', subscription_id: transaction.id },
          orderNumber: transaction.transactionNumber!,
          amount: Number(transaction.totalAmount),
          productDetails: `Pintar Pintar Pro - ${transaction.planName} (${transaction.durationMonths} bulan)`,
          email: user.email,
          customerName: user.name,
          items: [
            {
              name: transaction.planName!,
              price: planAmount,
            },
            ...(option?.fee
              ? [{ name: 'Biaya pembayaran', price: option.fee }]
              : []),
          ],
          channels: option?.channels,
        });

      await this.dataSource.manager.update(
        ProTransaction,
        { id: transaction.id },
        {
          paymentGatewayRef: invoice.reference,
          paymentUrl: invoice.paymentUrl,
        },
      );

      await queueProSubscriptionAwaitingPaymentEmail(
        this.dataSource.manager,
        transaction.id,
      );
    } catch (error) {
      await this.payments.failTransaction(transaction.id);
      throw error;
    }

    const updated = await this.dataSource.manager.findOne(ProTransaction, {
      where: { id: transaction.id },
    });

    return {
      data: toCheckoutResponse(updated!),
      responseMessage: 'Pro subscription checkout created',
    };
  }

  private async createTransaction(
    manager: EntityManager,
    userId: string,
    merchantId: string,
    planId: string,
    paymentOption: string | undefined,
  ) {
    await assertNoWaitingPayment(manager, merchantId);

    const plan = await manager.findOne(ProPlan, {
      where: { id: planId, isOffered: true },
    });
    if (!plan) throw new NotFoundException('Pro plan not found');

    const discountAmount = 0;
    const totalAmount = Number(plan.price) - discountAmount;

    if (totalAmount > 0 && totalAmount < MINIMUM_PAYMENT_AMOUNT) {
      throw new BadRequestException(
        `Minimum payment amount is ${MINIMUM_PAYMENT_AMOUNT}`,
      );
    }

    if (totalAmount > 0) this.gateways.current.assertConfigured();
    const option =
      totalAmount > 0 ? this.gateways.choose(totalAmount, paymentOption) : null;

    const now = new Date();

    // Generate transaction number first
    const transactionNumber = await nextProTransactionNumber(manager);

    const transaction = await manager.save(ProTransaction, {
      userId,
      merchantId,
      planId,
      planName: plan.name,
      durationMonths: plan.durationMonths,
      totalAmount: String(option?.total ?? totalAmount),
      paymentFeeAmount: String(option?.fee ?? 0),
      paymentProvider: totalAmount > 0 ? this.gateways.provider : null,
      discountAmount: discountAmount.toString(),
      status: ProTransactionStatus.PENDING,
      expiresAt: new Date(now.getTime() + PAYMENT_EXPIRY_MINUTES * 60 * 1000),
      transactionNumber,
    } as ProTransaction);

    return { transaction, planAmount: totalAmount, option };
  }

  /**
   * Asks the transaction's gateway for its status, recovering a missed
   * notification. A success is applied exactly like a verified notification;
   * any other result leaves the transaction unchanged.
   */
  async checkPayment(userId: string, transactionId: string) {
    const find = () =>
      this.dataSource.manager.findOneBy(ProTransaction, {
        id: transactionId,
        userId,
      });
    const transaction = await find();
    if (!transaction) throw new NotFoundException('Pro transaction not found');

    if (
      transaction.status !== ProTransactionStatus.PAID &&
      transaction.paymentGatewayRef
    ) {
      const provider = providerOf(transaction);
      const status = await this.gateways.of(provider).checkStatus({
        number: transaction.transactionNumber,
        reference: transaction.paymentGatewayRef,
      });
      if (status.paid) {
        await this.payments.applyGatewayResult({
          ...status,
          provider,
          transactionNumber: transaction.transactionNumber,
          amount: status.amount ?? transaction.totalAmount,
        });
      }
    }
    return {
      data: toCheckoutResponse(await find()),
      responseMessage: 'Check payment success',
    };
  }

  async cancel(userId: string, transactionId: string): Promise<void> {
    await this.payments.cancel(userId, transactionId);
  }
}

// One unpaid checkout per merchant. The lock makes concurrent checkouts of one
// merchant take turns, so only the first passes this check; an expired pending
// transaction no longer blocks.
async function assertNoWaitingPayment(
  manager: EntityManager,
  merchantId: string,
): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `pro-checkout:${merchantId}`,
  ]);
  const [waiting] = await manager.query(
    `SELECT id FROM pro_transactions
     WHERE merchant_id = $1 AND status = 'pending' AND expires_at > now()
       AND deleted_at IS NULL
     LIMIT 1`,
    [merchantId],
  );
  if (waiting) throw new ConflictException(PRO_PAYMENT_WAITING);
}

// `PRO-YYYYMMDD-NNNN` on the Asia/Jakarta date.
async function nextProTransactionNumber(
  manager: EntityManager,
): Promise<string> {
  const day = (await jakartaDate(manager)).replace(/-/g, '');
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    `pro-transaction:${day}`,
  ]);
  const [{ last }] = await manager.query(
    `SELECT max(substring(transaction_number FROM 15)::integer) AS last
     FROM pro_transactions WHERE transaction_number LIKE $1`,
    [`PRO-${day}-%`],
  );
  return `PRO-${day}-${String((last ?? 0) + 1).padStart(4, '0')}`;
}

function toCheckoutResponse(transaction: ProTransaction) {
  const paymentFee = Number(transaction.paymentFeeAmount ?? 0);
  return {
    transaction_id: transaction.id,
    transaction_number: transaction.transactionNumber,
    amount:
      Number(transaction.totalAmount) +
      Number(transaction.discountAmount) -
      paymentFee,
    discount_amount: Number(transaction.discountAmount),
    payment_fee_amount: paymentFee,
    total_amount: Number(transaction.totalAmount),
    status: transaction.status,
    payment_reference: transaction.paymentGatewayRef,
    payment_url: transaction.paymentUrl,
    created_at: transaction.created_at,
    expires_at: transaction.expiresAt,
    paid_at: transaction.paidAt,
  };
}
