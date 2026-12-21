# CareerOS · multi-user beta

Students can discover roles, keep a private application board, track recruiter contacts, export reminders to a calendar and draft application materials in English or French. The interactive demo on the landing page uses fictional examples. Every account starts empty.

The server uses NestJS, Prisma and PostgreSQL. Next.js serves the interface. This folder has a separate build, database and session store from the single-user preview at the repository root. Never connect this app to a personal tracker, its exports, inbox automation or live database.

## Run locally with Docker Compose

Use an isolated development machine with Docker Compose v2 and available loopback ports 3000 and 4000. Start in this directory.

```sh
cp .env.example .env
```

Set `DB_PASSWORD` in the local file to a long, unique alphanumeric password. Leave the external provider keys empty. A 32-byte random value encoded as hex works well. Do not commit .env files.

```sh
docker compose up --build -d
docker compose ps -a
curl --fail http://localhost:3000/api/health
```

Open [the local app](http://localhost:3000) and create two test accounts using invented details. The migration service runs once. Only the API and web ports are bound to loopback. PostgreSQL uses a named volume that survives `docker compose down`.

## Run locally with Node

Use Node 24, npm, an empty PostgreSQL database and Poppler's `pdftotext` executable. Linux deployments should also install `prlimit` from util-linux. The text importer works without Poppler.

Set `DATABASE_URL` in the shell or in `api/.env` to a local connection string for a disposable database. Use `APP_ORIGIN=http://localhost:3000`. Keep optional provider credentials unset during testing.

```sh
npm ci
npm run generate
npm run migrate
npm run build
npm test
```

In separate terminals run `npm start -w api` and `npm start -w web`. The app proxies requests under `/api` to the backend on port 4000. For development, `npm run dev` starts both processes. Rebuild API code after editing TypeScript.

### Test a running local installation

```sh
npm run check
npx playwright install chromium
npm run check:ui
```

The account test creates two synthetic students and checks ownership on reads, updates, deletes, drafts and exports. The Chromium tests cover desktop and mobile signup, reminders, contacts, stage changes and saved drafts. Set `CHROMIUM_PATH` to reuse an existing browser. Use a disposable instance with open local registration and providers disabled. Tests create and delete their own records on successful completion.

## What students can use

| Area | How it works |
| --- | --- |
| Profile | Review imported skills, languages, education and experience before saving. PDF input is limited to 2 MiB and the first ten pages. Images need text transcription. |
| Discovery | On demand, check six employer boards on Ashby and Greenhouse. Public results are cached for up to 15 minutes. A partial failure is shown in the app. Add any other role manually. |
| Matching | Preferences, listing text and explicit pay or sponsorship wording inform a keyword score. Unknowns require confirmation. Review the original listing before applying. |
| Tracking | Each application belongs to one account. Edit dates, recruiter details and notes, or move cards between six stages. Export private all-day reminders as an ICS file. |
| Documents | Use editable templates for a CV, letter, email, LinkedIn message, follow-up or interview practice. Save versions per application, type and language. |
| Privacy | Sessions expire after seven days. Settings supports private JSON export and account deletion. Active subscriptions and pending checkouts need to end first. |

Applications are submitted on the employer's website. The app does not send recruiter messages or file applications automatically.

## Optional services

- [Email verification and password recovery](docs/email.md) use Resend. On a public hostname, password registration requires a working provider. Google sign-in is independent.
- [Google, Gmail, Outlook and Stripe](docs/integrations.md) are disabled without operator settings. Mail suggestions run only on request. The student reviews each proposed status change.
- Set both `OPENAI_API_KEY` and `OPENAI_MODEL` to enable opt-in drafting with the Responses API. The request sends selected profile fields and the job description with `store: false`. Use a model enabled for that API and review output for unsupported claims. Templates work without a key.
- Successful AI generations consume monthly UTC quotas of 5, 50 and 150 for Free, Pro and Premium. Stripe price IDs determine actual prices. New paid checkouts require AI to be enabled.

Read the [pilot and operations guide](docs/operations.md) before sharing an installation.
