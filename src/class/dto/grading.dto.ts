import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { ClearableText, NumberInput } from '~/common/decorator/input.decorator';
import { TEACHING_TEXT_MAX_LENGTH } from '~/common/text-limits';

export class EssayScoreDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  question_id: string;

  @NumberInput({
    integer: true,
    min: 0,
    description: 'At most the question weight',
  })
  score: number;
}

export class GradeSubmissionDto {
  @NumberInput({
    presence: 'optional',
    integer: true,
    min: 0,
    max: 100,
    description: 'Required for a file assignment; rejected for a quiz',
  })
  score?: number;

  @ApiPropertyOptional({
    type: [EssayScoreDto],
    description:
      'Quizzes only: scores of essay answers; the quiz score follows once every essay is scored',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EssayScoreDto)
  essay_scores?: EssayScoreDto[];

  @ClearableText({ max: TEACHING_TEXT_MAX_LENGTH })
  feedback?: string | null;
}

export class SubmissionAnswerViewDto {
  @ApiProperty() question_id: string;
  @ApiProperty() question_text: string;
  @ApiProperty({ enum: ['multiple_choice', 'essay'] }) type: string;
  @ApiProperty() score_weight: number;
  @ApiPropertyOptional({ nullable: true }) user_answer: string | null;
  @ApiPropertyOptional({ nullable: true }) is_correct: boolean | null;
  @ApiPropertyOptional({ nullable: true }) score_awarded: number | null;
}

export class SubmissionLearnerDto {
  @ApiProperty() user_id: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true }) avatar_url: string | null;
}

export class SubmissionViewDto {
  @ApiProperty() id: string;
  @ApiProperty() assignment_id: string;
  @ApiProperty({ type: SubmissionLearnerDto }) learner: SubmissionLearnerDto;
  @ApiProperty() submitted_at: Date;
  @ApiProperty() is_late: boolean;
  @ApiPropertyOptional({ nullable: true }) file_name: string | null;
  @ApiPropertyOptional({
    nullable: true,
    description: 'Signed link valid 10 minutes',
  })
  file_download_url: string | null;
  @ApiProperty({ type: [SubmissionAnswerViewDto] })
  answers: SubmissionAnswerViewDto[];
  @ApiPropertyOptional({ nullable: true }) score: number | null;
  @ApiPropertyOptional({ nullable: true }) feedback: string | null;
  @ApiPropertyOptional({ nullable: true }) graded_at: Date | null;
  @ApiProperty({ enum: ['submitted', 'graded'] }) status: string;
}

export class GradeTableAssignmentDto {
  @ApiProperty() id: string;
  @ApiProperty() title: string;
  @ApiProperty() type: string;
  @ApiPropertyOptional({ nullable: true }) due: Date | null;
}

export class GradeTableScoreDto {
  @ApiProperty() assignment_id: string;
  @ApiPropertyOptional({ nullable: true }) score: number | null;
}

export class GradeTableLearnerDto {
  @ApiProperty() user_id: string;
  @ApiProperty() name: string;
  @ApiProperty() email: string;
  @ApiProperty({ type: [GradeTableScoreDto] }) scores: GradeTableScoreDto[];
  @ApiPropertyOptional({
    nullable: true,
    description: 'Average of graded assignments',
  })
  average_score: number | null;
}

export class GradeTableDto {
  @ApiProperty({ type: [GradeTableAssignmentDto] })
  assignments: GradeTableAssignmentDto[];
  @ApiPropertyOptional({
    nullable: true,
    description: 'Mean of learner averages',
  })
  class_average: number | null;
  @ApiProperty({ type: [GradeTableLearnerDto] })
  learners: GradeTableLearnerDto[];
}
