# Contributing to JetRush

Thank you for helping improve JetRush. Please read the [Code of Conduct](CODE_OF_CONDUCT.md) first.

## Prerequisites

- **Node.js 22** and **npm 10**
- **Git**
- Optional: Python 3 with Pillow (brand/atlas asset scripts), Wrangler (Cloudflare D1 migrations), Google Chrome on Windows (`scripts/browser_smoke_test.js`)

## Setup

```bash
git clone https://github.com/Greenhawk5/JetRush.git
cd JetRush
npm install
npm run build
npm test
```

> **Note on fresh clones:** Seven tests in `tests/` verify locally archived rollback bundles stored under the git-ignored `dist/` directory. On a fresh clone without prior local release archives, those 7 checks fail by design; CI skips them with `--test-skip-pattern`. See [README.md — Testing & Quality](README.md#-testing--quality) for the exact CI command.

## Branches

Work on short-lived branches from `main`: `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `refactor/<topic>`, or `chore/<topic>`. Open a pull request into `main`.

## Coding conventions

- ES modules, 4-space indent, LF line endings (see `.editorconfig`).
- **Zero runtime dependencies** in the shipped client or Edge Worker bundle. Discuss before adding any dependency.
- `src/shared/SimulationCore.js` must stay deterministic and independent of cosmetics, rendering, and storage. Any change to simulation behaviour requires bumping `RULESET_VERSION` and adding parity tests.
- Anything that scores runs, awards coins, or changes cosmetic ownership must be enforced on the server and backed by D1 constraints, never trusted from the client.
- Keep player-facing strings in `src/client/i18n/translations.js` with both `en` and `fa` entries; use crisp vector/canvas rendering instead of emojis in game UI.
- Never commit secrets, `.env*` files, local databases, or files inside git-ignored folders (`docs/`, `dist/`).

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```text
feat: add new gameplay feature
fix: resolve collision issue
docs: update public documentation
refactor: improve internal architecture
perf: optimize rendering performance
test: add regression tests
chore: update development configuration
```

## Pull request requirements

- Describe what changed and why; link any related issue.
- `npm run build` and the full CI test command pass with zero failures.
- Add or update automated tests for behaviour changes.
- Update `CHANGELOG.md` (under *Unreleased*) when introducing user-visible changes.
- Do not change gameplay balance, physics, or assets in unrelated PRs.
- Keep generated `bundle.js` synchronized whenever source files affecting the Worker bundle change.

## Reporting bugs and requesting features

Use the GitHub issue forms in `.github/ISSUE_TEMPLATE/`. For bugs include version, browser/device, viewport, reproduction steps, and expected vs actual behaviour. For feature requests describe the motivation clearly. **Security issues: follow [SECURITY.md](SECURITY.md), never public issues.**
