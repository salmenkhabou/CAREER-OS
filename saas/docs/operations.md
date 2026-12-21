# Pilot and operations guide

## First cohort

1. Use a dedicated hostname, new secrets and a fresh PostgreSQL volume. Keep the existing personal tracker owner-only. Keep its automation separate from this deployment.
2. Point `APP_ORIGIN` to the exact HTTPS origin without a trailing slash. Set `BETA_EMAILS` to comma-separated addresses for the pilot. An empty value permits registration by all verified students. Removing an address does not disable an existing account.
3. Configure verified email delivery or Google login. Complete verification and privacy reviews for each enabled service. Keep billing and any untested integration disabled.
4. Use the supplied Nginx snippet inside an HTTPS virtual host with a valid certificate and HTTP-to-HTTPS redirection. The host proxy forwards web and API traffic separately. Only set `TRUST_PROXY_HOPS=1` when that one trusted proxy overwrites forwarded addresses. Keep service ports inaccessible from the public network. Keep query strings, tokens, cookies, CV data, account details and webhook bodies out of logs.
5. Check configuration and bring up services from the saas folder. Verify that HTTPS sets a secure HttpOnly cookie. Confirm login, data isolation, deletion, calendar import and private data export with two test accounts before sending invitations.

```sh
docker compose config --quiet
docker compose up --build --detach
docker compose ps -a
docker compose logs --tail=50 migrate
```

## Operating a beta

- Keep one API replica. Rate limits and the public listing cache are process-local. Check latency, memory, feed failures, mail delivery, database size and error rates. Use the health endpoint to check the database. Establish a load-tested baseline before increasing the invitation list. Introduce shared rate limits and job queues before scaling horizontally.
- Keep provider spend limits low and verify consent and disconnect flows in test accounts. The inbox and matching features can be wrong. Have testers compare the employer wording with the application's labels and suggestions.
- Run `sh backup.sh` from the saas folder to write a private PostgreSQL archive with restricted permissions. The script checks that the archive directory is readable. Schedule recurring backups, encrypt copies off the server and test recovery into an isolated empty database. Keep production credentials and decryption keys in a secret manager.
- Restore drills should run against a separate blank database. Use `pg_restore --exit-on-error --no-owner --dbname="$RESTORE_URL" < "$ARCHIVE"` with credentials for the drill only. Check tables, account ownership, record counts and a test login. Protect restored data and erase drill copies when done.
- Before a release, record the last working commit and image digests, save an archive and check migration compatibility. Roll back to previous images only with a compatible schema. Test data restoration separately before switching traffic.

## Before opening signups

Publish accurate operator contact details, support procedures, a privacy notice, retention periods, data deletion procedures, applicable payment terms and a public brand. Test real email delivery and OAuth redirects. Test subscription changes and failed webhooks in Stripe test mode. Validate discovery source permissions, coverage, accessibility, backup recovery and concurrent user capacity. Monitor whether new users save a first role, return in a week and complete a follow-up. Collect feedback with permission. The repository has no production tracking pixels.
