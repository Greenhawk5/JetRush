# AGENTS & DEVELOPER GUIDE — JET RUSH

Welcome to **Jet Rush** — an independent, high-performance web reconstruction inspired by Jetpack Joyride, built for the Arvan Edge Games competition and deployed to ArvanCloud Edge Computing.

---

## 1. Architecture Overview

- **Engine Core**: Clean-room modular JavaScript architecture running on HTML5 Canvas 2D and Web Audio API with zero external runtime dependencies (`esbuild` dev-only build minifier). Compact standalone Edge Worker bundle (`1,302,995 B` / `1,272.46 KB`, `-21.45%` vs `v2.3.1`) serving a `6,596 B` HTML shell that streams `/assets/app.v2.4.0.bin` (`~GZB91:` gzip level 9 + template-safe `Base91`) plus immutable lazy `/assets/*` routes for the `31` OGG Vorbis audio assets, 28-region lossless WebP gameplay atlas, `256×944` Mythic Legacy WebP sprite atlas, brand logo/key-art, and Edge favicon/PWA icons.
- **Visual & Cosmetic Pipeline**: `SpriteManager` (lazy `ensureLegacyAtlas()` on demand), `RenderHelpers`, `CosmeticCatalog` (`2.4.0-c4`, `42` total items across 6 slots with `28` active & `14` retired items preserving historical ownership/loadout), unified data-driven attachment hierarchy `CosmeticRenderer` (`CHARACTER_ATTACHMENT_ANCHORS`, `JETPACK_ATTACHMENT_OFFSETS`, articulated limbs), `ShopScreen` (bilingual EN/FA RTL, visual-bounds card framing across all 42 cosmetics + 5 vehicles with `COMING SOON` / `به‌زودی` badges, `LEGACY` & `VEHICLES` tabs, `PromoOverlay`), Desktop & Portrait personal global leaderboard rank strip (`_renderPersonalRankStrip`), per-mode/per-difficulty All-Time personal best indicators (`jet_rush_mode_records_v1` in `Storage.js`, `Screens.js`), live debounced onboarding availability check, 6-theme offscreen-cached `ParallaxWorld`, cached floor glow sprites (`_ensureFloorGlowSprites`) & Menu gradient caches (`_getMenuGradients`), pooled trail VFX, and official Edge brand routes (`/favicon.ico`, PNG favicons, `/apple-touch-icon.png`, `/icon-192.png`, `/og-image.webp`, `/site.webmanifest`).
- **Gameplay Systems & Physics**: Discrete Euler fixed-step 60Hz loop decoupled from variable display refresh rates (`SimulationCore.js` — zero-allocation O(1) world-space Structure-of-Arrays TypedArray verifier with client-split lightweight `ReplayRecorder.js`, `RULESET_VERSION = '2.3.0-r1'`, strictly invariant across all cosmetics/weapon visuals), 4 isolated salted PRNG streams (`obstaclePrng`, `coinPrng`, `missilePrng`, `laserPrng`) separating Normal Mode (`mode: 'standard'`, fresh per-run CSPRNG seed with bounded `HANDOFF` wait for slow `/api/run/start`) from Daily Challenge (`mode: 'daily'`, deterministic UTC daily seed), centralized bidirectional `SpawnValidator.js`, modular concurrent Power-ups (`src/client/systems/powerups/`), modular interactive Vehicles (`src/client/systems/vehicles/` — active **Profit Bird** & **Mr. Cuddles**, `S.A.M.`, `Bad As Hog`, `Lil' Stomper` `COMING_SOON`), and `WeaponRegistry` (10 distinct jetpack weapon profiles).
- **Audio Engine**: Restored `v1.9.1` 31-asset OGG Vorbis Web Audio API engine (`AudioManager`, `MusicController`, `SoundRegistry`, `AudioSettings`, `AUDIO_ENGINE_ORIGIN = 'restored_v191_ogg'`) using 2-tier lazy `/assets/audio/*.ogg` loading (menu cues on unlock when unmuted; gameplay cues on `startRun()`; `0` fetches while muted) with procedural synth fallback.
- **NPC & Weapon Systems**: Pooled 40Hz machine-gun projectile simulation (`ProjectileManager`) with swept segment collision and floor-locked ground NPC finite state machine (`ScientistManager`, 5 appearance packs including Mythic Legacy Scientists).
- **Edge Deployment & Database**: ArvanCloud Edge Computing Worker (`bundle.js`, `1,272.46 KB`, validated under script + strict ESM scopes, top-level fail-safe `503`/`500` JSON boundary + `GET /api/health` + `GET /api/player/bootstrap` + `includeBootstrap` session hydration + single-batch `getLeaderboard` rank + read-first `ensurePlayer`/`getWallet`) backed by direct HTTPS Cloudflare D1 (`jetrushdb`, migrations `0001`–`0007`), atomic `player_wallets`, append-only `currency_ledger` (`refundRetiredItem()` transactional idempotent refund engine), `player_inventory`, `player_loadout`, `promo_codes`, and `promo_redemptions`.
- **Security & Integrity**: Web Cryptography HMAC-SHA256 signed `v3` run tokens and domain-separated `v2` expiring/revocable player tokens (`X-Player-Token`, `POST /api/player/session/revoke`, 128-bit `player_id`, zero `DEFAULT_SECRET` fallback in production, zero raw `playerId` exposure on public leaderboards, explicit `403 IDENTITY_MISMATCH` / `403 RUN_OWNERSHIP_MISMATCH` rejection), server-authoritative replay verification, atomic D1 purchase & promo redemption batches, and rate-limited Edge APIs.
- **Procedural Generation**: Atomic formation placement, continuous capsule clearance, swept-disc rotating obstacle protection, and bidirectional mutual hazard clearance.

---

## 2. Directory Structure

```
Arvan Cup/
├── .github/                          # Issue templates, PR template, and CI workflow
├── assets/
│   └── screenshots/                  # Verified public v2.4.0 showcase captures for README.md
├── migrations/                       # Cloudflare D1 (migrations/d1/) & legacy SQL migrations
├── scripts/                          # Build bundler (build.js), smoke/live QA & migration tools
├── src/
│   ├── client/                       # Browser HTML5 Canvas 2D engine, i18n RTL, UI & Web Audio
│   ├── server/                       # Edge worker routing, security, D1 access & AI challenges
│   ├── shared/                       # Shared simulation core, Base91 codec, catalog & defs
│   └── photo/                        # Official branding assets (logo, banner, icons)
├── tests/                            # Automated unit, integration, crypto, security & DB tests (190)
├── bundle.js                         # Compiled standalone ArvanCloud Edge Worker bundle (1,272.46 KB)
├── package.json                      # Node project manifest (`2.4.0`, `esbuild` & `pg` dev-only)
├── wrangler.jsonc                    # Cloudflare D1 migration configuration
└── AGENTS.md                         # This file
```

> Note: `docs/` and `dist/` are local-only git-ignored directories and are never included in public Git commits.

---

## 3. Development Commands

- `npm run build`: Compile, strictly syntax-validate (script + strict ESM), and package client engine and edge worker into `bundle.js`.
- `npm test`: Execute automated unit, integration, crypto, security identity-isolation (Tests A–J), personal rank & unique usernames, procedural RNG diversity, run-persistence & per-mode records (`v2.3.1`), `v2.4.0` bundle/stability/shop-retirement, visual, economy, promo, power-up, vehicle, spawn-validator, weapon, and database tests (`190` passing tests).
- `node scripts/browser_smoke_test.js`: Run headless Chrome browser smoke test with CDP console inspection.
- `node scripts/audit-retired-shop-refunds.js`: Audit remote D1 (`jetrushdb`) for ownership/loadouts matching retired items (read-only `--dry-run` default; opt-in `--execute --confirm-refund` transactional refund mode).
- `node scripts/verify-v2-4-0-live.js`: Run live production `v2.4.0` acceptance, bundle/asset compression, API burst stability (`0%` 5xx), Shop `2.4.0-c4` retired checks, security regressions, Chrome Desktop/Mobile lazy loading, and surgical QA cleanup against ArvanCloud Edge.
- `node scripts/verify-v2-3-1-live.js`: Run live production `v2.3.1` acceptance & security regression verification (8 gates: live SPA `2.3.1` syntax & zero secret leaks, unauthenticated `/api/player/records` `401`, new-account Normal/Pilot verified run & zero leakage into Daily, multi-mode independence, duplicate submission `409`, cross-account hijack `403` & tampered score rejection, `v2.2.1`/`v2.3.0` regressions, and live Incognito Chrome slow-start `+1,900 ms` E2E verification) against ArvanCloud Edge.
- `node scripts/verify-v2-3-0-live.js`: Run live production `v2.3.0` acceptance & `v2.2.1` security regression verification (10 gates: SPA syntax & secret scan, `DEFAULT_SECRET`/malformed `401`, public leaderboard zero raw `playerId`, unauthenticated `/api/leaderboard/rank` `401`, case-insensitive `name-availability`, `409 USERNAME_TAKEN` & 4-way concurrent race & forged `403`, token tampering & D1 session revocation, personal rank accuracy & wallet/shop/run isolation, Normal random seeds vs Daily UTC seed, and QA ID capture) against ArvanCloud Edge.
- `node scripts/verify-p0-security-live.js`: Run live production `v2.2.1` P0 security acceptance against ArvanCloud Edge.
- `node scripts/verify-phase10-live.js`: Run live production v2.2.0 E2E verification (unpacked SPA syntax & zero secret leaks, `2.2.0-c3` 42-item catalog with `char_legacy_scientist` in Crew, live anti-cheat `422`/`409`, 9+ guided Phase 10 runs up to `1,483` ticks, D1 wallet/ledger, leaderboard visibility, atomic purchase, idempotency, slot/ownership guards, and live Headless Chrome check) against ArvanCloud Edge.
- `node scripts/verify-phase9-live.js`: Run live production v2.1.0 E2E verification against ArvanCloud Edge.
- `node scripts/verify-phase8-1-live.js`: Run live production v2.0.1 E2E verification against ArvanCloud Edge.
- `node scripts/verify-phase8-live.js`: Run live production v2.0.0 REBORN E2E verification (verified runs, D1 wallet/ledger, atomic cosmetic purchase, idempotency, concurrency, loadout persistence) against ArvanCloud Edge.
- `node scripts/verify-v1-6-1.js`: Run live production Edge verification for v1.6.1 against ArvanCloud Edge.
- `node scripts/verify-v1-6-0.js`: Run live production Edge favicon/PWA/OG, API, and Headless Chrome E2E verification for v1.6.0 against ArvanCloud Edge.
- `node scripts/verify-v1-5-0.js`: Run production endpoint, wall-breach intro, weapon flight, and bilingual RTL Chrome verification for v1.5.0 against the live Arvan Edge deployment.
- `node scripts/verify-v1-4-0.js`: Run production endpoint and bilingual RTL browser verification for v1.4.0 against the live Arvan Edge deployment.
- `node scripts/verify-v1-3-0.js`: Run production endpoint and real browser verification for v1.3.0 against the live Arvan Edge deployment.
- `node scripts/verify-v1-2-2.js`: Run production endpoint and real browser verification for v1.2.2 against the live Arvan Edge deployment.
- `node scripts/verify-v1-2-1.js`: Run production endpoint verification for v1.2.1 against the live Arvan Edge deployment.
- `node scripts/verify-v1-2-0.js`: Run production endpoint verification for v1.2.0 against the live Arvan Edge deployment.
- `node scripts/verify-v1-1-0.js`: Run production endpoint verification for v1.1.0 against the live Arvan Edge deployment.
- `node scripts/verify-phase-b.js`: Run production endpoint verification for Phase B against the live Arvan Edge deployment.
- `node scripts/db-gateway.js`: Start the local/container Database Gateway microservice.
- `npm run deploy`: Deploy `bundle.js` to ArvanCloud Edge using the verified CLI workflow.

---

## 4. Edge Deployment Workflow

Deploy to ArvanCloud Edge Computing:

```powershell
powershell -Command "Start-Process arvan -ArgumentList 'ec','deploy','-f','bundle.js','jet-rush' -Wait"
```

The Arvan project ID is `jet-rush`.
Live URL: `https://jet-rush.alifaniani-w4asp.arvanedge.ir`
Active v2.4.0 release artifact: `dist/bundle.v2.4.0-release.js`
Baseline v2.3.1 rollback artifact: `dist/bundle.v2.3.1-release.js`
Baseline v2.3.0 rollback artifact: `dist/bundle.v2.3.0-release.js`
Baseline v2.2.1 rollback artifact: `dist/bundle.v2.2.1-release.js`
Baseline v2.2.0 rollback artifact: `dist/bundle.v2.2.0-release.js`
Baseline v2.1.0 rollback artifact: `dist/bundle.v2.1.0-release.js`
Baseline v2.0.1 rollback artifact: `dist/bundle.v2.0.1-release.js`
Baseline v2.0.0 rollback artifact: `dist/bundle.v2.0.0-release.js`
Baseline v1.9.1 rollback artifact: `dist/bundle.v1.9.1-release.js`
Baseline v1.9.0 rollback artifact: `dist/bundle.v1.9.0-release.js`
Baseline v1.8.1 release artifact: `dist/bundle.v1.8.1-release.js`
Baseline v1.8.0 release artifact: `dist/bundle.v1.8.0-release.js`
Baseline v1.7.0 release artifact: `dist/bundle.v1.7.0-release.js`
Baseline v1.6.1 release artifact: `dist/bundle.v1.6.1-release.js`
Baseline v1.6.0 release artifact: `dist/bundle.v1.6.0-release.js`
Baseline v1.5.0 release artifact: `dist/bundle.v1.5.0-release.js`
Baseline v1.4.0 release artifact: `dist/bundle.v1.4.0-release.js`
Baseline v1.3.0 release artifact: `dist/bundle.v1.3.0-release.js`
Baseline v1.2.2 release artifact: `dist/bundle.v1.2.2-release.js`
Baseline v1.2.1 release artifact: `dist/bundle.v1.2.1-release.js`
Baseline v1.2.0 release artifact: `dist/bundle.v1.2.0-baseline.js`
Baseline v1.1.0 release artifact: `dist/bundle.v1.1.0-release.js`
Baseline Phase B artifact: `dist/bundle.v1.2.0-phase-b.js`
Baseline v1.0.0 roll-back artifact: `dist/bundle.v1.0.0-baseline.js`
