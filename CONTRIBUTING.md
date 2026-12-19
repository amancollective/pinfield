# Contributing to Pinfield

Thanks for helping. Pinfield runs rank grid scans and turns them into reports agencies can send to clients. Changes that keep reports honest and scans cheap are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install: Pinfield uses only what comes with Node.

```bash
npm run dev     # the app at http://localhost:8080 (demo data until you add a key)
npm test        # run the tests
```

How it fits together:

| Path | What it does |
| --- | --- |
| `src/grid.js` | Works out the grid of points around a business. |
| `src/providers.js` | Asks a search provider (SerpApi, or the demo) for the map results at one point. |
| `src/match.js` | Finds the business in a list of results, by Google's place ID or its name. |
| `src/scan.js` | Runs a scan: every keyword at every point, a few at a time, with retries. |
| `src/store.js` | Keeps clients and scans as JSON files in the data folder. |
| `src/schedule.js` | Decides which clients are due a weekly or monthly scan. |
| `src/report.js` | Builds the client report page: map, grid, averages and changes. |
| `src/handler.js` | The HTTP routes: the admin API, reports and the sign-in check. |
| `site/` | The admin screens, and the documentation published on GitHub Pages. |
| `test/` | Tests using Node's built-in test runner. They never call a real provider. |

## Guidelines

- **No runtime dependencies.** Pinfield runs on Node alone so it is easy to host and audit.
- **Never call a paid API in tests.** Providers are passed in, so tests use fakes.
- **Reports must be honest.** A point where the business is not found shows as 20+, never as a guess.
- **Every value is escaped** before it goes into a report page.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [GNU Affero General Public Licence, version 3](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
