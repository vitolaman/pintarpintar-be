import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { compare } from 'bcryptjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { In, Repository } from 'typeorm';
import { Mentor } from '../mentor/entities/mentor.entity';
import { Merchant } from '../merchant/entities/merchant.entity';
import { PushOutbox } from '../notification/entities/push-outbox.entity';
import { UserPushToken } from '../notification/entities/user-push-token.entity';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateCurrentUserBodyDto } from './dto/update-current-user.req.dto';
import { User } from './entities/user.entity';
import { UserService } from './user.service';

describe('UserService', () => {
  let repository: jest.Mocked<Partial<Repository<User>>>;
  let service: UserService;

  const user = {
    id: '06f7152e-7cc9-42f6-a4f0-8a84eb31e384',
    name: 'John Doe',
    email: 'john@example.com',
    passwordHash:
      '$2a$10$zI1nd0RSP99PsAmmM1gZhe3nLlN8PbePfaLYGvA2xKgsmGe98/tSC',
    created_at: new Date('2026-09-01T00:00:00.000Z'),
    updated_at: new Date('2026-09-01T00:00:00.000Z'),
    isMentor: false,
    isMerchant: false,
    deletedBy: null,
  } as User;

  beforeEach(() => {
    repository = {
      create: jest.fn(),
      exists: jest.fn(),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      save: jest.fn(),
      softDelete: jest.fn(),
    };
    service = new UserService(repository as Repository<User>);
  });

  it('normalizes registration fields and stores a bcrypt password hash', async () => {
    repository.exists.mockResolvedValue(false);
    repository.create.mockImplementation((input) => input as User);
    repository.save.mockImplementation(
      (async (input) => ({ ...user, ...input }) as User) as never,
    );

    const created = await service.create({
      name: '  John Doe  ',
      email: '  JOHN@EXAMPLE.COM ',
      password: 'password1',
    });

    expect(created.name).toBe('John Doe');
    expect(created.email).toBe('john@example.com');
    expect(created.passwordHash).not.toBe('password1');
    await expect(compare('password1', created.passwordHash)).resolves.toBe(
      true,
    );
  });

  it('rejects duplicate normalized emails before creating a user', async () => {
    repository.exists.mockResolvedValue(true);

    await expect(
      service.create({
        name: 'John Doe',
        email: 'JOHN@EXAMPLE.COM',
        password: 'password1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only name after normalization', async () => {
    await expect(
      service.create({
        name: '   ',
        email: 'john@example.com',
        password: 'password1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns the current user without the password hash', async () => {
    const rawRow = {
      id: user.id,
      name: user.name,
      email: user.email,
      is_mentor: false,
      is_merchant: false,
      created_at: user.created_at,
      updated_at: user.updated_at,
      mentor_id: null,
      merchant_id: null,
    };
    const builder = {
      leftJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue(rawRow),
    };
    repository.createQueryBuilder = jest.fn().mockReturnValue(builder);

    const result = await service.findCurrentUser(user.id);

    expect(result).toMatchObject({
      id: user.id,
      name: user.name,
      is_mentor: false,
      is_merchant: false,
      mentor_id: null,
      merchant_id: null,
    });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('reports a missing current user as not found', async () => {
    const builder = {
      leftJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue(null),
    };
    repository.createQueryBuilder = jest.fn().mockReturnValue(builder);

    await expect(service.findCurrentUser(user.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  const currentUserRow = (overrides: Record<string, unknown> = {}) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    is_mentor: false,
    is_merchant: true,
    created_at: user.created_at,
    updated_at: user.updated_at,
    mentor_id: null,
    merchant_id: 'c8a64b8f-2f0b-4c4e-9a43-2f4c1f2d7a10',
    ...overrides,
  });

  const mockCurrentUserQuery = (row: Record<string, unknown>) => {
    const builder = {
      leftJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue(row),
    };
    repository.createQueryBuilder = jest.fn().mockReturnValue(builder);
  };

  it('updates only the current user name and returns the full current user', async () => {
    repository.findOneBy.mockResolvedValue({ ...user });
    repository.save.mockImplementation(
      (async (input) => ({ ...user, ...input }) as User) as never,
    );
    mockCurrentUserQuery(currentUserRow({ name: 'Jane Doe' }));

    const result = await service.updateCurrentUser(user.id, '  Jane Doe  ');

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: user.id, name: 'Jane Doe' }),
    );
    expect(result).toMatchObject({
      id: user.id,
      name: 'Jane Doe',
      merchant_id: 'c8a64b8f-2f0b-4c4e-9a43-2f4c1f2d7a10',
    });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('soft-deletes the current user, deactivates the merchant, and returns no hash', async () => {
    const manager = {
      save: jest.fn(async (_entity, input) => input),
      softDelete: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    (repository as Record<string, unknown>).manager = {
      transaction: jest.fn((callback) => callback(manager)),
    };
    repository.findOneBy.mockResolvedValue({ ...user });
    mockCurrentUserQuery(currentUserRow());

    const result = await service.deleteCurrentUser(user.id);

    expect(manager.save).toHaveBeenCalledWith(
      User,
      expect.objectContaining({ deletedBy: user.id }),
    );
    expect(manager.softDelete).toHaveBeenCalledWith(User, { id: user.id });
    expect(manager.update).toHaveBeenCalledWith(
      Merchant,
      { userId: user.id },
      { status: 'inactive' },
    );
    expect(manager.update).toHaveBeenCalledWith(
      Mentor,
      { userId: user.id },
      { status: 'inactive' },
    );
    expect(manager.delete).toHaveBeenCalledWith(UserPushToken, {
      userId: user.id,
    });
    expect(manager.update).toHaveBeenCalledWith(
      PushOutbox,
      { userId: user.id, status: In(['pending', 'claimed']) },
      { status: 'discarded', lastError: 'User account deleted' },
    );
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).toMatchObject({
      id: user.id,
      email: user.email,
      merchant_id: 'c8a64b8f-2f0b-4c4e-9a43-2f4c1f2d7a10',
    });
  });
});

describe('user request DTOs', () => {
  it('trims the name and rejects a blank or null one', async () => {
    expect(
      plainToInstance(UpdateCurrentUserBodyDto, { name: '  Jane ' }).name,
    ).toBe('Jane');
    for (const name of ['', '  ', null]) {
      const errors = await validate(
        plainToInstance(UpdateCurrentUserBodyDto, { name }),
      );
      expect(errors.map((error) => error.property)).toEqual(['name']);
    }
  });

  it.each([[''], [null]])(
    'rejects a password change with %j as either password',
    async (password) => {
      const errors = await validate(
        plainToInstance(ChangePasswordDto, {
          current_password: password,
          new_password: password,
        }),
      );
      expect(errors.map((error) => error.property)).toEqual([
        'current_password',
        'new_password',
      ]);
      for (const error of errors) {
        expect(error.constraints).toHaveProperty('isNotEmpty');
      }
    },
  );

  it('keeps the spaces of a password', () => {
    const dto = plainToInstance(ChangePasswordDto, {
      current_password: ' lama123 ',
      new_password: ' baru1234 ',
    });
    expect(dto).toMatchObject({
      current_password: ' lama123 ',
      new_password: ' baru1234 ',
    });
  });
});
