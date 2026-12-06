import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entities/notification.entity';
import { PushOutbox } from './entities/push-outbox.entity';
import { UserPushToken } from './entities/user-push-token.entity';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { PushSenderService } from './push-sender.service';
import { PushSettings } from './push-settings';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, UserPushToken, PushOutbox]),
  ],
  controllers: [NotificationController],
  providers: [NotificationService, PushSettings, PushSenderService],
  exports: [NotificationService, PushSenderService],
})
export class NotificationModule {}
