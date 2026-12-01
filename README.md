<div align="center">

<img src="src/photo/Github%20banner.png" alt="JetRush GitHub Banner" width="880" />

# JETRUSH

**A clean-room, server-verified HTML5 endless runner engineered for ArvanCloud Edge Computing & Cloudflare D1**

<p>
  <a href="https://jet-rush.alifaniani-w4asp.arvanedge.ir"><strong>Play Live on ArvanCloud Edge</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#overview">Overview</a>
  &nbsp;&middot;&nbsp;
  <a href="#showcase">Showcase</a>
  &nbsp;&middot;&nbsp;
  <a href="#features">Features</a>
  &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#getting-started">Getting Started</a>
  &nbsp;&middot;&nbsp;
  <a href="#deployment">Deployment</a>
  &nbsp;&middot;&nbsp;
  <a href="#security">Security</a>
  &nbsp;&middot;&nbsp;
  <a href="#license">License</a>
</p>

<p>
  <img src="https://img.shields.io/badge/Version-v2.4.0-00e5ff?style=for-the-badge" alt="Version v2.4.0" />
  <a href="https://github.com/Greenhawk5/JetRush/actions/workflows/ci.yml">
    <img src="https://github.com/Greenhawk5/JetRush/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
  </a>
  <img src="https://img.shields.io/badge/Runtime-ArvanCloud%20Edge-1a73e8?style=for-the-badge" alt="ArvanCloud Edge" />
  <img src="https://img.shields.io/badge/Database-Cloudflare%20D1-f38020?style=for-the-badge" alt="Cloudflare D1" />
  <img src="https://img.shields.io/badge/Dependencies-Zero%20Runtime%20Deps-10b981?style=for-the-badge" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/License-MIT-fbbf24?style=for-the-badge" alt="MIT License" />
</p>

</div>

---

## Overview

**JetRush** (`v2.4.0`) is an independent, clean-room arcade endless runner built with pure **HTML5 Canvas 2D** and **Web Audio API**, paired with deterministic server-side replay verification running on **ArvanCloud Edge Computing** and **Cloudflare D1**.

Every run executes on a fixed 60 Hz simulation (`RULESET_VERSION: 2.3.0-r1`) shared bit-for-bit between the browser engine and the server's zero-allocation Structure-of-Arrays (`SimulationCore.js`) verifier. Clients record compact initial-thrust + toggle-tick logs (`ReplayRecorder.js`), and the Edge Worker re-simulates each submitted run before awarding coins, persisting per-mode records, or updating the global leaderboard.

### v2.4.0 Release Highlights

- **Compact Streaming Bundle**: Standalone Edge Worker compiled to `bundle.js` (`~1.27 MB`), serving a lightweight `~6.6 KB` HTML entry shell that unpacks gzip level-9 + template-safe Base91 client code (`/assets/app.v2.4.0.bin`) alongside immutable lazy `/assets/*` audio and WebP sprite routes.
- **Hardened Edge API Stability**: Top-level fail-safe JSON error boundary, `/api/health` readiness endpoint, consolidated `/api/player/bootstrap` & session hydration, and read-first D1 queries eliminate cold-start bursts and silent HTML-on-error responses.
- **Catalog Rationalization (`2.4.0-c4`)**: Curated 28 active items across 6 cosmetic slots while preserving 14 retired items in legacy inventories/loadouts without breaking historical ownership.
- **Bilingual EN / FA RTL UI**: Seamless switching between English (LTR) and Persian (RTL) with persistent preferences, per-mode/per-difficulty All-Time bests, and a personal global leaderboard rank strip.

---

## Showcase

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/01-desktop-menu-en.png" alt="JetRush Desktop Main Menu (English LTR)" width="100%" />
      <br />
      <sub><strong>Desktop Main Menu (EN · LTR)</strong> — Live ranked strip, mode/difficulty selector, and personal bests</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/02-desktop-menu-fa.png" alt="JetRush Desktop Main Menu (Persian RTL)" width="100%" />
      <br />
      <sub><strong>Desktop Main Menu (FA · RTL)</strong> — Full Persian localization and mirrored RTL HUD typography</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/03-cosmetic-shop.png" alt="JetRush Cosmetic Shop and Hangar" width="100%" />
      <br />
      <sub><strong>Cosmetic Hangar (`2.4.0-c4`)</strong> — 6 equipment slots, promo code redemption, and live visual bounds framing</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/04-gameplay-action.png" alt="JetRush Sector 04 Active Gameplay" width="100%" />
      <br />
      <sub><strong>Active Gameplay</strong> — Multi-parallax sectors, jetpack gunfire, ground NPCs, collectibles, and hazards</sub>
    </td>
  </tr>
</table>

<div align="center">
  <img src="assets/screenshots/05-mobile-portrait.png" alt="JetRush Responsive Mobile Portrait Menu" width="320" />
  <br />
  <sub><strong>Responsive Portrait Mode (`390×844`)</strong> — Dedicated touch-friendly layout with bottom action dock and global rank strip</sub>
</div>

---

## Features

### Gameplay & Deterministic Physics

- **Fixed-Step 60 Hz Simulation**: Frame-rate-independent Euler kinematics with continuous capsule collision, swept-disc rotating zapper protection, and bidirectional clearance guarantees (`SpawnValidator.js`).
- **4 Isolated Salted PRNG Streams**: Independent seeded streams for obstacles, coins, missiles, and lasers (`obstaclePrng`, `coinPrng`, `missilePrng`, `laserPrng`) — cosmetic skins and weapon visuals never alter RNG state or hitboxes.
- **3 Difficulty Presets**:
  | Mode | Subtitle | Velocity Ramp | Obstacle Gap | Missile Start / Warning | Laser Start |
  | :--- | :--- | :--- | :--- | :--- | :--- |
  | `cadet` | Relaxed Flight | `175 → 590 px/s` | `560 – 860 px` | `750 m` / `1.85 s` | `1,750 m` |
  | `pilot` | Balanced Standard | `205 → 730 px/s` | `430 – 720 px` | `500 m` / `1.40 s` | `1,150 m` |
  | `ace` | High Velocity | `245 → 880 px/s` | `310 – 550 px` | `320 m` / `0.95 s` | `720 m` |
- **Power-Ups**: `Coin Magnet` (`8s`), `Energy Shield` (`12s` / absorbs 1 lethal hit + `0.75s` post-shatter grace), `Coin Rush` (`8s` / `2×` coins), and `Time Dilation` (`7s` / `0.55×` world hazard speed).
- **Interactive Vehicles**: Active **Profit Bird** (tap-to-flap + Golden Trail coin showers, `15s` max duration) and **Mr. Cuddles** (hold-to-dive flame breath + sine-wave glide, `18s` max duration), plus `S.A.M.`, `Bad As Hog`, and `Lil' Stomper` preview entries marked `COMING_SOON`.

### Controls

- **Desktop**: Hold `Space`, `ArrowUp`, or `Left Mouse Button` to thrust (tap to flap on Profit Bird; hold to dive/breathe fire on Mr. Cuddles). Press `P` or `Escape` to pause.
- **Touch / Mobile**: Hold anywhere on the viewport to fly or dive; tap cleanly for Profit Bird flap impulses.

### Edge Economy, Security & Localization

- **Server-Authoritative Replay Verification**: Server re-runs every submitted flight through `SimulationCore.js` using HMAC-SHA256 signed `v3` run tokens and domain-separated, revocable `v2` player identity tokens (`X-Player-Token`).
- **Identity Isolation & Unique Names**: 128-bit opaque `player_id` accounts, case-insensitive unique display names (`409 USERNAME_TAKEN`), strict `403 IDENTITY_MISMATCH` / `403 RUN_OWNERSHIP_MISMATCH` guards, and zero raw `playerId` exposure on public leaderboards.
- **Daily Challenge & Personal Records**: Fresh CSPRNG seeds per Normal run vs. deterministic UTC Daily Challenge generated via **ArvanCloud AI Gateway** with validated procedural fallback; per-mode and per-difficulty All-Time best records (`jet_rush_mode_records_v1` synced to D1).
- **Atomic Shop & Promo Engine**: 6 loadout slots (`character_skin`, `jetpack_skin`, `trail_effect`, `environment_theme`, `npc_pack`, `victory_effect`), 10 distinct jetpack visual weapon profiles (`WeaponRegistry.js`), append-only `currency_ledger`, and HMAC-peppered promo code redemption.
- **Two-Tier Lazy Web Audio**: 31 OGG Vorbis cues loaded lazily on user unlock and `startRun()` (`0` audio fetches while muted), with seamless procedural Web Audio fallback.

---

## Architecture

JetRush couples a lightweight static canvas runtime with a stateless ArvanCloud Edge Worker backed by Cloudflare D1 over encrypted HTTPS SQL batches and ArvanCloud AI Gateway for daily seed synthesis.

```mermaid
sequenceDiagram
    autonumber
    actor Player as Browser Client (Canvas 2D)
    participant Edge as ArvanCloud Edge Worker
    participant Sim as SimulationCore (60 Hz Verifier)
    participant D1 as Cloudflare D1 (jetrushdb)
    participant AI as ArvanCloud AI Gateway

    Player->>Edge: GET / & /assets/app.v2.4.0.bin
    Edge-->>Player: Compressed Gzip+Base91 App Shell
    Player->>Edge: POST /api/player/session?includeBootstrap=1
    Edge->>D1: Batch (ensure/load wallet, loadout, inventory, records, rank)
    D1-->>Edge: Player Bootstrap State
    Edge-->>Player: X-Player-Token (v2 HMAC) + Bootstrap JSON

    Player->>Edge: POST /api/run/start (mode, difficulty)
    alt mode == daily
        Edge->>AI: Request/Load Daily Challenge Parameters (with fallback)
        AI-->>Edge: Validated Daily Seed & Modifiers
    end
    Edge-->>Player: Signed Run Token (v3 HMAC, CSPRNG/Daily Seed)

    Note over Player: Fixed 60 Hz run records initialThrust + toggle ticks
    Player->>Edge: POST /api/verify-run (runToken, replay)
    Edge->>Sim: Deterministic Re-Simulation (SoA TypedArrays)
    Sim-->>Edge: Verified Distance, Coins & Ruleset Hash
    Edge->>D1: Atomic Commit (run record, wallet credit, ledger, leaderboard)
    D1-->>Edge: Updated Wallet & Global Rank
    Edge-->>Player: 200 Verified Result + Rank Strip Update
```

### Edge API Surface

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Worker readiness & D1/signing health status |
| `/api/player/session` | `POST` | Issue/refresh signed `v2` player session token (with optional bootstrap hydration) |
| `/api/player/session/revoke` | `POST` | Revoke active `v2` session token in D1 |
| `/api/player/name-availability` | `GET` | Case-insensitive live username availability check |
| `/api/player/profile` | `GET` / `POST` | Inspect or update unique display name |
| `/api/player/bootstrap` | `GET` | Consolidated wallet, loadout, inventory & record snapshot |
| `/api/player/records` · `/api/player/runs` | `GET` | Per-mode/per-difficulty All-Time personal bests & run history |
| `/api/run/start` | `POST` | Issue signed `v3` run token with authoritative seed & mode |
| `/api/verify-run` | `POST` | Re-simulate replay log on Edge and atomically award verified coins & records |
| `/api/daily-challenge` | `GET` | Active UTC Daily Challenge config, seed metadata & leaderboard routes |
| `/api/leaderboard` · `/api/leaderboard/rank` | `GET` | Top public leaderboard & authenticated global personal rank |
| `/api/shop/catalog` · `/api/shop/purchase` | `GET` / `POST` | Catalog `2.4.0-c4` query & idempotent atomic cosmetic purchase |
| `/api/player/wallet` · `inventory` · `loadout` | `GET` / `POST` | Authoritative balance, owned items & active cosmetic equipment |
| `/api/promo/redeem` · `/api/admin/promo/create` | `POST` | Constant-time HMAC-peppered promo redemption & admin code creation |

---

## Tech Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Rendering & UI** | ![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white) ![Canvas 2D](https://img.shields.io/badge/Canvas_2D-0284C7?style=flat-square&logo=mdnwebdocs&logoColor=white) | Offscreen parallax caches, pooled trails, bilingual EN/FA RTL overlays |
| **Audio** | ![Web Audio API](https://img.shields.io/badge/Web_Audio_API-6366F1?style=flat-square&logo=mdnwebdocs&logoColor=white) ![OGG Vorbis](https://img.shields.io/badge/OGG_Vorbis-0F766E?style=flat-square) | Two-tier lazy `/assets/audio/*.ogg` streaming + procedural synth fallback |
| **Simulation & Logic** | ![JavaScript ES2022](https://img.shields.io/badge/JavaScript_ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=black) | Shared ES modules (`type: "module"`), SoA verifier, catalog, power-ups & vehicles |
| **Edge Runtime** | ![ArvanCloud Edge Computing](https://img.shields.io/badge/ArvanCloud_Edge_Computing-009688?style=flat-square) | Single-file bundled worker (`bundle.js`) with Base91 + gzip payload delivery |
| **Database** | ![Cloudflare D1](https://img.shields.io/badge/Cloudflare_D1-F38020?style=flat-square&logo=cloudflare&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white) | `jetrushdb` over direct HTTPS SQL batch API with `wrangler` migrations `0001`–`0007` |
| **Daily AI Content** | ![ArvanCloud AI Gateway](https://img.shields.io/badge/ArvanCloud_AI_Gateway-0D9488?style=flat-square) | Schema-validated Daily Challenge seed/modifiers with deterministic fallback |
| **Build Tool** | ![esbuild](https://img.shields.io/badge/esbuild-FFCF00?style=flat-square&logo=esbuild&logoColor=black) | Dev-only minification (`^0.28.2`), AST validation, and HTML/asset packaging |
| **Testing** | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Chrome CDP](https://img.shields.io/badge/Chrome_CDP-4285F4?style=flat-square&logo=googlechrome&logoColor=white) | Built-in `node:test` runner (zero test-framework bloat) + headless browser smoke checks |
| **CI / Automation** | ![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white) | Automated build, test verification, and production dependency audit on push & PR |

---

## Project Structure

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/             # Bug report & feature request forms
│   ├── workflows/ci.yml            # GitHub Actions build + test pipeline
│   └── PULL_REQUEST_TEMPLATE.md
├── assets/
│   └── screenshots/                # Official v2.4.0 README showcase captures
├── migrations/
│   ├── 001_initial_schema.sql      # Legacy PostgreSQL schema reference
│   └── d1/                         # Cloudflare D1 SQL migrations (0001–0007)
├── scripts/
│   ├── build.js                    # Single-bundle compiler, compressor & verifier
│   ├── browser_smoke_test.js       # Headless Chrome CDP console/render check
│   ├── generate-original-assets.py # Procedural WebP atlas & brand asset builder
│   ├── audit-retired-shop-refunds.js
│   ├── db-gateway.js               # Optional local HTTP-to-PostgreSQL bridge
│   ├── migrate.js
│   └── verify-*-live.js            # Production & stage acceptance verification suites
├── src/
│   ├── client/
│   │   ├── assets/                 # Inlined lossless WebP gameplay & legacy atlases
│   │   ├── audio/                  # Web Audio engine, MusicController & 31 OGG cues
│   │   ├── config/                 # Physics constants, difficulty presets & coin patterns
│   │   ├── engine/                 # GameSession, SpawnDirector, Collision, Sprites, Storage
│   │   ├── entities/               # Player, Coin, Zapper, Missile, Laser, ParallaxWorld
│   │   ├── i18n/                   # English/Persian translations, formatters & RTL helpers
│   │   ├── systems/                # Power-ups, interactive vehicles & WeaponRegistry
│   │   ├── ui/                     # Screens, ShopScreen, Onboarding & Promo overlays
│   │   └── game.js                 # Client entry point & render loop
│   ├── photo/                      # Official brand logos, banners, OG image & favicons
│   ├── server/
│   │   ├── challenges/             # AI Gateway daily generator, validator & fallback
│   │   ├── database/               # Cloudflare D1 HTTP client, config & repository
│   │   ├── economy/                # Wallet, ledger & HMAC-peppered promo repository
│   │   ├── brandAssets.js          # Compiled Base64 brand, icon & audio routes
│   │   ├── security.js             # HMAC-SHA256 run/player tokens & identity guards
│   │   └── worker.js               # ArvanCloud Edge Worker router & API handlers
│   └── shared/                     # SimulationCore, ReplayRecorder, CosmeticCatalog, Base91
├── tests/                          # Unit, security, crypto, D1 & regression suites
├── AGENTS.md                       # Developer & release command reference
├── CHANGELOG.md                    # Keep a Changelog history up to v2.4.0
├── CONTRIBUTING.md                 # Contribution guidelines & local verification rules
├── LICENSE                         # MIT License (Copyright (c) 2026 Ali Faniani)
├── SECURITY.md                     # Supported versions & vulnerability disclosure policy
├── SUPPORT.md                      # Support channels & troubleshooting links
├── package.json                    # Project manifest (zero runtime dependencies)
├── bundle.js                       # Compiled standalone Edge Worker output
└── wrangler.jsonc                  # Cloudflare D1 binding & migration config
```

---

## Getting Started

### Prerequisites

- **Node.js `20+`** (CI runs on Node `22`) and `npm`
- **Python 3 + Pillow** *(optional, only if regenerating sprite atlases via `scripts/generate-original-assets.py`)*
- **Headless Chrome / Chromium** *(optional, for `scripts/browser_smoke_test.js`)*

### Quick Local Build

```bash
# 1. Clone the repository
git clone https://github.com/Greenhawk5/JetRush.git
cd JetRush

# 2. Install dev-only dependencies (esbuild & pg)
npm install

# 3. Compile client assets, HTML shell, and standalone Edge Worker bundle.js
npm run build
```

`npm run build` outputs:
- `bundle.js` — Standalone ArvanCloud Edge Worker bundle (script + strict ESM verified)
- `dist/index.html` *(git-ignored)* — Self-contained local browser client for offline preview

---

## Configuration & Environment Variables

Production secrets must be injected through the Edge runtime environment and **never** committed to source control:

| Variable | Required In Prod | Description |
| :--- | :--- | :--- |
| `ARVAN_EDGE_SECRET` | **Yes** | Primary HMAC-SHA256 signing secret for `v3` run tokens and `v2` player session tokens |
| `ARVAN_EDGE_SECRET_V2` | Optional | Secondary key ID (`v2`) for zero-downtime key rotation |
| `CF_ACCOUNT_ID` | **Yes** | Cloudflare account ID hosting the D1 database |
| `CF_DATABASE_ID` | **Yes** | Target Cloudflare D1 database UUID (`jetrushdb` in `wrangler.jsonc`) |
| `CF_D1_API_TOKEN` | **Yes** | Scoped Cloudflare API token with D1 query permissions |
| `PROMO_CODE_PEPPER` | **Yes** *(for promos)* | Dedicated HMAC pepper for hashing promo codes prior to D1 lookup |
| `PROMO_ADMIN_SECRET` | **Yes** *(for promo creation)* | Authorization secret required by `/api/admin/promo/create` |
| `ARVAN_AI_API_KEY` | Optional | API key for ArvanCloud AI Gateway Daily Challenge generation |
| `ARVAN_AI_GATEWAY_URL` | Optional | Custom OpenAI-compatible AI Gateway endpoint override |
| `ARVAN_AI_MODEL` | Optional | Model identifier override for daily challenge generation |

---

## Testing & Verification

```bash
# Run the complete local test suite (includes archive tests when local baselines exist)
npm test

# Run the exact fresh-clone CI test suite (skips local-only dist/ archive baseline checks)
node --test --test-skip-pattern="(preserves v1\.6\.1 rollback|preserves v1\.7\.0 rollback|rollback bundles preserved|preserved v1\.9\.1 rollback|Phase 8\.1 A|release baseline|baseline preserved)" tests/*.test.js

# Run headless Chrome console & boot verification
node scripts/browser_smoke_test.js
```

For production Edge regression gates, dedicated scripts under `scripts/verify-*-live.js` validate live health, identity isolation, run verification, shop atomicity, and bundle compression.

---

## Deployment

JetRush deploys as a single compiled Edge Worker (`bundle.js`) paired with remote Cloudflare D1 migrations:

```bash
# 1. Apply remote Cloudflare D1 schema migrations (0001 through 0007)
npx wrangler d1 migrations apply jetrushdb --remote

# 2. Configure Edge secrets in ArvanCloud Edge Computing:
#    ARVAN_EDGE_SECRET, CF_ACCOUNT_ID, CF_DATABASE_ID, CF_D1_API_TOKEN, PROMO_CODE_PEPPER

# 3. Build and validate bundle.js
npm run build && npm test

# 4. Deploy bundle.js to ArvanCloud Edge Computing
npm run deploy
```

> **Note:** `scripts/audit-retired-shop-refunds.js` defaults to read-only `--dry-run` mode so operators can inspect legacy D1 inventories safely before running any opt-in transactional refund (`--execute --confirm-refund`).

---

## Security

JetRush enforces strict player identity isolation (`128-bit player_id` + HMAC-signed `X-Player-Token`), production secret validation (refusing fallback secrets when production bindings are active), case-insensitive username uniqueness, and server re-simulation of every submitted replay before persistence.

Please report security vulnerabilities responsibly as described in [SECURITY.md](SECURITY.md).

---

## Versioning & Documentation

- Release history: [CHANGELOG.md](CHANGELOG.md)
- Contributing guidelines & coding standards: [CONTRIBUTING.md](CONTRIBUTING.md)
- Developer reference & commands: [AGENTS.md](AGENTS.md)
- Support & troubleshooting: [SUPPORT.md](SUPPORT.md)
- Community standards: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

---

## License

Licensed under the **MIT License** — see [LICENSE](LICENSE) for full text (`Copyright (c) 2026 Ali Faniani`).

---

## Credits & Disclaimer

- Created & maintained by **Ali Faniani** (`Greenhawk5`) for the **Arvan Edge Games** competition.
- **Disclaimer**: *JetRush* is an independent, clean-room arcade web reconstruction inspired by classic jetpack runner mechanics. It is not affiliated with, endorsed by, or associated with Halfbrick Studios or *Jetpack Joyride*. All game code, physics re-simulation, Edge infrastructure, and visual/UI layers are independently engineered.
