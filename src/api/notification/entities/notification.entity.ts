import { Column, Entity } from 'typeorm';
import { BaseEntity } from '~/common/entities/base-entity';

/** In-app notification inbox record for a user. */
@Entity({ name: 'notifications' })
export class Notification extends BaseEntity {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar' })
  type: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({
    name: 'deep_link_path',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  deepLinkPath: string | null;

  @Column({ name: 'dedupe_key', type: 'varchar', length: 200, nullable: true })
  dedupeKey: string | null;

  @Column({ name: 'ref_type', type: 'varchar', nullable: true })
  refType: string | null;

  @Column({ name: 'ref_id', type: 'uuid', nullable: true })
  refId: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt: Date | null;
}
