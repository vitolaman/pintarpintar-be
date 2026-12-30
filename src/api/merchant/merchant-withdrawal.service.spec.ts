import { createHash } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { MerchantPayoutAccount } from '../payout-account/entities/merchant-payout-account.entity';
import { User } from '../user/entities/user.entity';
import {
  ConfirmWithdrawalDto,
  RequestWithdrawalCodeDto,
} from './dto/withdrawal.dto';
import { MerchantPayout } from './entities/merchant-payout.entity';
import { MerchantWallet } from './entities/merchant-wallet.entity';
import { MerchantWithdrawalVerification } from './entities/merchant-withdrawal-verification.entity';
import { Merchant } from './entities/merchant.entity';
import { MerchantService } from './merchant.service';
import {
  maskEmail,
  MerchantWithdrawalService,
} from './merchant-withdrawal.service';
import {
  queueWithdrawalCodeEmail,
  queueWithdrawalRequestedEmail,
} from '~/api/email/events/merchant-emails';

jest.mock('~/api/email/events/merchant-emails', () => ({
  queueWithdrawalCodeEmail: jest.fn(),
  queueWithdrawalRequestedEmail: jest.fn(),
}));

const ACCOUNT_ID = '20000000-0000-4000-8000-000000000001';
const VERIFICATION_ID = '30000000-0000-4000-8000-000000000001';
const sentCode = jest.mocked(queueWithdrawalCodeEmail);
const requestedEmail = jest.mocked(queueWithdrawalRequestedEmail);

describe('MerchantWithdrawalService', () => {
  const execute = jest.fn();
  const setParameter = jest.fn();
  const builder = {
    update: () => builder,
    set: () => builder,
    where: () => builder,
    setParameter: (name: string, value: unknown) => {
      setParameter(name, value);
      return builder;
    },
    execute,
  };
  const account = {
    id: ACCOUNT_ID,
    bankName: 'BCA',
    maskedAccountNumber: '•••• 2841',
    accountHolderName: 'Budi Santoso',
  };
  let settled: string;
  let merchantId: string;
  let verifications: MerchantWithdrawalVerification[];
  let saves: unknown[][];
  let manager: Record<string, jest.Mock | (() => typeof builder)>;
  let service: MerchantWithdrawalService;

  const lastCode = () => sentCode.mock.calls.at(-1)![1].code;

  beforeEach(() => {
    jest.clearAllMocks();
    settled = '500000';
    merchantId = 'merchant-id';
    verifications = [];
    saves = [];
    manager = {
      findOneBy: jest.fn(async (entity, where) => {
        if (entity === Merchant) return { id: merchantId };
        if (entity === MerchantWallet) {
          return { id: 'wallet-id', settledBalance: settled };
        }
        if (entity === MerchantPayoutAccount) {
          return where.id === ACCOUNT_ID || where.isPrimary ? account : null;
        }
        return null;
      }),
      findOneByOrFail: jest.fn(async (entity) =>
        entity === User ? { id: 'user-id', email: 'budi@gmail.com' } : null,
      ),
      findOne: jest.fn(async (entity, { where }) => {
        if (entity === Merchant) return { id: merchantId };
        if (entity === MerchantWallet) {
          return { id: 'wallet-id', settledBalance: settled };
        }
        if (entity === MerchantWithdrawalVerification) {
          return (
            verifications.find(
              (row) =>
                row.id === where.id && row.merchantId === where.merchantId,
            ) ?? null
          );
        }
        return null;
      }),
      update: jest.fn(async (entity, where, values) => {
        if (entity !== MerchantWithdrawalVerification) return;
        for (const row of verifications) {
          if (row.merchantId === where.merchantId && !row.usedAt) {
            if (!row.replacedAt) Object.assign(row, values);
          }
        }
      }),
      createQueryBuilder: () => builder,
      create: jest.fn((_entity, value) => ({ ...value })),
      save: jest.fn(async (...args: unknown[]) => {
        saves.push(args);
        if (args[0] === MerchantPayout) {
          return {
            id: 'payout-id',
            requestedAt: new Date('2026-09-30T00:00:00Z'),
            ...(args[1] as object),
          };
        }
        const row = args[args.length - 1] as MerchantWithdrawalVerification;
        if (!row.id) {
          row.id = VERIFICATION_ID;
          verifications.push(row);
        }
        return row;
      }),
    };
    service = new MerchantWithdrawalService(
      {
        transaction: (work: (m: typeof manager) => unknown) => work(manager),
      } as unknown as DataSource,
      {
        findWallet: async () => ({ data: { settled_balance: 300000 } }),
      } as unknown as MerchantService,
    );
  });

  const askCode = (input: Partial<RequestWithdrawalCodeDto> = {}) =>
    service.requestCode('user-id', { amount: 200000, ...input });
  const confirm = (code: string, id = VERIFICATION_ID) =>
    service.confirm('user-id', { verification_id: id, code });
  const refusal = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (caught: HttpException) => caught,
    );
    expect(error).toBeInstanceOf(HttpException);
    return {
      status: error!.getStatus(),
      details: (error!.getResponse() as { details?: Record<string, unknown> })
        .details,
    };
  };

  describe('asking for a code', () => {
    it('emails a code for the amount and account without touching the balance', async () => {
      const { data } = await askCode();

      expect(execute).not.toHaveBeenCalled();
      expect(requestedEmail).not.toHaveBeenCalled();
      expect(sentCode).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          verificationId: VERIFICATION_ID,
          send: 1,
          merchantId: 'merchant-id',
          amount: 200000,
          feeAmount: 5000,
          bankName: 'BCA',
          maskedAccountNumber: '•••• 2841',
        }),
      );
      expect(lastCode()).toMatch(/^\d{6}$/);
      const [row] = verifications;
      expect(row).toMatchObject({
        amount: '200000',
        payoutAccountId: ACCOUNT_ID,
        attempts: 0,
        sends: 1,
      });
      // Only the hash of the code is kept.
      expect(row.codeHash).toBe(
        createHash('sha256')
          .update(`${VERIFICATION_ID}:${lastCode()}`)
          .digest('hex'),
      );
      expect(JSON.stringify(row)).not.toContain(`"${lastCode()}"`);
      expect(data).toMatchObject({
        verification_id: VERIFICATION_ID,
        email: 'bu•••@gmail.com',
        resends_left: 4,
      });
      const lifetime = data.expires_at.getTime() - row.lastSentAt.getTime();
      expect(lifetime).toBe(10 * 60_000);
      expect(
        data.resend_available_at.getTime() - row.lastSentAt.getTime(),
      ).toBe(60_000);
    });

    it('rejects an amount above the settled balance without a code', async () => {
      await expect(askCode({ amount: 600000 })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(sentCode).not.toHaveBeenCalled();
      expect(verifications).toHaveLength(0);
    });

    it('requires a primary account when none is chosen', async () => {
      (manager.findOneBy as jest.Mock).mockImplementation(async (entity) => {
        if (entity === Merchant) return { id: 'merchant-id' };
        if (entity === MerchantWallet) {
          return { id: 'wallet-id', settledBalance: settled };
        }
        return null;
      });
      await expect(askCode()).rejects.toThrow(
        'Add a primary payout account first',
      );
      expect(sentCode).not.toHaveBeenCalled();
    });

    it("rejects another merchant's account", async () => {
      await expect(
        askCode({ payout_account_id: '20000000-0000-4000-8000-000000000099' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(sentCode).not.toHaveBeenCalled();
    });

    it('fails when the code email cannot be queued', async () => {
      sentCode.mockRejectedValueOnce(new Error('queue down'));
      await expect(askCode()).rejects.toThrow('queue down');
    });
  });

  describe('confirming with the code', () => {
    it('reserves the amount and records a pending withdrawal with the fee', async () => {
      await askCode();
      const { data } = await confirm(lastCode());

      expect(setParameter).toHaveBeenCalledWith('amount', 200000);
      expect(manager.save).toHaveBeenCalledWith(
        MerchantPayout,
        expect.objectContaining({
          merchantId: 'merchant-id',
          payoutAccountId: ACCOUNT_ID,
          amount: '200000',
          feeAmount: '5000',
          status: 'pending',
          destinationBankAccount: 'BCA •••• 2841 a.n. Budi Santoso',
        }),
      );
      expect(requestedEmail).toHaveBeenCalledTimes(1);
      expect(verifications[0]).toMatchObject({ payoutId: 'payout-id' });
      expect(verifications[0].usedAt).toBeInstanceOf(Date);
      expect(data).toMatchObject({
        amount: 200000,
        fee_amount: 5000,
        transfer_amount: 195000,
        wallet: { settled_balance: 300000 },
      });
    });

    it('counts a wrong code, tells the tries left and reserves nothing', async () => {
      await askCode();
      const wrong = lastCode() === '000000' ? '000001' : '000000';

      expect(await refusal(confirm(wrong))).toEqual({
        status: 400,
        details: { reason: 'code_wrong', remaining_attempts: 4 },
      });
      expect(verifications[0].attempts).toBe(1);
      expect(execute).not.toHaveBeenCalled();
      expect(requestedEmail).not.toHaveBeenCalled();
    });

    it('locks after 5 wrong codes, even for the right one', async () => {
      await askCode();
      const right = lastCode();
      const wrong = right === '000000' ? '000001' : '000000';
      for (let attempt = 1; attempt < 5; attempt++) {
        await expect(confirm(wrong)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }

      expect((await refusal(confirm(wrong))).details).toEqual({
        reason: 'code_locked',
      });
      expect((await refusal(confirm(right))).details).toEqual({
        reason: 'code_locked',
      });
      expect(execute).not.toHaveBeenCalled();
    });

    it.each([
      [
        'expired',
        (row: MerchantWithdrawalVerification) =>
          (row.expiresAt = new Date(Date.now() - 1)),
        'code_expired',
      ],
      [
        'used',
        (row: MerchantWithdrawalVerification) => (row.usedAt = new Date()),
        'code_used',
      ],
      [
        'replaced',
        (row: MerchantWithdrawalVerification) => (row.replacedAt = new Date()),
        'code_replaced',
      ],
    ])('refuses a %s code without changes', async (_name, close, reason) => {
      await askCode();
      close(verifications[0]);

      expect((await refusal(confirm(lastCode()))).details).toEqual({ reason });
      expect(execute).not.toHaveBeenCalled();
      expect(verifications[0].attempts).toBe(0);
    });

    it('keeps only the newest verification open', async () => {
      await askCode();
      const first = verifications[0];
      first.id = 'older-id';
      await askCode({ amount: 150000 });

      expect(first.replacedAt).toBeInstanceOf(Date);
      expect(verifications).toHaveLength(2);
      expect(verifications[1].replacedAt).toBeUndefined();
    });

    it('checks the balance again when the code is sent', async () => {
      await askCode();
      settled = '100000';

      await expect(confirm(lastCode())).rejects.toThrow(
        'The amount exceeds the withdrawable balance',
      );
      expect(execute).not.toHaveBeenCalled();
    });

    it("answers 404 for another merchant's verification", async () => {
      await askCode();
      merchantId = 'other-merchant';

      await expect(confirm(lastCode())).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(
        service.resendCode('user-id', VERIFICATION_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('resending', () => {
    it('refuses a resend within 60 seconds with the time it is allowed', async () => {
      await askCode();
      const { status, details } = await refusal(
        service.resendCode('user-id', VERIFICATION_ID),
      );

      expect(status).toBe(429);
      expect(details).toMatchObject({ reason: 'code_resend_too_soon' });
      expect(sentCode).toHaveBeenCalledTimes(1);
    });

    it('sends a new code that replaces the old one and keeps the wrong tries', async () => {
      await askCode();
      const oldCode = lastCode();
      const wrong = oldCode === '000000' ? '000001' : '000000';
      await expect(confirm(wrong)).rejects.toBeInstanceOf(BadRequestException);
      verifications[0].lastSentAt = new Date(Date.now() - 61_000);

      const { data } = await service.resendCode('user-id', VERIFICATION_ID);
      const newCode = lastCode();

      expect(sentCode).toHaveBeenLastCalledWith(
        manager,
        expect.objectContaining({ send: 2 }),
      );
      expect(data.resends_left).toBe(3);
      expect(verifications[0].attempts).toBe(1);
      if (newCode !== oldCode) {
        await expect(confirm(oldCode)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
      await expect(confirm(newCode)).resolves.toMatchObject({
        data: { amount: 200000 },
      });
    });

    it('gives a fresh code after the old one expired', async () => {
      await askCode();
      verifications[0].lastSentAt = new Date(Date.now() - 11 * 60_000);
      verifications[0].expiresAt = new Date(Date.now() - 60_000);

      await service.resendCode('user-id', VERIFICATION_ID);

      expect(verifications[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
      await expect(confirm(lastCode())).resolves.toBeDefined();
    });

    it('stops after 5 codes in total', async () => {
      await askCode();
      verifications[0].sends = 5;
      verifications[0].lastSentAt = new Date(Date.now() - 61_000);

      expect(
        (await refusal(service.resendCode('user-id', VERIFICATION_ID))).details,
      ).toEqual({ reason: 'code_resend_limit' });
    });

    it('refuses a resend for a locked or used verification', async () => {
      await askCode();
      verifications[0].attempts = 5;
      verifications[0].lastSentAt = new Date(Date.now() - 61_000);

      expect(
        (await refusal(service.resendCode('user-id', VERIFICATION_ID))).details,
      ).toEqual({ reason: 'code_locked' });
    });
  });

  it.each([
    ['budi@gmail.com', 'bu•••@gmail.com'],
    ['b@gmail.com', '•••@gmail.com'],
    ['bu@x.id', 'b•••@x.id'],
  ])('masks %s as %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });

  it.each([
    [{ amount: 99999 }, true],
    [{ amount: 150000.5 }, true],
    [{ amount: 100000, payout_account_id: 'nope' }, true],
    [{ amount: 100000 }, false],
    [{ amount: '250000' }, false],
    [{ amount: '' }, true],
    [{ amount: null }, true],
  ])('validates the code request %j', async (input, hasErrors) => {
    const errors = await validate(
      plainToInstance(RequestWithdrawalCodeDto, input),
    );
    expect(errors.length > 0).toBe(hasErrors);
  });

  it.each([
    [{ verification_id: VERIFICATION_ID, code: '012345' }, false],
    [{ verification_id: VERIFICATION_ID, code: '12345' }, true],
    [{ verification_id: VERIFICATION_ID, code: '1234567' }, true],
    [{ verification_id: VERIFICATION_ID, code: 123456 }, true],
    [{ verification_id: VERIFICATION_ID, code: '12345a' }, true],
    [{ verification_id: 'nope', code: '012345' }, true],
  ])('validates the confirm request %j', async (input, hasErrors) => {
    const errors = await validate(plainToInstance(ConfirmWithdrawalDto, input));
    expect(errors.length > 0).toBe(hasErrors);
  });
});
