import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsAdmin } from '~/common/decorator/is-admin.decorator';
import {
  DefaultResponse,
  PaginatedResponse,
} from '~/common/decorator/response.decorator';
import {
  CommunityModerationService,
  REPORT_NOT_FOUND,
} from './community-moderation.service';
import {
  AdminCommunityReportItemDto,
  AdminCommunityReportListQueryDto,
  AdminReviewReportResponseDto,
  ReviewCommunityReportDto,
} from './dto/community-moderation.dto';

type SignedIn = { user: { id: string } };

@Controller('api/v1/admin/community-reports')
@ApiBearerAuth()
@ApiTags('Admin Moderation')
@IsAdmin()
export class AdminCommunityReportController {
  constructor(private readonly moderation: CommunityModerationService) {}

  @Get()
  @PaginatedResponse(
    AdminCommunityReportItemDto,
    'Get community reports success',
    [BadRequestException, ForbiddenException],
  )
  list(@Query() query: AdminCommunityReportListQueryDto) {
    return this.moderation.listAdminReports(query);
  }

  @Patch(':id')
  @DefaultResponse(
    AdminReviewReportResponseDto,
    'Review community report success',
    HttpStatus.OK,
    [
      BadRequestException,
      ForbiddenException,
      new NotFoundException(REPORT_NOT_FOUND),
    ],
  )
  review(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ReviewCommunityReportDto,
  ) {
    return this.moderation.reviewAdminReport(req.user.id, id, input);
  }
}
