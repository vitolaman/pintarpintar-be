import {
  BadGatewayException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerException } from '@nestjs/throttler';
import { Public } from '~/common/decorator/public.decorator';
import {
  ArrayResponse,
  DefaultResponse,
} from '~/common/decorator/response.decorator';
import {
  ClientAddressThrottlerGuard,
  TOO_MANY_REQUESTS_MESSAGE,
} from '~/common/guard/client-address-throttler.guard';
import {
  ProPlanResponseDto,
  ProSubscriptionResponseDto,
} from './dto/pro-response.dto';
import {
  PRO_CODE_NOT_APPLICABLE,
  ProSubscribeRequestDto,
  ProSubscriptionCheckoutResponseDto,
  ProSubscriptionPreviewDto,
} from './dto/pro-subscribe.dto';
import { ProService } from './pro.service';
import {
  PRO_PAYMENT_WAITING,
  ProCheckoutService,
} from './pro-checkout.service';

// DOKU failures are 503 (Cloudflare replaces an origin 502 with its own
// page); Duitku, kept for earlier payments, still answers 502.
const GATEWAY_UNAVAILABLE = new ServiceUnavailableException(
  'Payment gateway is unavailable',
);
const PAYMENT_METHOD_UNAVAILABLE = new ServiceUnavailableException(
  'This payment method is not available right now',
);
const DUITKU_UNAVAILABLE = new BadGatewayException(
  'Payment gateway is unavailable',
);
const GATEWAY_NOT_CONFIGURED = new ServiceUnavailableException(
  'Payment gateway is not configured',
);

@Controller('api/v1/pro-plans')
@ApiTags('Pro')
export class ProPlanController {
  constructor(private readonly proService: ProService) {}

  @Get()
  @Public()
  @ArrayResponse(ProPlanResponseDto, 'Get Pro plans success')
  findPlans() {
    return this.proService.findPlans();
  }
}

@Controller('api/v1/merchant/pro-subscription')
@ApiBearerAuth()
@ApiTags('Pro')
export class MerchantProSubscriptionController {
  constructor(private readonly proService: ProService) {}

  @Get()
  @DefaultResponse(
    ProSubscriptionResponseDto,
    'Get Pro subscription success',
    HttpStatus.OK,
    [new NotFoundException('Merchant not found')],
  )
  findSubscription(@Req() req: { user: { id: string } }) {
    return this.proService.findSubscription(req.user.id);
  }
}

@Controller('api/v1/pro-subscription')
@ApiBearerAuth()
@ApiTags('Pro')
export class ProSubscriptionController {
  constructor(private readonly checkoutService: ProCheckoutService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @DefaultResponse(
    ProSubscriptionPreviewDto,
    'Preview Pro subscription success',
    HttpStatus.OK,
    [new BadRequestException(PRO_CODE_NOT_APPLICABLE), NotFoundException],
  )
  async preview(
    @Req() req: { user: { id: string } },
    @Body() body: ProSubscribeRequestDto,
  ) {
    return this.checkoutService.preview(req.user.id, body.plan_id);
  }

  @Post()
  @DefaultResponse(
    ProSubscriptionCheckoutResponseDto,
    'Pro subscription checkout created',
    HttpStatus.CREATED,
    [
      new BadRequestException(PRO_CODE_NOT_APPLICABLE),
      NotFoundException,
      new ConflictException(PRO_PAYMENT_WAITING),
      GATEWAY_UNAVAILABLE,
      PAYMENT_METHOD_UNAVAILABLE,
      GATEWAY_NOT_CONFIGURED,
      DUITKU_UNAVAILABLE,
    ],
  )
  async checkout(
    @Req() req: { user: { id: string } },
    @Body() body: ProSubscribeRequestDto,
  ) {
    return this.checkoutService.checkout(
      req.user.id,
      body.plan_id,
      body.payment_option,
    );
  }

  // Recovers a missed payment notification; rate-limited because gateways
  // block callers that check too often.
  @Post(':id/check-payment')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ClientAddressThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @DefaultResponse(
    ProSubscriptionCheckoutResponseDto,
    'Check payment success',
    HttpStatus.OK,
    [
      new NotFoundException('Pro transaction not found'),
      new ThrottlerException(TOO_MANY_REQUESTS_MESSAGE),
      GATEWAY_UNAVAILABLE,
      GATEWAY_NOT_CONFIGURED,
      DUITKU_UNAVAILABLE,
    ],
  )
  checkPayment(
    @Req() req: { user: { id: string } },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.checkoutService.checkPayment(req.user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @DefaultResponse(
    ProSubscriptionCheckoutResponseDto,
    'Pro subscription cancelled successfully',
    HttpStatus.OK,
    [NotFoundException],
  )
  async cancel(
    @Req() req: { user: { id: string } },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.checkoutService.cancel(req.user.id, id);
    return {
      responseMessage: 'Pro subscription cancelled successfully',
    };
  }
}
