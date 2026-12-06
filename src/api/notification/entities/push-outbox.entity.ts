import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const pushStatuses = [
  'pending',
  'claimed',
  'sent',
  'failed',
  'discarded',
] as const;
export type PushStatus = (typeof pushStatuses)[number];

/** Queued mobile push notification delivered asynchronously via FCM HTTP v1. */
@Entity({ name: 'push_outbox' })
export class PushOutbox {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 64 })
  kind: string;

  @Column({ name: 'dedupe_key', type: 'varchar', length: 200 })
  dedupeKey: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ name: 'deep_link_path', type: 'varchar', length: 500 })
  deepLinkPath: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  data: Record<string, string>;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: PushStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz' })
  nextAttemptAt: Date;

  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'last_error', type: 'varchar', length: 500, nullable: true })
  lastError: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
