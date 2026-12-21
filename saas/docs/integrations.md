# Optional integrations

Leave provider settings empty for a local or free beta. These features require operator-owned credentials in the API environment. Keep keys out of Git and browser bundles. Set `APP_ORIGIN` to the exact origin serving the UI and proxy `/api` to Nest. Use HTTPS on a public host. Exclude callback query strings, cookies, webhook bodies and tokens from logs.

## Google sign-in

1. Configure a Google web application with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
2. Register `/api/auth/google/callback` on your origin as an authorized redirect URI. For local testing, use `http://localhost:3000/api/auth/google/callback`.
3. Test sign-in with a separate test account. The sign-in flow requests OpenID, email and profile. A verified Google subject identifies the account. An existing password account with the same email keeps its original sign-in method.

## Gmail suggestions

Gmail needs separate consent. Enable the Gmail API, register the additional redirect URI `/api/gmail/callback` on the same origin and configure a stable `GMAIL_TOKEN_KEY` containing 32 random bytes encoded in base64. Generate it in your secret manager. Changing this key invalidates stored connections unless tokens are migrated.

The connection requests OpenID, email and [Gmail metadata](https://developers.google.com/workspace/gmail/api/auth/scopes). This is a restricted scope. Complete Google's applicable verification and security review before a public release. Start with explicitly allowed test accounts. Publish a privacy policy covering use, retention and deletion.

On request, the server checks up to 20 inbox messages. It reads sender and subject headers plus received timestamps, then suggests status changes when one saved company or role matches. The server discards message data after the request. It stores the connected email address and encrypted refresh token. The user reviews each change before the application is updated. A match does not establish that the sender is genuine.

Disconnect deletes the stored token and attempts to revoke the grant at Google. If revocation fails or the user deletes their account directly, they can remove the app in [Google account connections](https://myaccount.google.com/connections).

## Stripe subscriptions

Use Stripe test mode first. Configure monthly recurring prices that match the UI, enable the customer portal and limit product changes to these two plans. Set `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID` and `STRIPE_PREMIUM_PRICE_ID` on the API. Configure a signed webhook endpoint at `/api/billing/webhook` and set `STRIPE_WEBHOOK_SECRET` to the endpoint signing secret. Forward the unmodified request body and Stripe signature.

Subscribe to these [events](https://docs.stripe.com/billing/subscriptions/webhooks).

- `checkout.session.completed`
- `checkout.session.expired`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

Checkout reuses an open session for the same plan. A different plan expires the previous checkout. Unfinished sessions expire after 35 minutes. An authenticated user can manage an existing subscription in Stripe's hosted portal.

The webhook reads current Stripe state for the linked customer after checking the signature. Only configured active or trialing prices unlock paid quotas. Redirecting back to the app does not grant paid access. Account deletion waits for subscriptions and open checkouts to end. Monitor failed deliveries and replay missed events from Stripe if a plan fails to update. Stripe retains its own billing records.

Before accepting payments, test checkout, duplicate delivery, cancellation, renewal, expiry, failed payment, portal access and deletion in the provider sandbox. Check that fees, taxes, pricing copy, refund terms and support details match the actual offer.

## Outlook suggestions

Register a Microsoft Entra **Web** application that supports organizational and personal Microsoft accounts. Add your exact origin plus `/api/outlook/callback` as its redirect URI. Remove default extra permissions and grant only delegated [Mail.ReadBasic](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0). Set `OUTLOOK_CLIENT_ID` and `OUTLOOK_CLIENT_SECRET` on the API. A school or employer may require administrator approval.

In Settings, choose Check Outlook. The server uses the [Microsoft authorization code flow with PKCE](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and requests no offline access. Each check selects the 20 most recent inbox senders, subjects and timestamps. The server discards the access token and headers after that request. It returns proposed changes in an encrypted, session-bound, single-use HttpOnly cookie expiring after two minutes. Review each proposed update before saving it. Microsoft may remember your consent even though the app retains no access token.
