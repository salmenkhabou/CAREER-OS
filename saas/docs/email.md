# Email registration and password recovery

For deployment, set `APP_ORIGIN` to the canonical HTTPS origin of the frontend. Set the following variables only on the API. Restart it after changing the environment.

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend sending key scoped to your verified sender domain |
| `RESEND_FROM` | Sender address on that domain, e.g. `accounts@example.com` |
| `EMAIL_CODE_SECRET` | Independent, randomly generated secret with at least 32 characters. Generate 32 random bytes with a secret manager and encode as hexadecimal. |

See the [Resend email API](https://resend.com/docs/api-reference/emails/send-email). Rotating the code secret invalidates pending codes. Keep it separate from Gmail and Stripe credentials.

## Behavior

- Only loopback origins such as `http://localhost:3000` support password registration without a configured provider. Never use a local development database with a public deployment.
- With all three values set, signup requires an email code, including on loopback. Recovery becomes available. A public origin missing any value disables password signup and recovery. Existing users can still sign in. Google sign-in has its own settings.
- Registration creates no account until the address is verified. Request a code before submitting the signup form. A new request replaces any earlier code for the same operation. Codes expire after 15 minutes.
- Recovery resets only an existing password account and revokes its sessions. Google-only users receive instructions to use Google instead. Recovery returns the same HTTP response for unknown addresses.
- The API sends only the destination address and transactional email content to Resend. The database holds keyed digests and expiry timestamps in the existing OAuthState table. No migration is required.
- The single-process beta uses minute limits of one delivery per address, five per IP and 60 overall. Code validation allows five attempts per address each minute. Use shared limits for multiple replicas and monitor provider quotas before opening signups.

## API

Requests use the same-origin JSON rules as the other account routes. All paths include the API prefix.

| Request | JSON |
| --- | --- |
| GET /api/auth/email | Returns `enabled`, `verification` and `recovery` booleans |
| POST /api/auth/email/code | `{email}` |
| POST /api/auth/register | `{email, name, password, code}` when verification is enabled |
| POST /api/auth/forgot | `{email}` |
| POST /api/auth/reset | `{email, code, password}` followed by a fresh sign-in |

The eight-digit code is a string. To test offline, run `npm test -w @career/api`. Email tests mock Resend and never deliver real messages.
