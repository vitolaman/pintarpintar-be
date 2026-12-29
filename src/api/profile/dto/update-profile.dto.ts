import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import {
  ClearableText,
  PhoneInput,
  RequiredText,
} from '~/common/decorator/input.decorator';
import { assetFieldDescription } from '~/api/file-asset/asset-purpose-rules';
import { PROFILE_TEXT_MAX_LENGTH } from '~/common/text-limits';

export class UpdateProfileDto {
  @RequiredText({ max: 120, optional: true, example: 'Budi Santoso' })
  name?: string;

  @PhoneInput({ presence: 'nullable' })
  phone?: string | null;

  @ClearableText({ max: 160, example: 'Belajar skill teknik praktis' })
  headline?: string | null;

  @ClearableText({
    max: PROFILE_TEXT_MAX_LENGTH,
    example: 'Sedang memperdalam desain dan otomasi.',
  })
  bio?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: assetFieldDescription(
      'user_avatar',
      'null removes the avatar.',
    ),
  })
  @IsOptional()
  @IsUUID()
  avatar_asset_id?: string | null;
}
