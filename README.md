# rent-ledger

A web app for two people who manage a few rented properties: rent, utility bills, deposits,
reminders, end-of-tenancy settlements and a monthly summary for the owner.

- **No server.** A static app, installable on computers and phones.
- **Your data stays yours.** The database is one SQLite file in your own Google Drive.
- The interface is in Italian. Messages to tenants can be in Italian or English.

Status: properties, tenants, payments, income and deposits work. Bills are typed in by hand. See [docs/plan.md](docs/plan.md) for what comes next.

## Development

You need [nvm](https://github.com/nvm-sh/nvm).

```bash
nvm install        # Node version from .nvmrc
npm install        # also turns on the git hooks
npm run dev
```

| Command | What it does |
|---|---|
| `npm run check` | Private data check, lint, unit tests, type check and build |
| `npm run test:e2e` | Browser tests against a fake Google (first time: `npx playwright install chromium firefox`) |

Google access needs a one-time setup: [docs/google-setup.md](docs/google-setup.md).

## No personal data in this repository

The repository is public. Names, addresses, meter codes, real amounts, bills and spreadsheets
must never enter code, tests, documentation or commit messages.

- Git hooks and CI run `scripts/check-private-data.mjs`, which blocks bills, spreadsheets,
  databases, POD and PDR codes, IBANs, tax codes and e-mail addresses.
- `.private-terms` (ignored by git) lists names to block, one per line. CI does not have it,
  so create it on every computer you commit from.
- Commits must use your GitHub `noreply` address.
- Made-up codes for tests start with `IT999E` (POD) or `99` (PDR). Addresses use `example.com`.

## Deployment

Every push to `main` publishes to GitHub Pages. Once, in the repository settings, set
**Pages > Source** to **GitHub Actions**.
