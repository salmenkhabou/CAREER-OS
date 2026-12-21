import {
  Body, Controller, Get, HttpException, Inject, Module, NotFoundException,
  Post, ServiceUnavailableException,
} from '@nestjs/common';
import { Db } from '../db';
import { parse } from '../input';
import { readProfile } from '../models';
import { UserId, limit } from '../security';
import { importCv } from './cv';
import { discover } from './discover';
import { aiDraft, aiEnabled, draftSchema, localDraft } from './draft';

const monthKey = () => new Date().toISOString().slice(0, 7);
const allowance = (plan: string) => plan === 'premium' ? 150 : plan === 'pro' ? 50 : 5;

@Controller()
export class FeaturesController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('features')
  async status(@UserId() userId: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { plan: true } });
    const usage = await this.db.aiUsage.findUnique({ where: { userId_month: { userId, month: monthKey() } } });
    return { ai: aiEnabled(), limit: allowance(user.plan), used: usage?.count ?? 0 };
  }

  @Post('cv')
  cv(@UserId() userId: string, @Body() input: unknown) {
    limit('cv:' + userId, 6);
    return importCv(input);
  }

  @Get('discover')
  async listings(@UserId() userId: string) {
    limit('discover:' + userId, 15);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { profile: true } });
    return discover(readProfile(user.profile));
  }

  @Post('draft')
  async draft(@UserId() userId: string, @Body() body: unknown) {
    const options = parse(draftSchema, body);
    const job = await this.db.application.findFirst({
      where: { id: options.applicationId, userId },
      select: { company: true, role: true, description: true },
    });
    if (!job) throw new NotFoundException('Application not found.');
    const { profile, plan } = await this.db.user.findUniqueOrThrow({
      where: { id: userId }, select: { profile: true, plan: true },
    });
    const person = readProfile(profile);
    if (!options.ai) return { text: localDraft(person, job, options), ai: false };
    if (!aiEnabled()) throw new ServiceUnavailableException('AI is disabled. Choose a template instead.');
    limit('ai:' + userId, 6);
    const month = monthKey();
    // One atomic reservation prevents concurrent requests from exceeding the monthly allowance.
    const reserved = await this.db.$executeRaw`
      INSERT INTO "AiUsage" ("userId", "month", "count") VALUES (${userId}, ${month}, 1)
      ON CONFLICT ("userId", "month") DO UPDATE SET "count" = "AiUsage"."count" + 1
      WHERE "AiUsage"."count" < ${allowance(plan)}
    `;
    if (!reserved) throw new HttpException('You have used your AI allowance for this month. Templates are still available.', 429);
    try {
      return { text: await aiDraft(person, job, options), ai: true };
    } catch {
      await this.db.aiUsage.updateMany({ where: { userId, month, count: { gt: 0 } }, data: { count: { decrement: 1 } } });
      throw new ServiceUnavailableException('AI could not complete this draft. Please retry or use a template.');
    }
  }
}

@Module({ controllers: [FeaturesController] })
export class FeaturesModule {}
