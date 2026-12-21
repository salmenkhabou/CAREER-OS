import {
  BadRequestException, Body, ConflictException, Controller, HttpCode, HttpException, Inject, Post,
  RawBodyRequest, Req, ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { aiEnabled } from '../features/draft';
import { Db } from '../db';
import { parse } from '../input';
import { limit, origin, SignedWebhook, UserId } from '../security';

const plans = z.strictObject({plan: z.enum(['pro', 'premium'])});
const prices = () => ({pro: process.env.STRIPE_PRO_PRICE_ID, premium: process.env.STRIPE_PREMIUM_PRICE_ID});
const returned = origin + '/?billing=returned';

export function billingEnabled() {
  const {pro, premium} = prices();
  return !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && pro && premium && pro !== premium);
}

function provider() {
  if (!billingEnabled()) throw new ServiceUnavailableException('Billing is disabled.');
  return new Stripe(process.env.STRIPE_SECRET_KEY!, {timeout: 5000, maxNetworkRetries: 0});
}

export function subscriptionPlan(status: string, priceId?: string) {
  if (!priceId || !['active', 'trialing'].includes(status)) return 'free';
  const {pro, premium} = prices();
  return priceId === premium ? 'premium' : priceId === pro ? 'pro' : 'free';
}

async function external<T>(fn: () => Promise<T>) {
  try { return await fn(); }
  catch (error) {
    if (error instanceof HttpException) throw error;
    throw new ServiceUnavailableException('Billing service unavailable. Please try again later.');
  }
}

@Controller('billing')
export class BillingController {
  constructor(@Inject(Db) private db: Db) {}

  @Post('checkout')
  async checkout(@UserId() id: string, @Body() input: unknown) {
    limit('billing:' + id, 5);
    const stripe = provider();
    if (!aiEnabled()) throw new ServiceUnavailableException('Upgrades require AI drafting to be enabled.');
    const {plan} = parse(plans, input);
    return external(() => this.db.$transaction(async tx => {
      // Serialize checkouts and subscription changes for this single account.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({where: {id}, select: {
        stripeCustomerId: true, stripeSubscriptionId: true, stripeCheckoutId: true,
      }});
      if (user.stripeSubscriptionId) throw new ConflictException('Manage your existing subscription in the billing portal.');
      const customer = user.stripeCustomerId ?? (await stripe.customers.create(
        {metadata: {account: id}}, {idempotencyKey: 'career-customer-' + id},
      )).id;

      if (user.stripeCheckoutId) {
        const previous = await stripe.checkout.sessions.retrieve(user.stripeCheckoutId);
        if (previous.status === 'complete') throw new ConflictException('Payment is being confirmed. Refresh shortly.');
        if (previous.status === 'open') {
          if (previous.metadata?.plan === plan && previous.url) return {url: previous.url};
          await stripe.checkout.sessions.expire(previous.id);
        }
      }
      const session = await stripe.checkout.sessions.create({
        customer, mode: 'subscription', client_reference_id: id, metadata: {plan},
        line_items: [{price: prices()[plan]!, quantity: 1}],
        success_url: returned, cancel_url: origin + '/?billing=cancelled',
        expires_at: Math.floor(Date.now() / 1000) + 35 * 60,
      });
      if (!session.url) throw new ServiceUnavailableException('Checkout unavailable.');
      await tx.user.update({where: {id}, data: {
        stripeCustomerId: customer, stripeCheckoutId: session.id, billingStatus: 'checkout_pending',
      }});
      return {url: session.url};
    }, {timeout: 20000}));
  }

  @Post('portal')
  async portal(@UserId() id: string) {
    limit('billing:' + id, 5);
    const stripe = provider();
    const {stripeCustomerId: customer} = await this.db.user.findUniqueOrThrow({
      where: {id}, select: {stripeCustomerId: true},
    });
    if (!customer) throw new BadRequestException('No billing account yet.');
    return external(async () => ({url: (await stripe.billingPortal.sessions.create({customer, return_url: returned})).url}));
  }

  @Post('webhook') @SignedWebhook() @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>) {
    const stripe = provider();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.rawBody!, req.get('stripe-signature')!, process.env.STRIPE_WEBHOOK_SECRET!);
    } catch { throw new BadRequestException('Invalid Stripe signature.'); }
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'checkout.session.completed':
      case 'checkout.session.expired': {
        const object = event.data.object;
        const customer = typeof object.customer === 'string' ? object.customer : object.customer?.id;
        if (!customer) break;
        // Re-read Stripe instead of applying stale, replayed or out-of-order events.
        await external(() => this.db.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM "User" WHERE "stripeCustomerId" = ${customer} FOR UPDATE`;
          const account = await tx.user.findUnique({where: {stripeCustomerId: customer}, select: {id: true, stripeCheckoutId: true}});
          if (!account) return;
          const {data} = await stripe.subscriptions.list({customer, limit: 10});
          const current = data.find(s => !['canceled', 'incomplete_expired'].includes(s.status));
          if (!current && account.stripeCheckoutId && object.id !== account.stripeCheckoutId) return;
          if (!current && !data.length && account.stripeCheckoutId === object.id && event.type === 'checkout.session.completed') {
            throw new ServiceUnavailableException('Awaiting subscription details.');
          }
          await tx.user.update({where: {id: account.id}, data: {
            stripeSubscriptionId: current?.id ?? null,
            stripeCheckoutId: null,
            billingStatus: current?.status ?? null,
            plan: current ? subscriptionPlan(current.status, current.items.data[0]?.price.id) : 'free',
          }});
        }, {timeout: 12000}));
        break;
      }
    }
    return {received: true};
  }
}
