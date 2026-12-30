import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { ClassAccessService } from './class-access.service';
import { DEFAULT_TUTOR_PERMISSIONS } from './class-permissions';
import { TUTOR_PERMISSION_FIXTURES } from './testing/tutor-permission-fixtures';
import { ClassService } from './class.service';
import { Class, ClassStatus, ClassType } from './entities/class.entity';
import { ClassMentor } from './entities/class-mentor.entity';
import { Meeting } from './entities/meeting.entity';
import { queueClassTutorAssignedEmail } from '~/api/email/events/class-tutor-emails';

jest.mock('~/api/email/events/class-tutor-emails', () => ({
  queueClassTutorAssignedEmail: jest.fn(),
}));

describe('ClassService.inviteMentor', () => {
  const ownerId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const mentorId = '50000000-0000-4000-8000-000000000001';
  const input = { email: 'Mentor@Example.com', role: 'lead' as const };
  let manager: Record<string, jest.Mock>;
  let service: ClassService;

  beforeEach(() => {
    manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ id: classId }])
        .mockResolvedValueOnce([{ id: mentorId }])
        .mockResolvedValueOnce([
          {
            id: 'link-id',
            class_id: classId,
            mentor_id: mentorId,
            name: 'Mentor',
            email: 'mentor@example.com',
            avatar_object_key: null,
            role: 'lead',
            permissions: TUTOR_PERMISSION_FIXTURES.lead,
          },
        ]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((_target, value) => value),
      save: jest.fn(async (_target, value) => ({ ...value, id: 'link-id' })),
    };
    const classMentors = {
      manager: { transaction: jest.fn((callback) => callback(manager)) },
    } as unknown as Repository<ClassMentor>;
    const unused = {} as never;

    service = new ClassService(unused, unused, classMentors, unused, unused);
  });

  it('assigns an active mentor found by email to the owner class', async () => {
    await expect(
      service.inviteMentor(ownerId, classId, input),
    ).resolves.toMatchObject({
      data: { id: 'link-id', email: 'mentor@example.com', avatar_url: null },
      responseMessage: 'Invite mentor success',
    });
    expect(manager.save).toHaveBeenCalledWith(
      ClassMentor,
      expect.objectContaining({
        class_id: classId,
        mentor_id: mentorId,
        role: 'lead',
        permissions: expect.objectContaining({
          materi: { lihat: true, tambah: false, edit: false, delete: false },
          nilai: { lihat: true, tambah: false, edit: false, delete: false },
        }),
      }),
    );
    expect(manager.query.mock.calls[0][0]).toContain('FOR UPDATE OF class');
    expect(manager.query.mock.calls[0][1]).toEqual([classId, ownerId]);
    expect(manager.query.mock.calls[1][1]).toEqual(['Mentor@Example.com']);
    expect(queueClassTutorAssignedEmail).toHaveBeenCalledWith(
      manager,
      'link-id',
    );
  });

  it('hides classes of other merchants behind 404', async () => {
    manager.query.mockReset().mockResolvedValueOnce([]);

    await expect(
      service.inviteMentor(ownerId, classId, input),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects an email without an active mentor account', async () => {
    manager.query
      .mockReset()
      .mockResolvedValueOnce([{ id: classId }])
      .mockResolvedValueOnce([]);

    await expect(
      service.inviteMentor(ownerId, classId, input),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a mentor already assigned to the class', async () => {
    manager.findOne.mockResolvedValue({ id: 'existing-link' });

    await expect(
      service.inviteMentor(ownerId, classId, input),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });
});

describe('ClassService access control', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const merchantId = '20000000-0000-4000-8000-000000000001';
  let query: jest.Mock;
  let manager: Record<string, jest.Mock>;
  let classes: Record<string, unknown>;
  let enrollments: Record<string, jest.Mock>;
  let service: ClassService;

  beforeEach(() => {
    query = jest.fn();
    manager = {
      query,
      create: jest.fn((_target, value) => value),
      save: jest.fn(async (...args: unknown[]) => ({
        id: 'new-id',
        ...(args[args.length - 1] as object),
      })),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
    };
    manager.transaction = jest.fn((callback) => callback(manager));
    classes = {
      manager,
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ ...value, id: 'new-id' })),
      findOne: jest.fn().mockResolvedValue({ id: classId }),
    };
    const builder: Record<string, jest.Mock> = {};
    for (const method of [
      'innerJoin',
      'where',
      'select',
      'orderBy',
      'addOrderBy',
      'offset',
      'limit',
    ]) {
      builder[method] = jest.fn(() => builder);
    }
    builder.getCount = jest.fn().mockResolvedValue(1);
    builder.getRawMany = jest.fn().mockResolvedValue([
      {
        id: 'enrollment-id',
        user_id: 'student-id',
        class_id: classId,
        join_date: '2026-09-01',
        progress: '40',
        created_at: new Date('2026-09-01T00:00:00.000Z'),
        student_id: 'student-id',
        student_name: 'John Doe',
        student_email: 'john.doe@example.com',
      },
    ]);
    enrollments = { createQueryBuilder: jest.fn(() => builder) };
    const unused = {} as never;

    service = new ClassService(
      classes as never,
      unused,
      unused,
      enrollments as never,
      new ClassAccessService({ manager: { query } } as never),
    );
  });

  it.each([
    ['an unrelated user', [{ is_owner: false, role: null }]],
    ['an unknown class', []],
  ])('hides class detail from %s', async (_label, rows) => {
    query.mockResolvedValue(rows);

    await expect(service.getClassById(userId, classId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lets a moderator see the class', async () => {
    query.mockResolvedValue([
      {
        is_owner: false,
        role: 'moderator',
        permissions: TUTOR_PERMISSION_FIXTURES.moderator,
      },
    ]);

    await expect(service.getClassById(userId, classId)).resolves.toMatchObject({
      data: { id: classId },
      responseMessage: 'Get class detail success',
    });
  });

  it('copies only declared fields when the owner creates a class', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);
    const input = {
      title: 'Kelas Baru',
      original_price: 100000,
      id: 'existing-class-of-another-merchant',
      merchant_id: 'someone-else',
    };

    await service.createClass(userId, merchantId, input as never);

    expect(manager.create).toHaveBeenCalledWith(
      Class,
      expect.not.objectContaining({ id: expect.anything() }),
    );
    expect(manager.create).toHaveBeenCalledWith(
      Class,
      expect.objectContaining({ merchant_id: merchantId, title: 'Kelas Baru' }),
    );
  });

  it('rejects creating a class under a merchant the caller does not own', async () => {
    query.mockResolvedValue([]);

    await expect(
      service.createClass(userId, merchantId, { title: 'X' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects a new class whose discount exceeds the list price', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);

    await expect(
      service.createClass(userId, merchantId, {
        title: 'X',
        skill_category: 'Teknik Sipil',
        original_price: 100000,
        discount_price: 120000,
      }),
    ).rejects.toThrow('discount_price must not exceed original_price');
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('stores the class kind and prices and answers in API names', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);

    const response = await service.createClass(userId, merchantId, {
      title: 'Bootcamp',
      type: 'bootcamp',
      skill_category: 'Teknik Sipil',
      original_price: 300000,
      discount_price: 250000,
    });

    expect(manager.create).toHaveBeenCalledWith(
      Class,
      expect.objectContaining({
        type: ClassType.LIVE_BOOTCAMP,
        skill_category: 'Teknik Sipil',
        originalPrice: 300000,
        discountedPrice: 250000,
      }),
    );
    expect(response.data).toMatchObject({
      type: 'bootcamp',
      skill_category: 'Teknik Sipil',
      original_price: 300000,
      discount_price: 250000,
    });
    expect(response.data).not.toHaveProperty('originalPrice');
    expect(response.data).not.toHaveProperty('discountedPrice');
  });

  it.each([
    ['kelas', ClassType.VIDEO],
    ['bootcamp', ClassType.LIVE_BOOTCAMP],
  ] as const)(
    'filters the merchant class list by kind %s',
    async (kind, stored) => {
      query.mockResolvedValue([{ '?column?': 1 }]);
      const builder: Record<string, jest.Mock> = {};
      for (const method of [
        'where',
        'andWhere',
        'orderBy',
        'addOrderBy',
        'skip',
        'take',
      ]) {
        builder[method] = jest.fn(() => builder);
      }
      builder.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
      classes.createQueryBuilder = jest.fn(() => builder);

      await service.getClassesByMerchant(userId, merchantId, { type: kind });

      expect(builder.andWhere).toHaveBeenCalledWith('class.type = :type', {
        type: stored,
      });
    },
  );

  it('lists students without any credential field', async () => {
    query.mockResolvedValue([{ is_owner: true }]);

    const response = await service.getClassStudents(userId, classId);

    expect(response.data).toEqual([
      {
        id: 'enrollment-id',
        user_id: 'student-id',
        class_id: classId,
        join_date: '2026-09-01',
        progress: 40,
        created_at: new Date('2026-09-01T00:00:00.000Z'),
        user: {
          id: 'student-id',
          name: 'John Doe',
          email: 'john.doe@example.com',
        },
      },
    ]);
    expect(JSON.stringify(response)).not.toMatch(/password/i);
    const builder = enrollments.createQueryBuilder.mock.results[0].value;
    expect(builder.select).toHaveBeenCalledWith(
      expect.arrayContaining(['enrollment."joinDate" AS join_date']),
    );
  });
});

describe('ClassService.updateClass', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const coverId = '40000000-0000-4000-8000-000000000001';
  let query: jest.Mock;
  let manager: Record<string, jest.Mock>;
  let service: ClassService;
  let stored: Record<string, unknown>;

  const accessAs = (row: Record<string, unknown> | null) =>
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM item_cover_images')) return [];
      if (sql.includes('FROM file_assets')) {
        return [{ id: coverId, object_key: 'uploads/1-cover.png' }];
      }
      return row ? [row] : [];
    });
  const lead = {
    is_owner: false,
    role: 'lead',
    permissions: TUTOR_PERMISSION_FIXTURES.lead,
  };

  beforeEach(() => {
    process.env.ASSET_PUBLIC_BASE_URL = 'https://cdn.example.com';
    stored = {
      id: classId,
      merchant_id: 'merchant-id',
      title: 'Lama',
      status: ClassStatus.DRAFT,
      originalPrice: 300000,
      discountedPrice: 250000,
      cover_asset_id: null,
    };
    query = jest.fn();
    manager = {
      query,
      findOne: jest.fn(async () => ({ ...stored })),
      findOneBy: jest.fn(),
      save: jest.fn(async (value) => value),
      // item_cover_images: the class has no covers yet.
      find: jest.fn(async () => []),
      delete: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
    };
    manager.transaction = jest.fn((callback) => callback(manager));
    const unused = {} as never;
    service = new ClassService(
      { manager } as never,
      unused,
      unused,
      unused,
      new ClassAccessService({ manager: { query } } as never),
    );
  });

  afterEach(() => {
    delete process.env.ASSET_PUBLIC_BASE_URL;
  });

  it('lets the owner publish and discount the class', async () => {
    accessAs({ is_owner: true });

    const response = await service.updateClass(userId, classId, {
      status: ClassStatus.PUBLISHED,
      discount_price: 199000,
    });

    expect(manager.findOne).toHaveBeenCalledWith(Class, {
      where: { id: classId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(response).toMatchObject({
      data: { status: 'published', discount_price: 199000, title: 'Lama' },
      responseMessage: 'Update class success',
    });
  });

  it.each([
    [{ discount_price: 350000 }],
    [{ original_price: 200000 }],
    [{ original_price: 100000, discount_price: 150000 }],
  ])('rejects a discount above the list price (%j)', async (input) => {
    accessAs({ is_owner: true });

    await expect(
      service.updateClass(userId, classId, input),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('saves cleared optional fields as null', async () => {
    stored = { ...stored, description: 'Lama', category: 'Sipil' };
    accessAs({ is_owner: true });

    await service.updateClass(userId, classId, {
      description: null,
      category: null,
      duration: null,
      discount_price: null,
    });

    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        description: null,
        category: null,
        duration: null,
        discountedPrice: null,
      }),
    );
  });

  it('makes a discounted class free when the discount is removed with it', async () => {
    stored = { ...stored, originalPrice: 200000, discountedPrice: 150000 };
    accessAs({ is_owner: true });

    await service.updateClass(userId, classId, {
      original_price: 0,
      discount_price: null,
    });

    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ originalPrice: 0, discountedPrice: null }),
    );
  });

  it('still renames a class whose stored prices are inverted', async () => {
    stored = { ...stored, originalPrice: 100000, discountedPrice: 120000 };
    accessAs({ is_owner: true });

    await expect(
      service.updateClass(userId, classId, { title: 'Baru' }),
    ).resolves.toMatchObject({ data: { title: 'Baru' } });
  });

  it('lets a lead tutor change presentation fields only', async () => {
    accessAs(lead);

    await expect(
      service.updateClass(userId, classId, {
        title: 'Baru',
        post_purchase_instructions: 'Gabung grup WhatsApp',
      }),
    ).resolves.toMatchObject({ data: { title: 'Baru' } });

    manager.save.mockClear();
    await expect(
      service.updateClass(userId, classId, { original_price: 1 }),
    ).rejects.toThrow('Only the class owner can change: original_price');
    expect(manager.save).not.toHaveBeenCalled();
  });

  it.each([
    ['an assistant', 'assistant'],
    ['a moderator', 'moderator'],
  ])('forbids %s from editing the class', async (_label, role) => {
    accessAs({
      is_owner: false,
      role,
      permissions: TUTOR_PERMISSION_FIXTURES[role as 'assistant'],
    });

    await expect(
      service.updateClass(userId, classId, { title: 'Baru' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('hides the class from anyone else', async () => {
    accessAs(null);

    await expect(
      service.updateClass(userId, classId, { title: 'Baru' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('sets a registered class cover and returns its URL', async () => {
    accessAs({ is_owner: true });
    manager.findOneBy.mockResolvedValue({
      id: coverId,
      uploadedByUserId: userId,
      status: 'active',
      visibility: 'public',
      originalFilename: 'cover.png',
      mimeType: 'image/png',
      sizeBytes: '1000',
    });

    const response = await service.updateClass(userId, classId, {
      cover_asset_id: coverId,
    });

    expect(response.data).toMatchObject({
      cover_asset_id: coverId,
      cover_url: 'https://cdn.example.com/uploads/1-cover.png',
    });
    expect(manager.insert).toHaveBeenCalledWith(expect.anything(), [
      { classId, assetId: coverId, position: 0 },
    ]);
  });

  it('keeps a live bootcamp that has meetings from becoming a video class', async () => {
    stored = { ...stored, type: ClassType.LIVE_BOOTCAMP };
    accessAs({ is_owner: true });
    manager.count = jest.fn().mockResolvedValue(2);

    await expect(
      service.updateClass(userId, classId, { type: 'kelas' }),
    ).rejects.toThrow(
      'A live bootcamp that has meetings cannot become a video class',
    );
    expect(manager.count).toHaveBeenCalledWith(Meeting, {
      where: { class_id: classId },
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('turns a live bootcamp without meetings into a video class', async () => {
    stored = { ...stored, type: ClassType.LIVE_BOOTCAMP };
    accessAs({ is_owner: true });
    manager.count = jest.fn().mockResolvedValue(0);

    await expect(
      service.updateClass(userId, classId, { type: 'kelas' }),
    ).resolves.toMatchObject({ data: { type: 'kelas' } });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ type: ClassType.VIDEO }),
    );
  });

  it('rejects a cover the caller did not register', async () => {
    accessAs({ is_owner: true });
    manager.findOneBy.mockResolvedValue({
      id: coverId,
      uploadedByUserId: 'someone-else',
      status: 'active',
      visibility: 'public',
    });

    await expect(
      service.updateClass(userId, classId, { cover_asset_id: coverId }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });
});

describe('ClassService tutor management', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const linkId = '70000000-0000-4000-8000-000000000001';
  let access: Record<string, unknown> | null;
  let manager: Record<string, jest.Mock>;
  let link: Record<string, unknown>;
  let service: ClassService;

  beforeEach(() => {
    access = { is_owner: true };
    link = {
      id: linkId,
      class_id: classId,
      role: 'moderator',
      permissions: TUTOR_PERMISSION_FIXTURES.moderator,
    };
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('AS is_owner')) return access ? [access] : [];
      if (sql.includes('FROM class_mentors link')) return [{ ...link }];
      return [];
    });
    manager = {
      query,
      findOne: jest.fn(async () => link),
      save: jest.fn(async (value) => value),
      update: jest.fn(),
    };
    manager.transaction = jest.fn((callback) => callback(manager));
    const unused = {} as never;
    service = new ClassService(
      { manager } as never,
      unused,
      unused,
      unused,
      new ClassAccessService({ manager: { query } } as never),
    );
  });

  it('applies the new role preset when no matrix is sent', async () => {
    await service.updateClassMentor(userId, classId, linkId, {
      role: 'assistant',
    });

    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        permissions: DEFAULT_TUTOR_PERMISSIONS.assistant,
      }),
    );
  });

  it('stores a sent matrix with missing actions as false', async () => {
    await service.updateClassMentor(userId, classId, linkId, {
      permissions: { meeting: { lihat: true } },
    });

    const saved = manager.save.mock.calls[0][0];
    expect(saved.role).toBe('moderator');
    expect(saved.permissions.meeting).toEqual({
      lihat: true,
      tambah: false,
      edit: false,
      delete: false,
    });
  });

  it('rejects an unknown permission area', async () => {
    await expect(
      service.updateClassMentor(userId, classId, linkId, {
        permissions: { keuangan: { lihat: true } },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('lets only the owner manage tutors', async () => {
    access = {
      is_owner: false,
      role: 'lead',
      permissions: TUTOR_PERMISSION_FIXTURES.lead,
    };
    await expect(
      service.revokeClassMentor(userId, classId, linkId),
    ).rejects.toBeInstanceOf(ForbiddenException);

    access = null;
    await expect(
      service.updateClassMentor(userId, classId, linkId, { role: 'lead' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('revokes a tutor by soft-deleting the link', async () => {
    await service.revokeClassMentor(userId, classId, linkId);

    expect(manager.update).toHaveBeenCalledWith(
      ClassMentor,
      { id: linkId },
      expect.objectContaining({ deleted_by: userId }),
    );
  });

  it('returns 404 for a tutor link of another class', async () => {
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.revokeClassMentor(userId, classId, linkId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ClassService meetings', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const mentorId = '50000000-0000-4000-8000-000000000001';
  const meetingId = '60000000-0000-4000-8000-000000000001';
  const input = {
    title: 'Sesi Q&A 1',
    date: '2026-10-12',
    time: '19:00',
    duration_minutes: 90,
    mentor_id: mentorId,
  };
  const response = {
    id: meetingId,
    class_id: classId,
    title: 'Sesi Q&A 1',
    date: '2026-10-12',
    time: '19:00',
    status: 'upcoming',
    duration_minutes: 90,
    mentor: { id: mentorId, name: 'Mentor' },
  };
  let classType: ClassType;
  let tutorRows: unknown[];
  let query: jest.Mock;
  let manager: Record<string, jest.Mock>;
  let service: ClassService;

  beforeEach(() => {
    classType = ClassType.LIVE_BOOTCAMP;
    tutorRows = [{ '?column?': 1 }];
    query = jest.fn(async (sql: string) => {
      if (sql.includes('AS is_owner')) return [{ is_owner: true }];
      if (sql.includes('FOR SHARE')) return [{ type: classType }];
      if (sql.includes('link.mentor_id = $2')) return tutorRows;
      if (sql.includes('json_build_object')) return [response];
      return [];
    });
    manager = {
      query,
      create: jest.fn((_target, value) => value),
      save: jest.fn(async (value) => ({ ...value, id: meetingId })),
      findOne: jest.fn(async () => ({ id: meetingId, class_id: classId })),
    };
    manager.transaction = jest.fn((callback) => callback(manager));
    const unused = {} as never;
    service = new ClassService(
      unused,
      { manager } as never,
      unused,
      unused,
      new ClassAccessService({ manager: { query } } as never),
    );
  });

  it('creates a bootcamp meeting with a duration and an assigned tutor', async () => {
    await expect(
      service.createMeeting(userId, classId, {
        ...input,
        live_url: 'https://zoom.us/j/1',
      }),
    ).resolves.toEqual({
      data: response,
      responseMessage: 'Create meeting success',
    });
    expect(manager.create).toHaveBeenCalledWith(
      Meeting,
      expect.objectContaining({
        class_id: classId,
        liveUrl: 'https://zoom.us/j/1',
        duration_minutes: 90,
        mentor_id: mentorId,
        created_by: userId,
      }),
    );
    const responseSql = query.mock.calls
      .map(([sql]) => sql as string)
      .find((sql) => sql.includes('json_build_object'));
    expect(responseSql).toContain('AS live_url');
    expect(responseSql).not.toContain('AS "liveUrl"');
  });

  it('rejects a meeting for a video class', async () => {
    classType = ClassType.VIDEO;

    await expect(service.createMeeting(userId, classId, input)).rejects.toThrow(
      'Meetings are only available for live bootcamps',
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects a mentor who is not a tutor of the class', async () => {
    tutorRows = [];

    await expect(service.createMeeting(userId, classId, input)).rejects.toThrow(
      'mentor_id must be an active tutor of this class',
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('clears the content, link, duration and mentor with null', async () => {
    await service.updateMeeting(userId, classId, meetingId, {
      content: null,
      live_url: null,
      duration_minutes: null,
      mentor_id: null,
    });

    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        content: null,
        liveUrl: null,
        duration_minutes: null,
        mentor_id: null,
      }),
    );
    expect(
      query.mock.calls.some(([sql]) => sql.includes('link.mentor_id = $2')),
    ).toBe(false);
  });

  it('soft-deletes a meeting', async () => {
    manager.update = jest.fn();

    await service.deleteMeeting(userId, classId, meetingId);

    expect(manager.update).toHaveBeenCalledWith(
      Meeting,
      { id: meetingId },
      { deleted_at: expect.any(Date), deleted_by: userId },
    );
  });

  it('needs the meeting.delete permission', async () => {
    manager.update = jest.fn();
    query.mockImplementation(async (sql: string) =>
      sql.includes('AS is_owner')
        ? [
            {
              is_owner: false,
              role: 'assistant',
              permissions: TUTOR_PERMISSION_FIXTURES.assistant,
            },
          ]
        : [],
    );

    await expect(
      service.deleteMeeting(userId, classId, meetingId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('returns 404 when deleting a meeting of another class', async () => {
    manager.update = jest.fn();
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.deleteMeeting(userId, classId, meetingId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('returns 404 for a meeting of another class', async () => {
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.updateMeeting(userId, classId, meetingId, { title: 'Baru' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.save).not.toHaveBeenCalled();
  });
});

describe('ClassService.deleteClass', () => {
  const classId = 'class-id';
  const unused = {} as never;
  let manager: Record<string, jest.Mock>;
  let access: { requireOwner: jest.Mock };
  let service: ClassService;
  const usage = (overrides: Record<string, boolean> = {}) => [
    {
      has_learners: false,
      in_pending_order: false,
      in_active_bundle: false,
      ...overrides,
    },
  ];

  beforeEach(() => {
    manager = { query: jest.fn(), update: jest.fn() };
    access = { requireOwner: jest.fn() };
    const classes = {
      manager: { transaction: jest.fn((callback) => callback(manager)) },
    } as unknown as Repository<Class>;
    service = new ClassService(
      classes,
      unused,
      unused,
      unused,
      access as unknown as ClassAccessService,
    );
  });

  it('soft-deletes an unused class and records who deleted it', async () => {
    manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce(usage());

    await service.deleteClass('owner-id', classId);

    expect(access.requireOwner).toHaveBeenCalledWith(
      'owner-id',
      classId,
      manager,
    );
    expect(manager.query.mock.calls[0][0]).toContain('FOR UPDATE');
    expect(manager.update).toHaveBeenCalledWith(
      Class,
      { id: classId },
      expect.objectContaining({ deleted_by: 'owner-id' }),
    );
  });

  it.each([
    ['has_learners', 'Archive this class instead: learners are enrolled'],
    [
      'in_pending_order',
      'This class is in an unpaid order; try again after it is paid or expires',
    ],
    [
      'in_active_bundle',
      'Remove this class from its active bundles before deleting it',
    ],
  ])('refuses with 409 when %s', async (reason, message) => {
    manager.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(usage({ [reason]: true }));

    await expect(service.deleteClass('owner-id', classId)).rejects.toEqual(
      new ConflictException(message),
    );
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('lets a tutor delete nothing', async () => {
    access.requireOwner.mockRejectedValue(
      new ForbiddenException('Only the class owner can do this'),
    );

    await expect(service.deleteClass('tutor-id', classId)).rejects.toThrow(
      ForbiddenException,
    );
    expect(manager.query).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });
});
