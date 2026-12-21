import { Controller, Get, Inject, Module } from '@nestjs/common';
import { OutlookController, outlookEnabled } from './outlook';
import { Db } from '../db';
import { UserId } from '../security';
import { BillingController, billingEnabled } from './billing';
import { GoogleController, googleEnabled } from './google';

@Controller()
class IntegrationsController {
  constructor(@Inject(Db) private db: Db) {}

  @Get('integrations')
  async status(@UserId() id: string) {
    const user = await this.db.user.findUniqueOrThrow({where: {id}, select: {
      gmailAddress: true, billingStatus: true, stripeSubscriptionId: true,
    }});
    return {
      outlook: outlookEnabled(), google: googleEnabled(true), connected: !!user.gmailAddress, gmailAddress: user.gmailAddress,
      billing: billingEnabled(), canManage: !!user.stripeSubscriptionId, billingStatus: user.billingStatus,
    };
  }
}

@Module({controllers: [IntegrationsController, GoogleController, BillingController, OutlookController]})
export class IntegrationsModule {}
