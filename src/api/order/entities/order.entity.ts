import { Column, Entity } from 'typeorm';
import { BaseEntity } from '~/common/entities/base-entity';

export enum OrderStatus {
  PENDING = 'pending',
  PAID = 'paid',
  EXPIRED = 'expired',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

@Entity({ name: 'orders' })
export class Order extends BaseEntity {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  // `ORD-YYYYMMDD-NNNN`, dated in Asia/Jakarta; also the gateway's order id.
  @Column({ name: 'order_number', type: 'varchar', length: 20, nullable: true })
  orderNumber: string | null;

  @Column({ name: 'coupon_id', type: 'uuid', nullable: true })
  couponId: string | null;

  @Column({ name: 'discount_code_id', type: 'uuid', nullable: true })
  discountCodeId: string | null;

  // The amount to pay: after code discounts, plus the platform fee and the
  // payment fee its buyer pays.
  @Column({ name: 'total_amount', type: 'numeric' })
  totalAmount: string;

  @Column({ name: 'discount_amount', type: 'numeric' })
  discountAmount: string;

  // The platform fee the buyer paid; only orders from before 2026-12-12 have
  // one. Each item stores its own fee and payer.
  @Column({ name: 'platform_fee_amount', type: 'numeric', default: 0 })
  platformFeeAmount: string;

  // Constrained by `chk_orders_status` to the `OrderStatus` values.
  @Column({ type: 'varchar' })
  status: string;

  // The gateway the payment was opened on; null for a free purchase and for
  // rows older than the column, which are Duitku's.
  @Column({
    name: 'payment_provider',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  paymentProvider: string | null;

  // The gateway fee the buyer adds (Biaya pembayaran), in `total_amount`.
  @Column({ name: 'payment_fee_amount', type: 'numeric', default: 0 })
  paymentFeeAmount: string;

  // Duitku's invoice reference, or our DOKU create request id.
  @Column({ name: 'payment_gateway_ref', type: 'varchar', nullable: true })
  paymentGatewayRef: string | null;

  @Column({ name: 'payment_url', type: 'text', nullable: true })
  paymentUrl: string | null;

  // Channel reported on payment: Duitku's code (`BC`) or DOKU's id (`QRIS`).
  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  paymentMethod: string | null;

  @Column({ name: 'expires_at', type: 'timestamp', nullable: true })
  expiresAt: Date | null;

  // When to ask DOKU for the status next; null when no check is needed.
  @Column({ name: 'payment_check_due_at', type: 'timestamp', nullable: true })
  paymentCheckDueAt: Date | null;

  @Column({ name: 'paid_at', type: 'timestamp', nullable: true })
  paidAt: Date | null;

  // Asia/Jakarta date on which merchant income becomes withdrawable.
  @Column({ name: 'settlement_date', type: 'date', nullable: true })
  settlementDate: string | null;

  @Column({ name: 'settled_at', type: 'timestamp', nullable: true })
  settledAt: Date | null;
}
