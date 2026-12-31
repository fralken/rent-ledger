# rent-ledger

Read `docs/plan.md` before starting a phase and follow its decisions.

- The repository is public: no personal data in code, tests, docs or commit messages (see README).
  Never bypass the git hooks. Real bills and the spreadsheet in this folder are ignored by git.
- Code, comments and docs in English. Interface text in Italian.
- No calendar dates in the documentation.
- Money is integer cents. Dates are ISO strings (`YYYY-MM-DD`).
- Before calling a step done, run `npm run check`, then `npm run test:e2e`.
