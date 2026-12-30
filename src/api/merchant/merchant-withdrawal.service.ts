import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { MerchantPayoutAccount } from '../payout-account/entities/merchant-payout-account.entity';
import { User } from '../user/entities/user.entity';
import {
  ConfirmWithdrawalDto,
  RequestWithdrawalCodeDto,
  WITHDRAWAL_CODE_LIFETIME_MS,
  WITHDRAWAL_CODE_MAX_ATTEMPTS,
  WITHDRAWAL_CODE_MAX_SENDS,
  WITHDRAWAL_CODE_RESEND_AFTER_MS,
  WITHDRAWAL_FEE,
  WithdrawalCodeResponseDto,
  WithdrawalResponseDto,
} from './dto/withdrawal.dto';
import {
  MerchantPayout,
  MerchantPayoutStatus,
} from './entities/merchant-payout.entity';
import { MerchantWallet } from './entities/merchant-wallet.entity';
import { MerchantWithdrawalVerification } from './entities/merchant-withdrawal-verification.entity';
import { Merchant } from './entities/merchant.entity';
import { MerchantService } from './merchant.service';
import {
  queueWithdrawalCodeEmail,
  queueWithdrawalRequestedEmail,
} from '~/api/email/events/merchant-emails';

// `details.reason` of a refused code, so a client can word its own message.
export type WithdrawalCodeRefusal =
  | 'code_wrong'
  | 'code_locked'
  | 'code_expired'
  | 'code_used'
  | 'code_replaced'
  | 'code_resend_limit';

const REFUSAL_MESSAGES: Record<WithdrawalCodeRefusal, string> = {
  code_wrong: 'The verification code is wrong',
  code_locked: 'Too many wrong codes, ask for a new code',
  code_expired: 'The verification code has expired, ask for a new code',
  code_used: 'This verification code was already used',
  code_replaced: 'A newer verification code was sent, use that one',
  code_resend_limit: 'No more codes can be sent, start the withdrawal again',
};

function codeRefused(
  reason: WithdrawalCodeRefusal,
  extra: Record<string, unknown> = {},
): BadRequestException {
  return new BadRequestException({
    message: REFUSAL_MESSAGES[reason],
    details: { reason, ...extra },
  });
}

function newCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function codeHash(verificationId: string, code: string): string {
  return createHash('sha256').update(`${verificationId}:${code}`).digest('hex');
}

function sameHash(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** "budi@gmail.com" -> "bu•••@gmail.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  const local = email.slice(0, at);
  return `${local.slice(0, Math.min(2, local.length - 1))}•••${email.slice(at)}`;
}

/** Why the verification can no longer confirm a withdrawal, if it cannot. */
function closedReason(
  verification: MerchantWithdrawalVerification,
  now: Date,
): WithdrawalCodeRefusal | null {
  if (verification.usedAt) return 'code_used';
  if (verification.replacedAt) return 'code_replaced';
  if (verification.attempts >= WITHDRAWAL_CODE_MAX_ATTEMPTS) {
    return 'code_locked';
  }
  if (verification.expiresAt.getTime() <= now.getTime()) return 'code_expired';
  return null;
}

type ConfirmOutcome =
  | { ok: true; payout: MerchantPayout }
  | { ok: false; refusal: BadRequestException };

/**
 * "Tarik Saldo" in two steps: a code request checks the amount and account
 * and emails a code without touching the balance; sending the code back
 * reserves the settled income for a manual transfer. The amount leaves the
 * earning and settled balances at once, so the same money cannot be requested
 * twice; a failed transfer is restored by the operator.
 */
@Injectable()
export class MerchantWithdrawalService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly merchantService: MerchantService,
  ) {}

  async requestCode(userId: string, input: RequestWithdrawalCodeDto) {
    const data = await this.dataSource.transaction(async (manager) => {
      // The merchant lock serialises code requests, so one stays open.
      const merchant = await manager.findOne(Merchant, {
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!merchant) throw new NotFoundException('Merchant not found');
      const wallet = await manager.findOneBy(MerchantWallet, {
        merchantId: merchant.id,
      });
      if (!wallet) throw new NotFoundException('Merchant wallet not found');
      assertWithinSettled(input.amount, wallet);
      const account = await findPayoutAccount(
        manager,
        merchant.id,
        input.payout_account_id,
      );
      const user = await manager.findOneByOrFail(User, { id: userId });

      await manager.update(
        MerchantWithdrawalVerification,
        { merchantId: merchant.id, usedAt: IsNull(), replacedAt: IsNull() },
        { replacedAt: new Date() },
      );
      const now = new Date();
      const verification = await manager.save(
        manager.create(MerchantWithdrawalVerification, {
          merchantId: merchant.id,
          userId,
          payoutAccountId: account.id,
          amount: String(input.amount),
          // Replaced with the real hash once the id exists.
          codeHash: '0'.repeat(64),
          expiresAt: new Date(now.getTime() + WITHDRAWAL_CODE_LIFETIME_MS),
          attempts: 0,
          sends: 1,
          lastSentAt: now,
        }),
      );
      await this.sendCode(manager, verification, account);
      return codeResponse(verification, user.email);
    });
    return { data, responseMessage: 'Withdrawal code sent' };
  }

  async resendCode(userId: string, verificationId: string) {
    const data = await this.dataSource.transaction(async (manager) => {
      const merchant = await manager.findOneBy(Merchant, { userId });
      if (!merchant) throw new NotFoundException('Merchant not found');
      const verification = await manager.findOne(
        MerchantWithdrawalVerification,
        {
          where: { id: verificationId, merchantId: merchant.id },
          lock: { mode: 'pessimistic_write' },
        },
      );
      if (!verification) {
        throw new NotFoundException('Withdrawal verification not found');
      }
      const now = new Date();
      const closed = closedReason(verification, now);
      // An expired code is what a resend is for; the other states are final.
      if (closed && closed !== 'code_expired') throw codeRefused(closed);
      if (verification.sends >= WITHDRAWAL_CODE_MAX_SENDS) {
        throw codeRefused('code_resend_limit');
      }
      const resendAt = resendAvailableAt(verification);
      if (resendAt.getTime() > now.getTime()) {
        throw new HttpException(
          {
            message: 'Wait before asking for a new code',
            details: {
              reason: 'code_resend_too_soon',
              resend_available_at: resendAt.toISOString(),
            },
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const account = await findPayoutAccount(
        manager,
        merchant.id,
        verification.payoutAccountId,
      );
      verification.sends += 1;
      verification.lastSentAt = now;
      verification.expiresAt = new Date(
        now.getTime() + WITHDRAWAL_CODE_LIFETIME_MS,
      );
      await this.sendCode(manager, verification, account);
      const user = await manager.findOneByOrFail(User, { id: userId });
      return codeResponse(verification, user.email);
    });
    return { data, responseMessage: 'Withdrawal code sent' };
  }

  async confirm(userId: string, input: ConfirmWithdrawalDto) {
    // A wrong code is counted in a committed transaction and refused after
    // it, so a refusal cannot roll the count back.
    const outcome = await this.dataSource.transaction(
      async (manager): Promise<ConfirmOutcome> => {
        const merchant = await manager.findOneBy(Merchant, { userId });
        if (!merchant) throw new NotFoundException('Merchant not found');
        // Locking the verification makes concurrent confirms succeed once.
        const verification = await manager.findOne(
          MerchantWithdrawalVerification,
          {
            where: { id: input.verification_id, merchantId: merchant.id },
            lock: { mode: 'pessimistic_write' },
          },
        );
        if (!verification) {
          throw new NotFoundException('Withdrawal verification not found');
        }
        const closed = closedReason(verification, new Date());
        if (closed) return { ok: false, refusal: codeRefused(closed) };

        if (
          !sameHash(
            verification.codeHash,
            codeHash(verification.id, input.code),
          )
        ) {
          verification.attempts += 1;
          await manager.save(verification);
          const remaining =
            WITHDRAWAL_CODE_MAX_ATTEMPTS - verification.attempts;
          return {
            ok: false,
            refusal:
              remaining > 0
                ? codeRefused('code_wrong', { remaining_attempts: remaining })
                : codeRefused('code_locked'),
          };
        }

        const payout = await reserveWithdrawal(manager, merchant, verification);
        verification.usedAt = new Date();
        verification.payoutId = payout.id;
        await manager.save(verification);
        return { ok: true, payout };
      },
    );
    if ('refusal' in outcome) throw outcome.refusal;

    const { payout } = outcome;
    const { data: wallet } = await this.merchantService.findWallet(userId);
    const data: WithdrawalResponseDto = {
      id: payout.id,
      status: payout.status,
      amount: Number(payout.amount),
      fee_amount: Number(payout.feeAmount),
      transfer_amount: Number(payout.amount) - Number(payout.feeAmount),
      destination: payout.destinationBankAccount,
      requested_at: payout.requestedAt,
      wallet,
    };
    return { data, responseMessage: 'Request withdrawal success' };
  }

  private async sendCode(
    manager: EntityManager,
    verification: MerchantWithdrawalVerification,
    account: MerchantPayoutAccount,
  ): Promise<void> {
    const code = newCode();
    verification.codeHash = codeHash(verification.id, code);
    await manager.save(verification);
    await queueWithdrawalCodeEmail(manager, {
      verificationId: verification.id,
      send: verification.sends,
      merchantId: verification.merchantId,
      code,
      amount: Number(verification.amount),
      feeAmount: WITHDRAWAL_FEE,
      bankName: account.bankName,
      maskedAccountNumber: account.maskedAccountNumber,
      accountHolderName: account.accountHolderName,
      expiresAt: verification.expiresAt,
    });
  }
}

function resendAvailableAt(verification: MerchantWithdrawalVerification): Date {
  return new Date(
    verification.lastSentAt.getTime() + WITHDRAWAL_CODE_RESEND_AFTER_MS,
  );
}

function codeResponse(
  verification: MerchantWithdrawalVerification,
  email: string,
): WithdrawalCodeResponseDto {
  return {
    verification_id: verification.id,
    email: maskEmail(email),
    expires_at: verification.expiresAt,
    resend_available_at: resendAvailableAt(verification),
    resends_left: WITHDRAWAL_CODE_MAX_SENDS - verification.sends,
  };
}

function assertWithinSettled(amount: number, wallet: MerchantWallet): void {
  if (amount > Number(wallet.settledBalance)) {
    throw new BadRequestException(
      'The amount exceeds the withdrawable balance',
    );
  }
}

async function findPayoutAccount(
  manager: EntityManager,
  merchantId: string,
  accountId: string | undefined,
): Promise<MerchantPayoutAccount> {
  const account = accountId
    ? await manager.findOneBy(MerchantPayoutAccount, {
        id: accountId,
        merchantId,
      })
    : await manager.findOneBy(MerchantPayoutAccount, {
        merchantId,
        isPrimary: true,
      });
  if (account) return account;
  if (accountId) throw new NotFoundException('Payout account not found');
  throw new BadRequestException('Add a primary payout account first');
}

/**
 * Reserves the verified amount and records the pending withdrawal. The rules
 * are checked again here because the balance or account may have changed
 * since the code was sent.
 */
async function reserveWithdrawal(
  manager: EntityManager,
  merchant: Merchant,
  verification: MerchantWithdrawalVerification,
): Promise<MerchantPayout> {
  const amount = Number(verification.amount);
  const wallet = await manager.findOne(MerchantWallet, {
    where: { merchantId: merchant.id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!wallet) throw new NotFoundException('Merchant wallet not found');
  assertWithinSettled(amount, wallet);
  const account = await findPayoutAccount(
    manager,
    merchant.id,
    verification.payoutAccountId,
  );

  await manager
    .createQueryBuilder()
    .update(MerchantWallet)
    .set({
      earningBalance: () => 'earning_balance - :amount',
      settledBalance: () => 'settled_balance - :amount',
    })
    .where('id = :id', { id: wallet.id })
    .setParameter('amount', amount)
    .execute();
  const saved = await manager.save(
    MerchantPayout,
    manager.create(MerchantPayout, {
      merchantId: merchant.id,
      payoutAccountId: account.id,
      amount: String(amount),
      feeAmount: String(WITHDRAWAL_FEE),
      status: MerchantPayoutStatus.PENDING,
      destinationBankAccount: `${account.bankName} ${account.maskedAccountNumber} a.n. ${account.accountHolderName}`,
    }),
  );
  await queueWithdrawalRequestedEmail(manager, {
    payoutId: saved.id,
    merchantId: merchant.id,
    amount,
    feeAmount: WITHDRAWAL_FEE,
    bankName: account.bankName,
    maskedAccountNumber: account.maskedAccountNumber,
    accountHolderName: account.accountHolderName,
    requestedAt: new Date(),
  });
  return saved;
}
