import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CatalogService } from './catalog.service';
import { catalogSort } from './dto/catalog.dto';

describe('CatalogService', () => {
  const classId = '30000000-0000-4000-8000-000000000001';
  let dataSource: { query: jest.Mock };
  let service: CatalogService;

  const cardRow = {
    id: classId,
    type: 'bootcamp',
    title: 'Revit Architecture Bootcamp',
    image: null,
    category: null,
    level: null,
    price: '750000',
    list_price: '1000000',
    created_at: new Date('2026-09-20T00:00:00.000Z'),
    merchant_id: 'merchant-id',
    description: 'Belajar Revit dari nol.',
    rating: '4.66',
    review_count: '3',
    students_count: '12',
    merchant_name: 'Sari Digital Studio',
    merchant_slug: 'sari-digital-studio',
    merchant_avatar_object_key: null,
  };

  beforeEach(() => {
    dataSource = { query: jest.fn() };
    service = new CatalogService(dataSource as unknown as DataSource);
  });

  it('maps a card with the current selling price and discount percent', async () => {
    dataSource.query.mockResolvedValue([
      cardRow,
      {
        ...cardRow,
        id: 'digital-id',
        type: 'digital',
        price: '50000',
        list_price: '50000',
      },
    ]);

    const cards = await service.findCards(
      { types: ['bootcamp'] },
      catalogSort('created_at'),
      6,
    );

    expect(cards[0]).toMatchObject({
      id: classId,
      type: 'bootcamp',
      price: 750000,
      original_price: 1000000,
      discount_percent: 25,
      rating: 4.7,
      review_count: 3,
      students_count: 12,
      merchant: { id: 'merchant-id', name: 'Sari Digital Studio' },
    });
    expect(cards[1].discount_percent).toBeNull();
    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toContain('ORDER BY created_at DESC, cards.id');
    expect(params).toEqual([
      ['bootcamp'],
      null,
      null,
      null,
      false,
      null,
      null,
      null,
      false,
      null,
      6,
      0,
    ]);
  });

  it.each([
    [{ by: 'title', order: 'asc' }, 'ORDER BY title ASC, cards.id'],
    [{ by: 'title', order: 'desc' }, 'ORDER BY title DESC, cards.id'],
    [{ by: 'price', order: 'asc' }, 'ORDER BY price ASC, cards.id'],
    [
      { by: 'rating', order: 'desc' },
      'ORDER BY rating DESC, review_count DESC, cards.id',
    ],
    [{ by: 'popularity', order: 'desc' }, 'ORDER BY students_count DESC'],
    ['random', 'ORDER BY random(), cards.id'],
  ])('orders the cards by %j', async (sort, sql) => {
    dataSource.query.mockResolvedValueOnce([]);
    await service.findCards({}, sort as never, 5);
    expect(dataSource.query.mock.calls.at(-1)[0]).toContain(sql);
  });

  it('escapes LIKE wildcards and pages the catalog list', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ total: 25 }])
      .mockResolvedValueOnce([cardRow]);

    const response = await service.findItems({
      type: ['kelas', 'bootcamp'],
      search: '50%_off',
      sort_by: 'price',
      page: 2,
      limit: 10,
    } as never);

    expect(response.meta).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      total_page: 3,
    });
    const [sql, params] = dataSource.query.mock.calls[1];
    expect(sql).toContain('ORDER BY price ASC, cards.id');
    expect(params.slice(0, 2)).toEqual([['kelas', 'bootcamp'], '50\\%\\_off']);
    expect(params.slice(8)).toEqual([false, null, 10, 10]);
  });

  it('filters by merchant and file type and maps mentor and file fields', async () => {
    const merchantId = '20000000-0000-4000-8000-000000000001';
    dataSource.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([
        {
          ...cardRow,
          type: 'digital',
          mentor_id: null,
          mentor_user_id: '10000000-0000-4000-8000-000000000009',
          mentor_name: 'Budi Santoso',
          mentor_avatar_object_key: null,
          file_format: 'PDF, DWG',
          file_size: '15728640',
        },
      ]);

    const response = await service.findItems({
      merchant_id: merchantId,
      file_format: ['pdf', 'dwg'],
      page: 1,
      limit: 12,
      sort_by: 'created_at',
    } as never);

    expect(response.data[0]).toMatchObject({
      mentor: {
        id: null,
        user_id: '10000000-0000-4000-8000-000000000009',
        name: 'Budi Santoso',
        avatar_url: null,
      },
      file_format: 'PDF, DWG',
      file_size: 15728640,
      image_url: null,
    });
    expect(dataSource.query.mock.calls[0][1].slice(6)).toEqual([
      merchantId,
      ['pdf', 'dwg'],
      false,
      null,
    ]);
  });

  it('marks wishlisted cards with one lookup for the whole page', async () => {
    const viewerId = '10000000-0000-4000-8000-000000000001';
    const pageRows = [
      { ...cardRow, id: 'class-a', type: 'kelas' },
      { ...cardRow, id: 'class-b', type: 'bootcamp' },
      { ...cardRow, id: 'product-a', type: 'digital' },
      { ...cardRow, id: 'product-b', type: 'digital' },
    ];
    dataSource.query
      .mockResolvedValueOnce([{ total: 4 }])
      .mockResolvedValueOnce(pageRows)
      .mockResolvedValueOnce([
        { item_id: 'class-b' },
        { item_id: 'product-a' },
      ]);

    const response = await service.findItems(
      { page: 1, limit: 12, sort_by: 'created_at' } as never,
      viewerId,
    );

    expect(response.data.map((card) => [card.id, card.in_wishlist])).toEqual([
      ['class-a', false],
      ['class-b', true],
      ['product-a', true],
      ['product-b', false],
    ]);
    expect(dataSource.query).toHaveBeenCalledTimes(3);
    const [sql, params] = dataSource.query.mock.calls[2];
    expect(sql).toContain('FROM wishlist');
    expect(sql).toContain('product_id = ANY($3::uuid[])');
    expect(params).toEqual([
      viewerId,
      ['class-a', 'class-b'],
      ['product-a', 'product-b'],
    ]);
  });

  it('marks no card as wishlisted for a visitor without a token', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([cardRow]);

    const response = await service.findItems({
      page: 1,
      limit: 12,
      sort_by: 'created_at',
    } as never);

    expect(response.data[0].in_wishlist).toBe(false);
    expect(dataSource.query).toHaveBeenCalledTimes(2);
  });

  it('maps the card merchant avatar URL', async () => {
    process.env.ASSET_PUBLIC_BASE_URL = 'https://cdn.example.com';
    try {
      dataSource.query.mockResolvedValueOnce([
        { ...cardRow, merchant_avatar_object_key: 'merchants/logo.png' },
        cardRow,
      ]);

      const cards = await service.findCards({}, catalogSort('created_at'), 2);

      expect(cards.map((card) => card.merchant.avatar_url)).toEqual([
        'https://cdn.example.com/merchants/logo.png',
        null,
      ]);
    } finally {
      delete process.env.ASSET_PUBLIC_BASE_URL;
    }
  });

  it('skips the page query when nothing matches', async () => {
    dataSource.query.mockResolvedValueOnce([{ total: 0 }]);

    const response = await service.findItems({
      page: 1,
      limit: 12,
      sort_by: 'created_at',
    } as never);

    expect(response.data).toEqual([]);
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('returns class detail without video, file, or meeting links', async () => {
    dataSource.query.mockImplementation((sql: string) => {
      if (sql.includes('FROM class_mentors link') && !sql.includes('FROM ('))
        return Promise.resolve([]);
      if (sql.includes('SELECT id, title, description FROM chapters'))
        return Promise.resolve([
          { id: 'chapter-id', title: 'Dasar', description: null },
        ]);
      if (sql.includes('FROM videos video'))
        return Promise.resolve([
          {
            id: 'video-id',
            chapter_id: 'chapter-id',
            title: 'Intro',
            duration: '10:00',
            is_public: true,
          },
        ]);
      if (sql.includes('FROM file_resources'))
        return Promise.resolve([
          {
            id: 'file-id',
            chapter_id: 'chapter-id',
            name: 'Modul',
            type: 'pdf',
            size: '1048576',
            is_public: true,
          },
          {
            id: 'link-id',
            chapter_id: 'chapter-id',
            name: 'Referensi',
            type: 'link',
            size: null,
            is_public: false,
          },
        ]);
      if (sql.includes('FROM meetings'))
        return Promise.resolve([
          {
            id: 'meeting-id',
            title: 'Sesi 1',
            date: '2026-10-01',
            time: '19:00',
            status: 'scheduled',
          },
        ]);
      return Promise.resolve([cardRow]);
    });

    const { data } = await service.findClass(classId);

    expect(data.chapters).toEqual([
      {
        id: 'chapter-id',
        title: 'Dasar',
        description: null,
        videos: [
          { id: 'video-id', title: 'Intro', duration: '10:00', isPublic: true },
        ],
        files: [
          {
            id: 'file-id',
            name: 'Modul',
            type: 'pdf',
            size: 1048576,
            isPublic: true,
          },
          {
            id: 'link-id',
            name: 'Referensi',
            type: 'link',
            size: null,
            isPublic: false,
          },
        ],
      },
    ]);
    expect(data.meetings).toHaveLength(1);
    const detailSql = dataSource.query.mock.calls
      .map(([sql]) => sql)
      .join('\n');
    // Only a stored byte count is reported; a legacy label becomes null.
    expect(detailSql).toContain(
      "CASE WHEN resource.size ~ '^[0-9]+$' THEN resource.size::bigint END",
    );
    expect(detailSql).toContain('video.is_public');
    expect(detailSql).toContain('resource.is_public');
    expect(detailSql).not.toMatch(/"?(videoUrl|fileUrl|liveUrl)"?/);
  });

  it('reads a class by id including unlisted (archived) classes', async () => {
    dataSource.query.mockResolvedValue([]);

    await expect(service.findClass(classId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(dataSource.query.mock.calls[0][1]).toEqual([
      ['kelas', 'bootcamp'],
      null,
      null,
      null,
      false,
      classId,
      null,
      null,
      true,
      null,
    ]);
    const [sql] = dataSource.query.mock.calls[0];
    expect(sql).toContain(
      "(class.status = 'published' OR ($9::boolean AND class.status = 'archived'))",
    );
  });

  it('passes the signed-in visitor to the ownership check', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned')) return [{ owned: true }];
      if (sql.includes('learning_outcomes FROM classes')) {
        return [
          {
            duration: '8 minggu',
            prerequisites: 'Laptop\n\n Dasar AutoCAD ',
            learning_outcomes: ['Membuat denah'],
          },
        ];
      }
      if (sql.includes('FROM ('))
        return [{ ...cardRow, type: 'kelas', id: classId }];
      return [];
    });

    const { data } = await service.findClass(classId, 'viewer-id');

    expect(data).toMatchObject({
      duration: '8 minggu',
      prerequisites: 'Laptop\n\n Dasar AutoCAD ',
      requirements: ['Laptop', 'Dasar AutoCAD'],
      learning_outcomes: ['Membuat denah'],
    });

    const ownershipCall = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('AS owned'),
    );
    expect(ownershipCall[1]).toEqual([classId, 'viewer-id']);
    expect(data.is_owned).toBe(true);
  });

  it('maps merchant and mentor avatar URLs on the class detail', async () => {
    process.env.ASSET_PUBLIC_BASE_URL = 'https://cdn.example.com/';
    try {
      dataSource.query.mockImplementation(async (sql: string) => {
        if (sql.includes('AS owned')) return [{ owned: false }];
        if (sql.includes('learning_outcomes FROM classes')) {
          return [
            { duration: null, prerequisites: null, learning_outcomes: null },
          ];
        }
        if (sql.includes('FROM ('))
          return [
            {
              ...cardRow,
              type: 'kelas',
              merchant_avatar_object_key: 'merchants/logo.png',
            },
          ];
        if (sql.includes('FROM class_mentors link'))
          return [
            {
              id: 'mentor-id',
              user_id: 'mentor-user-id',
              name: 'Budi',
              headline: 'Arsitek',
              avatar_object_key: 'avatars/budi.png',
              role: 'Lead Mentor',
            },
            {
              id: 'mentor-2',
              user_id: 'mentor-2-user-id',
              name: 'Sari',
              headline: null,
              avatar_object_key: null,
              role: 'Mentor',
            },
          ];
        return [];
      });

      const { data } = await service.findClass(classId);

      expect(data.merchant).toMatchObject({
        avatar_url: 'https://cdn.example.com/merchants/logo.png',
      });
      expect(data.merchant).not.toHaveProperty('avatar_object_key');
      expect(data).not.toHaveProperty('image');
      expect(data.mentors).toEqual([
        {
          id: 'mentor-id',
          user_id: 'mentor-user-id',
          name: 'Budi',
          headline: 'Arsitek',
          avatar_url: 'https://cdn.example.com/avatars/budi.png',
          role: 'Lead Mentor',
        },
        {
          id: 'mentor-2',
          user_id: 'mentor-2-user-id',
          name: 'Sari',
          headline: null,
          avatar_url: null,
          role: 'Mentor',
        },
      ]);
    } finally {
      delete process.env.ASSET_PUBLIC_BASE_URL;
    }
  });

  // The profile page is keyed by user id; the mentor record id is not one.
  it('reads the user id of every listed mentor for profile links', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned')) return [{ owned: false }];
      if (sql.includes('learning_outcomes FROM classes')) {
        return [
          { duration: null, prerequisites: null, learning_outcomes: null },
        ];
      }
      if (sql.includes('FROM ('))
        return [
          {
            ...cardRow,
            mentor_id: 'mentor-id',
            mentor_user_id: 'mentor-user-id',
            mentor_name: 'Budi',
            mentor_avatar_object_key: null,
          },
        ];
      return [];
    });

    const { data } = await service.findClass(classId);

    expect(data.mentor).toEqual({
      id: 'mentor-id',
      user_id: 'mentor-user-id',
      name: 'Budi',
      avatar_url: null,
    });
    const sqls = dataSource.query.mock.calls.map(([sql]) => sql as string);
    const mentorsSql = sqls.find(
      (sql) =>
        sql.includes('FROM class_mentors link') && !sql.includes('FROM ('),
    );
    expect(mentorsSql).toContain('mentor_user.id AS user_id');
    const cardSql = sqls.find((sql) => sql.includes('card_mentor'));
    expect(cardSql).toContain('card_mentor.user_id AS mentor_user_id');
    // Both card mentor sources (class tutors and product mentors) select it.
    expect(cardSql.match(/SELECT mentor\.id, mentor_user\.id/g)).toHaveLength(
      2,
    );
    const meetingSql = sqls.find((sql) => sql.includes('FROM meetings'));
    expect(meetingSql).toContain("'user_id', meeting_mentor_user.id");
  });

  it('returns the signed-in caller wishlist, cart and review state on a class', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned'))
        return [
          {
            owned: true,
            in_wishlist: true,
            in_cart: false,
            has_reviewed: true,
          },
        ];
      if (sql.includes('learning_outcomes FROM classes')) {
        return [
          { duration: null, prerequisites: null, learning_outcomes: null },
        ];
      }
      if (sql.includes('FROM (')) return [{ ...cardRow, type: 'kelas' }];
      return [];
    });

    const { data } = await service.findClass(classId, 'viewer-id');

    expect(data).toMatchObject({
      is_owned: true,
      in_wishlist: true,
      in_cart: false,
      has_reviewed: true,
    });
    const [sql, params] = dataSource.query.mock.calls.find(([query]) =>
      String(query).includes('AS owned'),
    );
    expect(params).toEqual([classId, 'viewer-id']);
    expect(sql).toContain('FROM wishlist');
    expect(sql).toContain('FROM cart_items');
    expect(sql).toMatch(
      /FROM reviews\s+WHERE class_id = \$1 AND user_id = \$2 AND deleted_at IS NULL/,
    );
  });

  it('checks the product columns for a digital product viewer state', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned'))
        return [
          {
            owned: false,
            in_wishlist: false,
            in_cart: true,
            has_reviewed: false,
          },
        ];
      if (sql.includes('FROM ('))
        return [{ ...cardRow, type: 'digital', id: classId }];
      return [];
    });

    const { data } = await service.findDigitalProduct(classId, 'viewer-id');

    expect(data).toMatchObject({
      in_wishlist: false,
      in_cart: true,
      has_reviewed: false,
    });
    const [sql] = dataSource.query.mock.calls.find(([query]) =>
      String(query).includes('AS owned'),
    );
    expect(sql).toContain(
      'WHERE product_id = $1 AND user_id = $2 AND deleted_at IS NULL) AS in_cart',
    );
    expect(sql).not.toContain('class_id = $1');
  });

  it('treats anonymous visitors as not owning', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned'))
        return [
          {
            owned: false,
            in_wishlist: false,
            in_cart: false,
            has_reviewed: false,
          },
        ];
      if (sql.includes('FROM ('))
        return [{ ...cardRow, type: 'digital', id: classId }];
      return [];
    });

    const { data } = await service.findDigitalProduct(classId);

    const ownershipCall = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('AS owned'),
    );
    expect(ownershipCall[1]).toEqual([classId, null]);
    expect(data).toMatchObject({
      is_owned: false,
      in_wishlist: false,
      in_cart: false,
      has_reviewed: false,
    });
  });

  // Uploads store the extension in lower case; older rows may differ.
  it('reports digital file formats in upper case like the merchant and learning routes', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS owned')) return [{ owned: false }];
      if (sql.includes('FROM digital_files file'))
        return [
          { id: 'file-1', format: 'pdf', size: '2048', name: 'rab.pdf' },
          { id: 'file-2', format: 'Dwg', size: '4096', name: 'denah.dwg' },
        ];
      if (sql.includes('FROM ('))
        return [{ ...cardRow, type: 'digital', id: classId }];
      return [];
    });

    const { data } = await service.findDigitalProduct(classId);

    expect(data.files).toEqual([
      { id: 'file-1', format: 'PDF', size: 2048, name: 'rab.pdf' },
      { id: 'file-2', format: 'DWG', size: 4096, name: 'denah.dwg' },
    ]);
  });

  it('searches titles, merchant names, category names and file formats', async () => {
    dataSource.query.mockResolvedValueOnce([{ total: 0 }]);

    await service.findItems({ search: 'dwg', page: 1, limit: 12 } as never);

    const [sql] = dataSource.query.mock.calls[0];
    expect(sql).toContain("merchant.store_name ILIKE '%' || $2 || '%'");
    expect(sql).toContain("category.name ILIKE '%' || $2 || '%'");
    expect(sql).toContain('file.file_format ILIKE $2');
  });

  it('filters by category slug or name', async () => {
    dataSource.query.mockResolvedValueOnce([{ total: 0 }]);

    await service.findItems({
      category: 'Template Canva',
      page: 1,
      limit: 12,
    } as never);

    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toContain(
      'category.slug = $4 OR lower(category.name) = lower($4)',
    );
    expect(sql).toContain('INNER JOIN tree ON child.parent_id = tree.id');
    expect(params[3]).toBe('Template Canva');
    expect(params[9]).toBeNull();
  });

  it('filters by sub-category slug or name', async () => {
    dataSource.query.mockResolvedValueOnce([{ total: 0 }]);

    await service.findItems({
      category: 'desain-grafis',
      sub: 'Photoshop',
      page: 1,
      limit: 12,
    } as never);

    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toContain('$10::text IS NULL OR EXISTS');
    expect(sql).toContain(
      'category.slug = $10 OR lower(category.name) = lower($10)',
    );
    expect(params[3]).toBe('desain-grafis');
    expect(params[9]).toBe('Photoshop');
  });

  it('nests categories under their parent', async () => {
    (dataSource as unknown as { manager: unknown }).manager = {
      find: jest.fn(async () => [
        {
          id: 'design',
          name: 'Desain Grafis',
          slug: 'desain-grafis',
          parentId: null,
        },
        { id: 'excel', name: 'Excel', slug: 'excel', parentId: null },
        { id: 'figma', name: 'Figma', slug: 'figma', parentId: 'design' },
      ]),
    };

    const { data } = await service.findCategories();

    expect(data.map((node) => node.slug)).toEqual(['desain-grafis', 'excel']);
    expect(data[0].children).toEqual([
      { id: 'figma', name: 'Figma', slug: 'figma', children: [] },
    ]);
  });
});
