import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ArrayResponse,
  DefaultResponse,
  EmptyResponse,
} from '~/common/decorator/response.decorator';
import {
  BLOCK_TARGET_USER_NOT_FOUND,
  CANNOT_BLOCK_SELF,
  CANNOT_REPORT_OWN_CONTENT,
  CommunityModerationService,
  DUPLICATE_OPEN_REPORT,
  TARGET_NOT_FOUND,
} from './community-moderation.service';
import {
  BlockedUserDto,
  CommunityBlockResponseDto,
  CommunityReportResponseDto,
  CreateCommunityBlockDto,
  CreateCommunityReportDto,
} from './dto/community-moderation.dto';

type SignedIn = { user: { id: string } };

@Controller('api/v1')
@ApiBearerAuth()
@ApiTags('Community')
export class CommunityModerationController {
  constructor(private readonly moderation: CommunityModerationService) {}

  @Post('community-reports')
  @DefaultResponse(
    CommunityReportResponseDto,
    'Create community report success',
    HttpStatus.CREATED,
    [
      new BadRequestException(CANNOT_REPORT_OWN_CONTENT),
      new NotFoundException(TARGET_NOT_FOUND),
      new ConflictException(DUPLICATE_OPEN_REPORT),
    ],
  )
  createReport(@Req() req: SignedIn, @Body() input: CreateCommunityReportDto) {
    return this.moderation.createReport(req.user.id, input);
  }

  @Post('community-blocks')
  @DefaultResponse(
    CommunityBlockResponseDto,
    'Block user success',
    HttpStatus.CREATED,
    [
      new BadRequestException(CANNOT_BLOCK_SELF),
      new NotFoundException(BLOCK_TARGET_USER_NOT_FOUND),
    ],
  )
  async blockUser(
    @Req() req: SignedIn,
    @Body() input: CreateCommunityBlockDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.moderation.blockUser(
      req.user.id,
      input.blocked_user_id,
    );
    res.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);
    return { data: result.data, responseMessage: result.responseMessage };
  }

  @Delete('community-blocks/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @EmptyResponse([BadRequestException])
  unblockUser(
    @Req() req: SignedIn,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.moderation.unblockUser(req.user.id, userId);
  }

  @Get('community-blocks')
  @ArrayResponse(BlockedUserDto, 'Get blocked users success')
  listBlockedUsers(@Req() req: SignedIn) {
    return this.moderation.listBlockedUsers(req.user.id);
  }
}
