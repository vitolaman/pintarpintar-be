import { Module } from '@nestjs/common';
import { AdminCommunityReportController } from './admin-community-report.controller';
import { CommunityGroupController } from './community-group.controller';
import { CommunityGroupService } from './community-group.service';
import { CommunityModerationController } from './community-moderation.controller';
import { CommunityModerationService } from './community-moderation.service';
import { CommunityThreadController } from './community-thread.controller';
import { CommunityThreadService } from './community-thread.service';

@Module({
  controllers: [
    CommunityGroupController,
    CommunityThreadController,
    CommunityModerationController,
    AdminCommunityReportController,
  ],
  providers: [
    CommunityGroupService,
    CommunityThreadService,
    CommunityModerationService,
  ],
})
export class CommunityModule {}
