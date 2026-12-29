import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ResourceAssetIds } from '../assignment-resources';
import { AssignmentType } from '../entities/assignment.entity';
import { QuestionType } from '../entities/assignment-question.entity';
import { assetFieldDescription } from '../../api/file-asset/asset-purpose-rules';
import {
  ClearableText,
  EnumInput,
  NumberInput,
  RequiredText,
} from '~/common/decorator/input.decorator';
import { MAX_DESCRIPTION_LENGTH } from './content-validation';
import { TEACHING_TEXT_MAX_LENGTH } from '~/common/text-limits';

// Options are trimmed like the correct answer, so the answer still matches
// the option it was copied from.
const trimEachText = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

export class CreateQuestionDto {
  @RequiredText({ max: TEACHING_TEXT_MAX_LENGTH })
  question_text: string;

  @EnumInput(Object.values(QuestionType))
  type: QuestionType;

  @ApiProperty({
    required: false,
    type: [String],
    description: 'Two to four options, required for multiple_choice',
  })
  @Transform(trimEachText)
  @ValidateIf((question) => question.type === QuestionType.MULTIPLE_CHOICE)
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(1000, { each: true })
  options?: string[];

  // A multiple-choice question without a correct answer is rejected by the
  // service, which checks that the answer is one of the options.
  @ClearableText({
    max: TEACHING_TEXT_MAX_LENGTH,
    description:
      'For multiple_choice, the text of the correct option (required); for essay, an optional answer key',
  })
  correct_answer?: string | null;

  @NumberInput({ presence: 'optional', integer: true, min: 0, default: 0 })
  score_weight?: number;
}

export class CreateAssignmentDto {
  @RequiredText({ max: 255 })
  title: string;

  @ClearableText({ max: MAX_DESCRIPTION_LENGTH })
  description?: string | null;

  @ApiProperty({
    example: '2026-10-15T23:59:00+07:00',
    description: 'Due date and time with offset; must be in the future',
  })
  @IsISO8601({ strict: true })
  due: string;

  @EnumInput(Object.values(AssignmentType))
  type: AssignmentType;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: assetFieldDescription(
      'assignment_resource',
      'The single-file form of resource_asset_ids.',
    ),
  })
  @IsUUID()
  @IsOptional()
  resource_asset_id?: string;

  @ResourceAssetIds()
  resource_asset_ids?: string[];

  @ApiProperty({
    type: [CreateQuestionDto],
    required: false,
    description: 'At least one for a quiz; a file_upload takes none',
  })
  @ValidateIf(
    (assignment) =>
      assignment.type === AssignmentType.QUIZ ||
      assignment.questions !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateQuestionDto)
  questions?: CreateQuestionDto[];
}
