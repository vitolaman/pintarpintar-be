import { IsUrl } from 'class-validator';
import {
  ClearableText,
  NumberInput,
  PhoneInput,
  RequiredText,
} from '~/common/decorator/input.decorator';
import { PROFILE_TEXT_MAX_LENGTH } from '~/common/text-limits';

export class MentorRegistrationDto {
  @PhoneInput()
  phone: string;

  @ClearableText({ max: 160, example: 'Praktisi Data Science' })
  headline?: string | null;

  @ClearableText({
    max: PROFILE_TEXT_MAX_LENGTH,
    example: 'Berpengalaman mengajar kelas data.',
  })
  bio?: string | null;

  @RequiredText({ max: 160, example: 'Data science' })
  expertise: string;

  @NumberInput({ integer: true, min: 0, max: 80, example: 4 })
  experience_years: number;

  @RequiredText({ max: 255, example: 'S1 Teknik Informatika' })
  education: string;

  @ClearableText({ max: 2_048, example: 'https://portfolio.example' })
  @IsUrl({ require_tld: false })
  portfolio_url?: string | null;

  @RequiredText({ max: 2_048, example: 'https://linkedin.com/in/example' })
  @IsUrl({ require_tld: false })
  linkedin_url: string;
}
