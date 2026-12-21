# CareerOS · multi-user beta

The multi-user application lives in [saas/](saas/README.md). Start there for setup, verification and pilot instructions.

```sh
cd saas
cp .env.example .env
# Set a unique alphanumeric DB_PASSWORD in .env before starting.
docker compose up --build -d
```

Open [the local app](http://localhost:3000). Use a new database for this branch. No personal tracker exports or credentials are required.

## Original single-user preview

The files at the root remain available for local preview and have their own build. Keep that version behind owner-only access.

An internship tracker with a pipeline board, discovery tools, reminders, analytics, a contact directory and English and French application templates.

## Local preview

Use Node.js 24 with built-in SQLite. No package installation is required.

```sh
npm run build
npm run dev
```

Open http://127.0.0.1:3000. Rebuild and restart after changing files. The preview uses an in-memory database that resets on restart. The seed contains no application records. Personalize the example CV, project stories and dates in app.js and index.html before using the drafts.

## Deployment

The build produces a Worker in dist/server/index.js. Bind a D1 database as DB and apply 0000_tracker.sql. Put authentication in front of the entire application, including both API routes, before exposing it to a network. The write header alone does not authenticate users.

The hosted database, private page, credentials and scheduled inbox and calendar updates are separate from this code. Keep personal exports out of Git.


