import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ResponseMetaDto } from '~/common/dto/response-meta.dto';
import {
  pushPlatforms,
  type PushPlatform,
} from '../entities/user-push-token.entity';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const optionalTrimmedString = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const parseOptionalBoolean = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
};

export class RegisterPushTokenDto {
  @ApiProperty({
    description: 'FCM registration token issued by Firebase Messaging.',
    maxLength: 4096,
    example: 'fcm_token_example_value',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token: string;

  @ApiProperty({
    enum: pushPlatforms,
    example: 'android',
  })
  @IsIn(pushPlatforms)
  platform: PushPlatform;

  @ApiPropertyOptional({
    description: 'Optional opaque installation or device identifier.',
    maxLength: 128,
    example: 'device-01',
  })
  @IsOptional()
  @Transform(optionalTrimmedString)
  @IsString()
  @MaxLength(128)
  device_id?: string;

  @ApiPropertyOptional({
    description: 'Optional mobile application package or bundle identifier.',
    maxLength: 128,
    example: 'id.pintarpintar.app',
  })
  @IsOptional()
  @Transform(optionalTrimmedString)
  @IsString()
  @MaxLength(128)
  app_id?: string;
}

export class UnregisterPushTokenDto {
  @ApiProperty({
    description: 'FCM registration token to remove for the signed-in user.',
    maxLength: 4096,
    example: 'fcm_token_example_value',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token: string;
}

export class PushTokenResponseDto {
  @ApiProperty({ example: '8b2a58c2-3b68-4f43-8a74-5e1f4d9be630' })
  id: string;

  @ApiProperty({ enum: pushPlatforms, example: 'android' })
  platform: PushPlatform;

  @ApiProperty({ example: '2026-12-06T07:00:00.000Z' })
  updated_at: string;
}

export class ListNotificationsQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  unread_only?: boolean;
}

export class NotificationItemDto {
  @ApiProperty({ example: '6c4597aa-f1c5-40df-8e8f-2a3fc785dc8c' })
  id: string;

  @ApiProperty({ example: 'certificate_issued' })
  type: string;

  @ApiProperty({ example: 'Sertifikat kamu sudah terbit' })
  title: string;

  @ApiProperty({
    example:
      'Sertifikat kelas AutoCAD Dasar dari Studio Sipil sudah bisa kamu lihat di profil.',
  })
  body: string;

  @ApiProperty({
    nullable: true,
    example: '/profile?tab=sertifikat',
  })
  deep_link_path: string | null;

  @ApiProperty({ nullable: true, example: 'certificate' })
  ref_type: string | null;

  @ApiProperty({
    nullable: true,
    example: '9a0a4e32-1208-4f63-bf05-f2df049f12a0',
  })
  ref_id: string | null;

  @ApiProperty({ example: false })
  is_read: boolean;

  @ApiProperty({ example: '2026-12-06T07:00:00.000Z' })
  created_at: string;
}

export class NotificationListMetaDto extends ResponseMetaDto {
  @ApiProperty({
    example: 3,
    description: 'Total unread companion-safe notifications for the caller.',
  })
  unread_count: number;
}

export class UnreadNotificationCountDto {
  @ApiProperty({ example: 3 })
  unread_count: number;
}

export class MarkNotificationReadDto {
  @ApiProperty({ example: '6c4597aa-f1c5-40df-8e8f-2a3fc785dc8c' })
  id: string;

  @ApiProperty({ example: true })
  is_read: boolean;

  @ApiProperty({ example: '2026-12-06T07:05:00.000Z' })
  read_at: string;
}

export class MarkAllNotificationsReadDto {
  @ApiProperty({ example: 4 })
  updated: number;
}
