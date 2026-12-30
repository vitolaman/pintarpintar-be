import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateBundleDto } from '~/api/bundle/dto/bundle-request.dto';
import {
  CreateCommunityReplyDto,
  CreateCommunityThreadDto,
} from '~/api/community/dto/community-thread.dto';
import { UpdateDigitalProductDto } from '~/api/digital-product/dto/digital-product-request.dto';
import { QuizAnswerDto } from '~/api/learning/dto/learning-assignment.dto';
import { RegisterMerchantDto } from '~/api/merchant/dto/register-merchant.dto';
import { UpdateMerchantProfileDto } from '~/api/merchant/dto/update-merchant-profile.dto';
import { CreateReviewDto } from '~/api/review/dto/review.dto';
import { GradeSubmissionDto } from '~/class/dto/grading.dto';
import { UpdateChapterDto } from '~/class/dto/update-chapter.dto';
import { UpdateClassDto } from '~/class/dto/update-class.dto';
import {
  LONG_CONTENT_MAX_LENGTH,
  PROFILE_TEXT_MAX_LENGTH,
  REPLY_MAX_LENGTH,
  TEACHING_TEXT_MAX_LENGTH,
} from './text-limits';

async function fieldHasError(
  target: new () => object,
  field: string,
  value: string,
): Promise<boolean> {
  const errors = await validate(plainToInstance(target, { [field]: value }));
  return errors.some((error) => error.property === field);
}

// Prose with spaces and line breaks, as a merchant would paste it.
function text(length: number): string {
  return 'Langkah 1: buka modul.\n'.repeat(length).slice(0, length);
}

describe('text limits', () => {
  it('keeps the tiers in order', () => {
    expect(LONG_CONTENT_MAX_LENGTH).toBe(50_000);
    expect(TEACHING_TEXT_MAX_LENGTH).toBe(20_000);
    expect(REPLY_MAX_LENGTH).toBe(10_000);
    expect(PROFILE_TEXT_MAX_LENGTH).toBe(5_000);
  });

  it.each([
    [UpdateClassDto, 'post_purchase_instructions', LONG_CONTENT_MAX_LENGTH],
    [
      UpdateDigitalProductDto,
      'post_purchase_instructions',
      LONG_CONTENT_MAX_LENGTH,
    ],
    [UpdateBundleDto, 'post_purchase_instructions', LONG_CONTENT_MAX_LENGTH],
    [UpdateDigitalProductDto, 'description', LONG_CONTENT_MAX_LENGTH],
    [UpdateBundleDto, 'description', LONG_CONTENT_MAX_LENGTH],
    [UpdateClassDto, 'description', LONG_CONTENT_MAX_LENGTH],
    [UpdateChapterDto, 'description', LONG_CONTENT_MAX_LENGTH],
    [RegisterMerchantDto, 'store_description', LONG_CONTENT_MAX_LENGTH],
    [UpdateMerchantProfileDto, 'store_description', LONG_CONTENT_MAX_LENGTH],
    [UpdateMerchantProfileDto, 'refund_policy', LONG_CONTENT_MAX_LENGTH],
    [QuizAnswerDto, 'answer', TEACHING_TEXT_MAX_LENGTH],
    [GradeSubmissionDto, 'feedback', TEACHING_TEXT_MAX_LENGTH],
    [CreateCommunityThreadDto, 'content', TEACHING_TEXT_MAX_LENGTH],
    [CreateCommunityReplyDto, 'content', REPLY_MAX_LENGTH],
    [UpdateClassDto, 'prerequisites', PROFILE_TEXT_MAX_LENGTH],
    [CreateReviewDto, 'comment', PROFILE_TEXT_MAX_LENGTH],
  ])(
    '%p.%s accepts %i characters and refuses one more',
    async (target, field, max) => {
      await expect(fieldHasError(target, field, text(max))).resolves.toBe(
        false,
      );
      await expect(fieldHasError(target, field, text(max + 1))).resolves.toBe(
        true,
      );
    },
  );
});
