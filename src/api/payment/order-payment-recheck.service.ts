import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Order } from '~/api/order/entities/order.entity';
import { OrderPaymentService } from './order-payment.service';
import { PaymentStatus } from './payment-gateway';
import { PaymentGateways } from './payment-gateways.service';

const CLAIM_SIZE = 20;
const PARALLEL_REQUESTS = 5;
const MAX_FAILURES_IN_A_ROW = 3;

interface DueOrder {
  id: string;
  order_number: string;
  payment_gateway_ref: string;
  total_amount: string;
  // The next answer is the last one needed.
  is_last_check: boolean;
  // So long after expiry that checking stops even when it keeps failing.
  is_overdue: boolean;
}

type CheckOutcome = 'recovered' | 'answered' | 'unanswered';

/**
 * Asks DOKU about unpaid orders without waiting for its notification or for
 * the buyer, so a paid order is never lost when both are missing. Checks go on
 * after an order expires or is cancelled, because DOKU's page can still take
 * the money.
 */
@Injectable()
export class OrderPaymentRecheckService {
  private readonly logger = new Logger(OrderPaymentRecheckService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly gateways: PaymentGateways,
    private readonly payments: OrderPaymentService,
  ) {}

  /** Checks the orders that are due; returns how many turned out to be paid. */
  async recheckDue(): Promise<number> {
    const due = await this.claimDue();
    let recovered = 0;
    let failuresInARow = 0;
    for (let start = 0; start < due.length; start += PARALLEL_REQUESTS) {
      const outcomes = await Promise.all(
        due
          .slice(start, start + PARALLEL_REQUESTS)
          .map((order) => this.check(order)),
      );
      for (const outcome of outcomes) {
        failuresInARow = outcome === 'unanswered' ? failuresInARow + 1 : 0;
        if (outcome === 'recovered') recovered += 1;
      }
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        this.logger.warn(
          `DOKU did not answer ${failuresInARow} status checks in a row; the other due orders wait for their next check`,
        );
        break;
      }
    }
    return recovered;
  }

  // Moves the next check ahead before any request, in one statement: no lock is
  // held while DOKU answers, two instances never take the same order, and a
  // crash only delays the check.
  private async claimDue(): Promise<DueOrder[]> {
    const [orders] = await this.dataSource.query(`
      UPDATE orders SET payment_check_due_at = now() + interval '5 minutes'
      WHERE id IN (
        SELECT id FROM orders
        WHERE payment_check_due_at <= now() AND status <> 'paid'
          AND deleted_at IS NULL
        ORDER BY payment_check_due_at
        LIMIT ${CLAIM_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, order_number, payment_gateway_ref, total_amount,
        expires_at <= now() - interval '60 minutes' AS is_last_check,
        expires_at <= now() - interval '7 days' AS is_overdue
    `);
    return orders;
  }

  private async check(order: DueOrder): Promise<CheckOutcome> {
    let status: PaymentStatus;
    try {
      status = await this.gateways.of('doku').checkStatus({
        number: order.order_number,
        reference: order.payment_gateway_ref,
      });
    } catch {
      // The client has logged why.
      if (order.is_overdue) {
        await this.stopChecking(order);
        this.logger.error(
          `Order ${order.order_number}: DOKU gave no status for 7 days after expiry; checks stopped`,
        );
      }
      return 'unanswered';
    }

    try {
      if (!status.paid) {
        if (order.is_last_check) await this.stopChecking(order);
        return 'answered';
      }
      if (
        status.amount === null ||
        Number(status.amount) !== Number(order.total_amount)
      ) {
        await this.stopChecking(order);
        this.logger.error(
          `Order ${order.order_number}: DOKU reports a payment of ${status.amount} instead of ${order.total_amount}; not applied, needs a manual check`,
        );
        return 'answered';
      }
      const outcome = await this.payments.applyGatewayResult({
        ...status,
        provider: 'doku',
        orderNumber: order.order_number,
        amount: status.amount,
      });
      // Already paid: its notification arrived during this check.
      if (outcome !== 'paid') return 'answered';
      this.logger.warn(
        `Order ${order.order_number} was paid through ${status.paymentMethod ?? 'an unknown channel'} but no DOKU notification was applied; recovered by a status check`,
      );
      return 'recovered';
    } catch (error) {
      // The order stays scheduled, so the next check tries again.
      if (order.is_overdue) await this.stopChecking(order);
      this.logger.error(
        `Order ${order.order_number}: status check could not be applied${order.is_overdue ? ', checks stopped, needs a manual check' : ''}: ${error}`,
      );
      return 'answered';
    }
  }

  private async stopChecking(order: DueOrder): Promise<void> {
    await this.dataSource.manager.update(
      Order,
      { id: order.id },
      { paymentCheckDueAt: null },
    );
  }
}
