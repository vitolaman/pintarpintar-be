import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { UndeclaredQueryGuard } from './common/guard/undeclared-query.guard';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './api/auth/auth.module';
import { User } from './api/user/entities/user.entity';
import { UserModule } from './api/user/user.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { JwtGuard } from './common/guard/jwt.guard';
import { TOO_MANY_REQUESTS_MESSAGE } from './common/guard/client-address-throttler.guard';
// import { RedisModule } from './common/redis/src';
// import { RedisHealthIndicator } from './common/redis/src/redis-health-indicator';
import { ServeStaticModule } from '@nestjs/serve-static';
import { EMAIL_ASSETS_PATH } from './api/email/email-assets';
import { join } from 'path';
import jwtConfig from './config/jwt.config';
import redisConfig from './config/redis.config';
import { dataSourceOptions } from './database/database.data-source';
import { ProfileModule } from './api/profile/profile.module';
import { HomeModule } from './api/home/home.module';
import { MerchantModule } from './api/merchant/merchant.module';
import { MentorModule } from './api/mentor/mentor.module';
import { UploadModule } from './upload/upload.module';
import { ClassModule } from './class/class.module';
import { VoucherModule } from './api/voucher/voucher.module';
import { CommunityModule } from './api/community/community.module';
import { HelpTicketModule } from './api/help-ticket/help-ticket.module';
import { MerchantProRequestModule } from './api/merchant-pro-request/merchant-pro-request.module';
import { CertificationRequestModule } from './api/certification-request/certification-request.module';
import { PartnershipRequestModule } from './api/partnership-request/partnership-request.module';
import { PortalModule } from './api/portal/portal.module';
import { OrderModule } from './api/order/order.module';
import { PayoutAccountModule } from './api/payout-account/payout-account.module';
import { BundleModule } from './api/bundle/bundle.module';
import { DiscountModule } from './api/discount/discount.module';
import { MerchantDashboardModule } from './api/merchant-dashboard/merchant-dashboard.module';
import { FileAssetModule } from './api/file-asset/file-asset.module';
import { WishlistModule } from './api/wishlist/wishlist.module';
import { CartModule } from './api/cart/cart.module';
import { FaqModule } from './api/faq/faq.module';
import { CatalogModule } from './api/catalog/catalog.module';
import { ReviewModule } from './api/review/review.module';
import { ProModule } from './api/pro/pro.module';
import { PromoModule } from './api/promo/promo.module';
import { DiscussionModule } from './api/discussion/discussion.module';
import { DigitalProductModule } from './api/digital-product/digital-product.module';
import { LearningModule } from './api/learning/learning.module';
import { PaymentModule } from './api/payment/payment.module';
import { RecruitmentModule } from './api/recruitment/recruitment.module';
import { MerchantLevelModule } from './api/merchant-level/merchant-level.module';
import { EmailModule } from './api/email/email.module';
import { NotificationModule } from './api/notification/notification.module';
import { AdminGuard } from './common/guard/admin.guard';
import { TransactionAnalyticsModule } from './api/transaction-analytics/transaction-analytics.module';
import { MerchantRegistrationRequestModule } from './api/merchant-registration-request/merchant-registration-request.module';

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'profile_pics'),
      serveRoot: '/profile-pictures',
    }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'master_profile_pics'),
      serveRoot: '/master-profile-pictures',
    }),
    // Images that emails link to, such as the transparent header logo.
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, 'api', 'email', 'assets'),
      serveRoot: EMAIL_ASSETS_PATH,
      serveStaticOptions: { index: false, maxAge: '7d' },
      // No single-page-app fallback: a missing image is a plain 404.
      exclude: [`${EMAIL_ASSETS_PATH}/(.*)`],
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: process.env.ENV_FILE || '.env',
      load: [redisConfig, jwtConfig],
    }),
    TypeOrmModule.forRoot(dataSourceOptions),
    TypeOrmModule.forFeature([User]),
    // Limits are set per route with @Throttle; no guard applies globally.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 10 }],
      errorMessage: TOO_MANY_REQUESTS_MESSAGE,
    }),
    ScheduleModule.forRoot(),
    // RedisModule,
    AuthModule,
    ClassModule,
    UserModule,
    ProfileModule,
    HomeModule,
    MerchantModule,
    MentorModule,
    UploadModule,
    VoucherModule,
    HelpTicketModule,
    MerchantProRequestModule,
    MerchantRegistrationRequestModule,
    TransactionAnalyticsModule,
    CertificationRequestModule,
    PartnershipRequestModule,
    CommunityModule,
    PortalModule,
    OrderModule,
    PayoutAccountModule,
    BundleModule,
    DiscountModule,
    MerchantDashboardModule,
    FileAssetModule,
    WishlistModule,
    CartModule,
    FaqModule,
    CatalogModule,
    ReviewModule,
    ProModule,
    PromoModule,
    DiscussionModule,
    DigitalProductModule,
    LearningModule,
    PaymentModule,
    RecruitmentModule,
    MerchantLevelModule,
    EmailModule,
    NotificationModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AdminGuard,
    },
    {
      provide: APP_GUARD,
      useClass: UndeclaredQueryGuard,
    },
    // RedisHealthIndicator,
    AppService,
  ],
})
export class AppModule {}
