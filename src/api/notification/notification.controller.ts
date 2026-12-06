import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  InternalServerErrorException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiException } from '@nanogiants/nestjs-swagger-api-exception-decorator';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  DefaultResponse,
  EmptyResponse,
} from '~/common/decorator/response.decorator';
import {
  ListNotificationsQueryDto,
  MarkAllNotificationsReadDto,
  MarkNotificationReadDto,
  NotificationItemDto,
  NotificationListMetaDto,
  PushTokenResponseDto,
  RegisterPushTokenDto,
  UnreadNotificationCountDto,
  UnregisterPushTokenDto,
} from './dto/notification.dto';
import {
  NOTIFICATION_NOT_FOUND,
  NotificationService,
} from './notification.service';

type SignedIn = { user: { id: string } };

@Controller('api/v1')
@ApiBearerAuth()
@ApiTags('Notifications')
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Post('profile/push-tokens')
  @HttpCode(HttpStatus.OK)
  @DefaultResponse(
    PushTokenResponseDto,
    'Push token registered successfully',
    HttpStatus.OK,
    [BadRequestException],
  )
  registerPushToken(@Req() req: SignedIn, @Body() input: RegisterPushTokenDto) {
    return this.notifications.registerPushToken(req.user.id, input);
  }

  @Post('profile/push-tokens/unregister')
  @HttpCode(HttpStatus.NO_CONTENT)
  @EmptyResponse([BadRequestException])
  unregisterPushToken(
    @Req() req: SignedIn,
    @Body() input: UnregisterPushTokenDto,
  ) {
    return this.notifications.unregisterPushToken(req.user.id, input.token);
  }

  @Get('notifications')
  @ApiExtraModels(NotificationItemDto, NotificationListMetaDto)
  @ApiException(() => [BadRequestException, InternalServerErrorException], {
    template: {
      statusCode: '$status',
      responseMessage: ['$description'],
      error: '$error',
    },
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['data', 'meta', 'responseMessage'],
      properties: {
        data: {
          type: 'array',
          items: { $ref: getSchemaPath(NotificationItemDto) },
        },
        meta: { $ref: getSchemaPath(NotificationListMetaDto) },
        responseMessage: {
          type: 'string',
          example: 'Notifications retrieved successfully',
        },
      },
    },
  })
  listNotifications(
    @Req() req: SignedIn,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notifications.listNotifications(req.user.id, query);
  }

  @Get('notifications/unread-count')
  @DefaultResponse(
    UnreadNotificationCountDto,
    'Unread notification count retrieved successfully',
    HttpStatus.OK,
    [],
  )
  getUnreadCount(@Req() req: SignedIn) {
    return this.notifications.getUnreadCount(req.user.id);
  }

  @Patch('notifications/:id/read')
  @DefaultResponse(
    MarkNotificationReadDto,
    'Notification marked as read',
    HttpStatus.OK,
    [BadRequestException, new NotFoundException(NOTIFICATION_NOT_FOUND)],
  )
  markAsRead(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markAsRead(req.user.id, id);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  @DefaultResponse(
    MarkAllNotificationsReadDto,
    'All notifications marked as read',
    HttpStatus.OK,
    [],
  )
  markAllAsRead(@Req() req: SignedIn) {
    return this.notifications.markAllAsRead(req.user.id);
  }
}
