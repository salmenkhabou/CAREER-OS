import { IntegrationsModule } from './integrations';
import { FeaturesModule } from './features';
import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Accounts } from './accounts';
import { Applications } from './applications';
import { Db } from './db';
import { AccountGuard } from './security';

@Global()
@Module({ providers: [Db], exports: [Db] })
class DatabaseModule {}

@Module({
  imports: [DatabaseModule, FeaturesModule, IntegrationsModule],
  controllers: [Accounts, Applications],
  providers: [{ provide: APP_GUARD, useClass: AccountGuard }],
})
export class AppModule {}
