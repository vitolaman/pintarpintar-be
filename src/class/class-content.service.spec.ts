import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ClassAccessService } from './class-access.service';
import { Class } from './entities/class.entity';
import { Merchant } from '../api/merchant/entities/merchant.entity';
import { ClassContentService } from './class-content.service';
import { TUTOR_PERMISSION_FIXTURES } from './testing/tutor-permission-fixtures';
import { CreateMeetingDto } from './dto/create-meeting.dto';
import { AddResourcesDto, UpdateResourceDto } from './dto/resource.dto';
import {
  CreateVideoDto,
  CreateVideosDto,
  UpdateVideoDto,
} from './dto/video.dto';
import { Chapter } from './entities/chapter.entity';
import { FileResource } from './entities/file-resource.entity';
import { Video } from './entities/video.entity';

describe('ClassContentService', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const classId = '30000000-0000-4000-8000-000000000001';
  const chapterId = '50000000-0000-4000-8000-000000000001';
  const assetId = '40000000-0000-4000-8000-000000000001';
  let access: Record<string, unknown> | null;
  let manager: Record<string, jest.Mock>;
  let maxOrder: number | null;
  let liveVideoIds: string[];
  let service: ClassContentService;
  let progress: { recomputeClass: jest.Mock };

  beforeEach(() => {
    access = { is_owner: true };
    maxOrder = null;
    liveVideoIds = [];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('used_bytes')) {
        return [{ used_bytes: '0', counted: false }];
      }
      if (sql.includes('AS is_owner')) return access ? [access] : [];
      if (sql.includes('FROM videos WHERE chapter_id')) {
        return liveVideoIds.map((id) => ({ id }));
      }
      return [];
    });
    const builder = {
      select: jest.fn(() => builder),
      where: jest.fn(() => builder),
      getRawOne: jest.fn(async () => ({ max: maxOrder })),
    };
    manager = {
      query,
      findOne: jest.fn(async (entity) =>
        entity === Chapter ? { id: chapterId, class_id: classId } : null,
      ),
      findOneBy: jest.fn(),
      find: jest.fn(async () => []),
      create: jest.fn((_entity, value) => value),
      save: jest.fn(async (...args: unknown[]) => args[args.length - 1]),
      update: jest.fn(),
      createQueryBuilder: jest.fn(() => builder),
    };
    const dataSource = {
      manager,
      transaction: jest.fn((callback) => callback(manager)),
    };
    progress = { recomputeClass: jest.fn() };
    service = new ClassContentService(
      dataSource as never,
      new ClassAccessService(dataSource as never),
      progress as never,
      // Local fake credentials: signing a link needs keys but no network.
      new ConfigService({
        AWS_S3_BUCKET_NAME: 'bucket',
        AWS_ACCESS_KEY_ID: 'test-key',
        AWS_SECRET_ACCESS_KEY: 'test-secret',
        AWS_REGION: 'auto',
        AWS_S3_ENDPOINT: 'https://storage.test',
      }),
    );
  });

  const addVideos = (...videos: Record<string, unknown>[]) =>
    service.createVideos(userId, classId, chapterId, {
      videos,
    } as unknown as CreateVideosDto);

  it('appends a new chapter after the last one', async () => {
    maxOrder = 2;

    const response = await service.createChapter(userId, classId, {
      title: 'Bab 4',
    });

    expect(manager.query).toHaveBeenCalledWith(
      'SELECT id FROM classes WHERE id = $1 FOR UPDATE',
      [classId],
    );
    expect(response.data).toMatchObject({ order: 3, videos: [], files: [] });
  });

  it('forbids a moderator from adding chapters', async () => {
    access = {
      is_owner: false,
      role: 'moderator',
      permissions: TUTOR_PERMISSION_FIXTURES.moderator,
    };

    await expect(
      service.createChapter(userId, classId, { title: 'Bab 1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('returns 404 for a chapter of another class', async () => {
    manager.findOne.mockResolvedValue(null);

    await expect(
      addVideos({ title: 'Intro', youtube_url: 'https://youtu.be/x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('recomputes learner progress when videos change', async () => {
    await addVideos({ title: 'Intro', youtube_url: 'https://youtu.be/x' });
    await service.deleteChapter(userId, classId, chapterId);
    manager.findOne.mockImplementation(async (entity) =>
      entity === Chapter
        ? { id: chapterId, class_id: classId }
        : { id: 'video-id', chapter_id: chapterId },
    );
    await service.deleteVideo(userId, classId, chapterId, 'video-id');

    expect(progress.recomputeClass).toHaveBeenCalledTimes(3);
    expect(progress.recomputeClass).toHaveBeenCalledWith(manager, classId);
  });

  it('leaves progress alone when only a resource is deleted', async () => {
    manager.findOne.mockImplementation(async (entity) =>
      entity === Chapter
        ? { id: chapterId, class_id: classId }
        : { id: 'resource-id', chapter_id: chapterId },
    );

    await service.deleteResource(userId, classId, chapterId, 'resource-id');

    expect(progress.recomputeClass).not.toHaveBeenCalled();
  });

  it('places a new video last in the chapter', async () => {
    maxOrder = 4;

    const {
      data: [video],
    } = await addVideos({
      title: 'Intro',
      youtube_url: 'https://www.youtube.com/embed/abc',
    });

    expect(video).toMatchObject({
      order: 5,
      chapter_id: chapterId,
      youtube_url: 'https://www.youtube.com/embed/abc',
    });
    expect(video).not.toHaveProperty('youtubeUrl');
  });

  it('soft-deletes a chapter together with its videos and resources', async () => {
    await service.deleteChapter(userId, classId, chapterId);

    const targets = manager.update.mock.calls.map(([entity]) => entity);
    expect(targets).toEqual([Video, FileResource, Chapter]);
    for (const [, , values] of manager.update.mock.calls) {
      expect(values).toMatchObject({ deleted_by: userId });
    }
  });

  it('rejects a file resource with an upload the caller did not register', async () => {
    manager.findOneBy.mockResolvedValue({
      id: assetId,
      uploadedByUserId: 'someone-else',
      status: 'active',
      visibility: 'private',
    });

    await expect(
      service.addResources(userId, classId, chapterId, {
        resources: [{ type: 'pdf', name: 'Modul', asset_id: assetId }],
      } as AddResourcesDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  describe('material types', () => {
    const ownedFile = (originalFilename: string, mimeType: string) =>
      manager.findOneBy.mockImplementation(async (entity) => {
        if (entity === Class)
          return { id: classId, merchant_id: 'merchant-id' };
        if (entity === Merchant) {
          return { id: 'merchant-id', storageLevel: 'basic' };
        }
        return {
          id: assetId,
          uploadedByUserId: userId,
          status: 'active',
          visibility: 'private',
          originalFilename,
          mimeType,
          sizeBytes: '2048',
        };
      });
    const add = (resource: Record<string, unknown>) =>
      service.addResources(userId, classId, chapterId, {
        resources: [{ name: 'Materi', ...resource }],
      } as AddResourcesDto);

    it.each([
      ['modul.zip', 'application/zip', 'archive'],
      ['modul.pdf', 'application/pdf', 'pdf'],
      ['denah.png', 'image/png', 'image'],
      ['rencana.dwg', 'application/octet-stream', 'file'],
      [
        'catatan.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'file',
      ],
    ])('stores %s as %s', async (name, mime, type) => {
      ownedFile(name, mime);
      await add({ asset_id: assetId });
      expect(manager.save).toHaveBeenCalledWith(FileResource, [
        expect.objectContaining({ type }),
      ]);
    });

    it('replaces a sent type that disagrees with the file', async () => {
      ownedFile('modul.zip', 'application/zip');
      await add({ type: 'image', asset_id: assetId });
      expect(manager.save).toHaveBeenCalledWith(FileResource, [
        expect.objectContaining({ type: 'archive' }),
      ]);
    });

    it('stores a url without an upload as a link', async () => {
      await add({ url: 'https://example.com/ref' });
      expect(manager.save).toHaveBeenCalledWith(FileResource, [
        expect.objectContaining({ type: 'link', asset_id: null }),
      ]);
    });

    it.each([
      ['neither an upload nor a url', {}, 'needs an uploaded file'],
      [
        'both an upload and a url',
        { asset_id: assetId, url: 'https://example.com' },
        'not both',
      ],
    ])('rejects %s', async (_name, resource, message) => {
      await expect(add(resource)).rejects.toThrow(message);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  it('stores a private file resource with its size and no public URL', async () => {
    // The class's merchant decides the per-file limit (Basic: 1 GB).
    manager.findOneBy.mockImplementation(async (entity) => {
      if (entity === Class) return { id: classId, merchant_id: 'merchant-id' };
      if (entity === Merchant)
        return { id: 'merchant-id', storageLevel: 'basic' };
      return {
        id: assetId,
        uploadedByUserId: userId,
        status: 'active',
        visibility: 'private',
        originalFilename: 'modul.pdf',
        mimeType: 'application/pdf',
        sizeBytes: '2048',
      };
    });

    const response = await service.addResources(userId, classId, chapterId, {
      resources: [
        { type: 'pdf', name: 'Modul', asset_id: assetId },
        { type: 'link', name: 'Referensi', url: 'https://example.com' },
      ],
    } as AddResourcesDto);

    expect(response.data.map((resource) => resource.size)).toEqual([
      2048,
      null,
    ]);

    expect(manager.save).toHaveBeenCalledWith(FileResource, [
      expect.objectContaining({
        asset_id: assetId,
        url: null,
        size: '2048',
        order: 0,
      }),
      expect.objectContaining({
        asset_id: null,
        url: 'https://example.com',
        order: 1,
      }),
    ]);
  });

  it('rejects an order list that omits a video and changes nothing', async () => {
    liveVideoIds = ['video-a', 'video-b'];

    await expect(
      service.reorderChapterItems(userId, classId, chapterId, {
        video_ids: ['video-b'],
        resource_ids: [],
      }),
    ).rejects.toThrow('video_ids must list every item of the chapter');
    const updates = manager.query.mock.calls.filter(([sql]) =>
      String(sql).includes('UPDATE'),
    );
    expect(updates).toEqual([]);
  });

  it('rewrites positions from a complete order list', async () => {
    liveVideoIds = ['video-a', 'video-b'];

    await service.reorderChapterItems(userId, classId, chapterId, {
      video_ids: ['video-b', 'video-a'],
      resource_ids: [],
    });

    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE videos item SET "order"'),
      [['video-b', 'video-a']],
    );
  });

  it('refuses a URL change on a file resource', async () => {
    manager.findOne.mockImplementation(async (entity) =>
      entity === Chapter
        ? { id: chapterId, class_id: classId }
        : { id: 'resource-id', chapter_id: chapterId, type: 'pdf' },
    );

    await expect(
      service.updateResource(userId, classId, chapterId, 'resource-id', {
        url: 'https://example.com/other.pdf',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('public flag', () => {
    const existing = (row: Record<string, unknown>) =>
      manager.findOne.mockImplementation(async (entity) =>
        entity === Chapter ? { id: chapterId, class_id: classId } : row,
      );

    it('stores videos as not public unless isPublic is sent', async () => {
      const { data } = await addVideos(
        { title: 'Intro', youtube_url: 'https://www.youtube.com/embed/a' },
        {
          title: 'Cuplikan',
          youtube_url: 'https://www.youtube.com/embed/b',
          isPublic: true,
        },
      );

      expect(manager.save).toHaveBeenCalledWith(Video, [
        expect.objectContaining({ title: 'Intro', is_public: false }),
        expect.objectContaining({ title: 'Cuplikan', is_public: true }),
      ]);
      expect(data.map((video) => video.isPublic)).toEqual([false, true]);
    });

    it('changes a video only when isPublic is sent', async () => {
      existing({ id: 'video-id', chapter_id: chapterId, is_public: true });

      const kept = await service.updateVideo(
        userId,
        classId,
        chapterId,
        'video-id',
        {
          title: 'Baru',
        },
      );
      expect(kept.data.isPublic).toBe(true);

      const changed = await service.updateVideo(
        userId,
        classId,
        chapterId,
        'video-id',
        {
          isPublic: false,
        },
      );
      expect(changed.data.isPublic).toBe(false);
    });

    it('stores resources as not public unless isPublic is sent', async () => {
      const { data } = await service.addResources(userId, classId, chapterId, {
        resources: [
          { name: 'Referensi', url: 'https://example.com/a' },
          { name: 'Contoh', url: 'https://example.com/b', isPublic: true },
        ],
      } as unknown as AddResourcesDto);

      expect(manager.save).toHaveBeenCalledWith(FileResource, [
        expect.objectContaining({ name: 'Referensi', is_public: false }),
        expect.objectContaining({ name: 'Contoh', is_public: true }),
      ]);
      expect(data.map((resource) => resource.isPublic)).toEqual([false, true]);
    });

    it('changes a resource only when isPublic is sent', async () => {
      existing({
        id: 'resource-id',
        chapter_id: chapterId,
        type: 'link',
        is_public: false,
      });

      const kept = await service.updateResource(
        userId,
        classId,
        chapterId,
        'resource-id',
        {
          name: 'Baru',
        },
      );
      expect(kept.data.isPublic).toBe(false);

      const changed = await service.updateResource(
        userId,
        classId,
        chapterId,
        'resource-id',
        {
          isPublic: true,
        },
      );
      expect(changed.data.isPublic).toBe(true);
    });
  });

  describe('video sources', () => {
    const assetId = '50000000-0000-4000-8000-000000000001';
    const upload = (overrides: Record<string, unknown> = {}) => ({
      id: assetId,
      uploadedByUserId: userId,
      status: 'active',
      visibility: 'private',
      originalFilename: 'materi.mp4',
      mimeType: 'video/mp4',
      sizeBytes: String(500 * 1024 * 1024),
      ...overrides,
    });
    const owned = (asset: Record<string, unknown>) =>
      manager.findOneBy.mockImplementation(async (entity) => {
        if (entity === Class)
          return { id: classId, merchant_id: 'merchant-id' };
        if (entity === Merchant) {
          return { id: 'merchant-id', storageLevel: 'basic' };
        }
        return asset;
      });
    const create = async (body: Record<string, unknown>) => {
      const response = await addVideos({ title: 'Materi', ...body });
      return { data: response.data[0] };
    };

    it('stores an uploaded file video without a URL', async () => {
      owned(upload());
      const response = await create({ asset_id: assetId });
      expect(response.data).toMatchObject({
        source: 'file',
        asset_id: assetId,
        youtube_url: null,
      });
    });

    it('makes a link video from a youtube_url', async () => {
      const response = await create({
        youtube_url: 'https://www.youtube.com/embed/abc',
      });
      expect(response.data).toMatchObject({ source: 'link', asset_id: null });
    });

    it.each([
      [
        'both a URL and an upload',
        { youtube_url: 'https://x.test/v', asset_id: assetId },
        'Video "Materi": Send either youtube_url or asset_id, not both',
      ],
      [
        'a video with neither field',
        {},
        'Video "Materi": A video needs youtube_url (a link) or asset_id (an uploaded file)',
      ],
    ])('rejects %s', async (_name, body, message) => {
      owned(upload());
      await expect(create(body)).rejects.toThrow(message);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('accepts an upload of any type as a file video', async () => {
      owned(
        upload({ originalFilename: 'modul.pdf', mimeType: 'application/pdf' }),
      );
      const response = await create({ asset_id: assetId });
      expect(response.data).toMatchObject({
        source: 'file',
        asset_id: assetId,
      });
    });

    it("rejects a video over the merchant level's per-file limit", async () => {
      owned(upload({ sizeBytes: String(2 * 1024 * 1024 * 1024) }));
      await expect(create({ asset_id: assetId })).rejects.toThrow(
        '1 GB or smaller on the Basic merchant level',
      );
    });

    describe('in a batch', () => {
      const batch = (videos: Record<string, unknown>[]) =>
        service.createVideos(userId, classId, chapterId, {
          videos,
        } as unknown as CreateVideosDto);

      it('stores link and file videos after the last item, in the order sent', async () => {
        maxOrder = 4;
        owned(upload());

        const response = await batch([
          { title: 'Pembuka', youtube_url: 'https://www.youtube.com/embed/a' },
          { title: 'Bagian 1', asset_id: assetId },
          { title: 'Bagian 2', asset_id: assetId },
        ]);

        expect(
          response.data.map(({ title, order, source }) => [
            title,
            order,
            source,
          ]),
        ).toEqual([
          ['Pembuka', 5, 'link'],
          ['Bagian 1', 6, 'file'],
          ['Bagian 2', 7, 'file'],
        ]);
        expect(response.responseMessage).toBe('Create video success');
        expect(manager.save).toHaveBeenCalledTimes(1);
        expect(progress.recomputeClass).toHaveBeenCalledTimes(1);
      });

      it('stores none and names the video when one is invalid', async () => {
        owned(upload());

        await expect(
          batch([
            {
              title: 'Pembuka',
              youtube_url: 'https://www.youtube.com/embed/a',
            },
            { title: 'Tanpa sumber' },
            { title: 'Bagian 2', asset_id: assetId },
          ]),
        ).rejects.toThrow(
          'Video "Tanpa sumber": A video needs youtube_url (a link) or asset_id (an uploaded file)',
        );
        expect(manager.save).not.toHaveBeenCalled();
        expect(progress.recomputeClass).not.toHaveBeenCalled();
      });

      it('names the video whose upload breaks the per-file limit', async () => {
        owned(upload({ sizeBytes: String(2 * 1024 * 1024 * 1024) }));

        await expect(
          batch([{ title: 'Terlalu besar', asset_id: assetId }]),
        ).rejects.toThrow(
          /^Video "Terlalu besar": .*1 GB or smaller on the Basic merchant level/,
        );
        expect(manager.save).not.toHaveBeenCalled();
      });

      it('refuses a tutor without permission to add materials', async () => {
        access = {
          is_owner: false,
          role: 'moderator',
          permissions: TUTOR_PERMISSION_FIXTURES.moderator,
        };

        await expect(
          batch([{ title: 'Pembuka', youtube_url: 'https://youtu.be/a' }]),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(manager.save).not.toHaveBeenCalled();
      });
    });

    it('switches a link video to a file and keeps a title-only edit simple', async () => {
      const video = {
        id: 'video-id',
        chapter_id: chapterId,
        source: 'link',
        youtubeUrl: null,
        asset_id: null,
      };
      manager.findOne.mockImplementation(async (entity) =>
        entity === Chapter ? { id: chapterId, class_id: classId } : video,
      );
      await expect(
        service.updateVideo(userId, classId, chapterId, 'video-id', {
          title: 'Baru',
        }),
      ).resolves.toMatchObject({ data: { title: 'Baru', source: 'link' } });

      owned(upload());
      const switched = await service.updateVideo(
        userId,
        classId,
        chapterId,
        'video-id',
        { asset_id: assetId },
      );
      expect(switched.data).toMatchObject({
        source: 'file',
        asset_id: assetId,
        youtube_url: null,
      });
      Object.assign(video, switched.data, { youtubeUrl: null });
      const back = await service.updateVideo(
        userId,
        classId,
        chapterId,
        'video-id',
        { youtube_url: 'https://www.youtube.com/embed/b' },
      );
      expect(back.data).toMatchObject({
        source: 'link',
        youtube_url: 'https://www.youtube.com/embed/b',
        asset_id: null,
      });
    });
  });

  describe('video preview links for managers', () => {
    const fileVideo = {
      id: 'video-file',
      chapter_id: chapterId,
      title: 'Modul 01',
      source: 'file',
      youtubeUrl: null,
      asset_id: assetId,
      order: 0,
    };
    const linkVideo = {
      id: 'video-link',
      chapter_id: chapterId,
      title: 'Pembuka',
      source: 'link',
      youtubeUrl: 'https://www.youtube.com/embed/abc',
      asset_id: null,
      order: 1,
    };
    const listWith = (assetRows: object[]) => {
      manager.findAndCount = jest.fn(async () => [
        [{ id: chapterId, class_id: classId, order: 0 }],
        1,
      ]);
      manager.find = jest.fn(async (entity) =>
        entity === Video ? [fileVideo, linkVideo] : [],
      );
      manager.query.mockImplementation(async (sql: string) => {
        if (sql.includes('AS is_owner')) return [access];
        if (sql.includes('FROM file_assets')) return assetRows;
        return [];
      });
    };

    it('gives a file video a signed 6-hour link and a link video none', async () => {
      listWith([
        {
          id: assetId,
          object_key: 'uploads/u/1790-modul.mp4',
          original_filename: 'Modul 01.mp4',
        },
      ]);

      const response = await service.getChapters(userId, classId, 1);
      const [file, link] = response.data[0].videos;

      expect(file.video_url).toContain('uploads/u/1790-modul.mp4');
      expect(file.video_url).toContain('X-Amz-Expires=21600');
      expect(link.video_url).toBeNull();
      expect(link.youtube_url).toBe('https://www.youtube.com/embed/abc');
    });

    it('gives no link when the upload was deleted', async () => {
      listWith([]);

      const response = await service.getChapters(userId, classId, 1);

      expect(response.data[0].videos[0].video_url).toBeNull();
    });

    it('needs the same permission as the chapter list', async () => {
      listWith([]);
      access = null;

      await expect(
        service.getChapters(userId, classId, 1),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('bab order', () => {
    const chapterIds = [
      '60000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000002',
      '60000000-0000-4000-8000-000000000003',
    ];
    beforeEach(() => {
      manager.find.mockImplementation(async (entity) =>
        entity === Chapter
          ? chapterIds.map((id, order) => ({ id, class_id: classId, order }))
          : [],
      );
    });

    it('stores a complete list in its new order', async () => {
      const [a, b, c] = chapterIds;
      const response = await service.reorderChapters(userId, classId, {
        chapter_ids: [c, a, b],
      });
      expect(response.data.map((chapter) => chapter.id)).toEqual([c, a, b]);
      expect(manager.update).toHaveBeenCalledWith(
        Chapter,
        { id: c },
        { order: 0, updated_by: userId },
      );
    });

    it.each([
      ['a missing chapter', chapterIds.slice(0, 2)],
      [
        'another class chapter',
        [...chapterIds.slice(0, 2), '70000000-0000-4000-8000-000000000009'],
      ],
    ])('rejects %s and changes nothing', async (_name, ids) => {
      await expect(
        service.reorderChapters(userId, classId, { chapter_ids: ids }),
      ).rejects.toThrow('every chapter of the class exactly once');
      expect(manager.update).not.toHaveBeenCalled();
    });

    const twelveChapters = Array.from({ length: 12 }, (_, order) => ({
      id: `61000000-0000-4000-8000-0000000000${String(order).padStart(2, '0')}`,
      class_id: classId,
      order,
    }));

    it('lists every chapter for the editor when no limit is sent', async () => {
      manager.findAndCount = jest.fn(async () => [twelveChapters, 12]);

      const response = await service.getChapters(userId, classId, 1);

      expect(manager.findAndCount).toHaveBeenCalledWith(
        Chapter,
        expect.not.objectContaining({ take: expect.anything() }),
      );
      expect(response.data).toHaveLength(12);
      expect(response.meta).toEqual({
        page: 1,
        limit: 12,
        total: 12,
        total_page: 1,
      });
    });

    it('paginates chapters when a limit is sent', async () => {
      manager.findAndCount = jest.fn(async () => [
        twelveChapters.slice(2, 4),
        12,
      ]);

      const response = await service.getChapters(userId, classId, 2, 2);

      expect(manager.findAndCount).toHaveBeenCalledWith(
        Chapter,
        expect.objectContaining({ skip: 2, take: 2 }),
      );
      expect(response.meta).toEqual({
        page: 2,
        limit: 2,
        total: 12,
        total_page: 6,
      });
    });

    it('reports an empty class as one empty page', async () => {
      manager.findAndCount = jest.fn(async () => [[], 0]);

      const response = await service.getChapters(userId, classId, 1);

      expect(response.meta).toEqual({
        page: 1,
        limit: 1,
        total: 0,
        total_page: 0,
      });
    });

    it('needs the content edit permission', async () => {
      access = {
        is_owner: false,
        role: 'moderator',
        permissions: TUTOR_PERMISSION_FIXTURES.moderator,
      };
      await expect(
        service.reorderChapters(userId, classId, { chapter_ids: chapterIds }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});

describe('class content validation', () => {
  async function errorFields(target: new () => object, input: object) {
    const errors = await validate(plainToInstance(target, input));
    return errors.map((error) => error.property);
  }

  it.each([
    ['javascript:alert(1)', ['youtube_url']],
    ['http://youtube.com/watch?v=x', ['youtube_url']],
    ['https://www.youtube.com/embed/x', []],
  ])('video link %s', async (youtube_url, fields) => {
    expect(
      await errorFields(CreateVideoDto, { title: 'V', youtube_url }),
    ).toEqual(fields);
  });

  it.each([
    [{ name: 'Modul' }, []],
    [{ type: 'Archive', name: 'Zip', url: 'https://example.com' }, []],
    [{ type: 'link', name: 'Ref', url: 'javascript:alert(1)' }, ['resources']],
    [
      {
        type: 'video',
        name: 'Lama',
        asset_id: '40000000-0000-4000-8000-000000000001',
      },
      ['resources'],
    ],
    [{ type: 'link', name: 'Ref', url: 'https://example.com' }, []],
    [
      {
        type: 'archive',
        name: 'Zip',
        asset_id: '40000000-0000-4000-8000-000000000001',
      },
      [],
    ],
  ])('resource %j', async (resource, fields) => {
    expect(
      await errorFields(AddResourcesDto, { resources: [resource] }),
    ).toEqual(fields);
  });

  it.each([
    [{ date: '2026-10-15', time: '25:99' }, ['time']],
    [{ date: '2026-02-30', time: '19:00' }, ['date']],
    [{ date: '15/10/2026', time: '19:00' }, ['date']],
    [
      { date: '2026-10-15', time: '19:00', live_url: 'http://zoom.us/j/1' },
      ['live_url'],
    ],
    [
      { date: '2026-10-15', time: '19:00', live_url: 'https://zoom.us/j/1' },
      [],
    ],
  ])('meeting %j', async (input, fields) => {
    expect(
      await errorFields(CreateMeetingDto, { title: 'Sesi 1', ...input }),
    ).toEqual(fields);
  });
});

describe('video and resource inputs', () => {
  async function errorFields(target: new () => object, input: object) {
    const errors = await validate(plainToInstance(target, input));
    return errors.map((error) => error.property);
  }

  it('clears video and resource text with "" or null', async () => {
    const video = plainToInstance(UpdateVideoDto, {
      description: '',
      duration: null,
    });
    expect(video).toMatchObject({ description: null, duration: null });
    expect(await validate(video)).toEqual([]);

    const resource = plainToInstance(UpdateResourceDto, {
      description: '   ',
    });
    expect(resource.description).toBeNull();
    expect(await validate(resource)).toEqual([]);
  });

  it.each([
    [UpdateVideoDto, { title: '' }, ['title']],
    [UpdateVideoDto, { title: null }, ['title']],
    [CreateVideoDto, { title: '  ' }, ['title']],
    [UpdateResourceDto, { name: '  ' }, ['name']],
    [UpdateResourceDto, { url: null }, ['url']],
    [
      AddResourcesDto,
      { resources: [{ type: 'link', name: '', url: 'https://a.co' }] },
      ['resources'],
    ],
  ])('rejects %p %j', async (target, input, fields) => {
    expect(await errorFields(target as never, input)).toEqual(fields);
  });

  it.each([
    [CreateVideoDto, { title: 'Intro', isPublic: 'true' }],
    [CreateVideoDto, { title: 'Intro', isPublic: null }],
    [UpdateVideoDto, { isPublic: 1 }],
    [UpdateVideoDto, { isPublic: null }],
    [UpdateResourceDto, { isPublic: 'false' }],
    [UpdateResourceDto, { isPublic: null }],
    [
      AddResourcesDto,
      { resources: [{ name: 'A', url: 'https://a.co', isPublic: null }] },
    ],
  ])('accepts only true or false as isPublic: %p %j', async (target, input) => {
    const errors = await errorFields(target as never, input);
    expect(errors).toHaveLength(1);
  });

  it.each([
    [CreateVideoDto, { title: 'Intro', isPublic: true }],
    [UpdateVideoDto, { isPublic: false }],
    [UpdateResourceDto, { isPublic: true }],
  ])('accepts isPublic %p %j', async (target, input) => {
    expect(await errorFields(target as never, input)).toEqual([]);
  });

  it('trims a video title and link', () => {
    expect(
      plainToInstance(CreateVideoDto, {
        title: ' Pengenalan ',
        youtube_url: ' https://www.youtube.com/embed/x ',
      }),
    ).toMatchObject({
      title: 'Pengenalan',
      youtube_url: 'https://www.youtube.com/embed/x',
    });
  });
});
