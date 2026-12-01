# Changelog

All notable changes to **Jet Rush** are documented in this file.

The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **About version history before 2.0.0:** Versions `1.0.0` – `1.9.1` were developed before structured Git commits were established in this repository. Accordingly, `2.0.0` onward correspond directly to recorded Git commits in repository history, while pre-`2.0.0` entries below summarize the verified surviving milestones without inventing commit dates or exposing private development notes.

## [2.4.0] - 2026-12-01

First Official Stable Release — Production Stability, Bundle & Transfer Optimization, Backend/D1 Hardening, and Shop Rationalization (`CATALOG_VERSION = '2.4.0-c4'`, `RULESET_VERSION = '2.3.0-r1'`).

### Added
- **Health & Bootstrap Endpoints (`src/server/worker.js`, `src/server/database.js`, `src/server/database/D1Repository.js`)**: Zero-DB `GET /api/health` readiness endpoint returning release/catalog/ruleset versions; single-roundtrip `GET /api/player/bootstrap` (5-statement read-only D1 batch); and optional `includeBootstrap: true` hydration on `POST /api/player/session`.
- **Safe Retired-Item Refund Engine (`src/server/economy/EconomyRepository.js`, `scripts/audit-retired-shop-refunds.js`)**: Transactional, idempotent D1 batch refund method (`refundRetiredItem()` using `tx_type = 'REFUND'`, ledger-verified `ITEM_PURCHASE` spend lookup, inventory cleanup, and loadout slot reset) plus read-only/opt-in remote D1 audit script (`0` owners and `0` equipped matches verified against `jetrushdb`).
- **Build-Time Minification & Base91 Codec (`scripts/build.js`, `src/shared/Base91.js`, `src/shared/ReplayRecorder.js`)**: Template-safe printable-ASCII 91-character binary encoder/decoder, dev-only `esbuild` minification (`package.json`), and split lightweight client `ReplayRecorder` decoupled from server-only simulation helpers.
- **Automated Regression Suite (`tests/v240_stability_bundle_shop_retirement.test.js`)**: Expanded automated test coverage to **`190` local tests** (`183` CI fresh-clone tests skipping local archive checks).

### Improved
- **Bundle & Initial Transfer Optimization (`scripts/build.js`, `src/server/worker.js`, `scripts/optimize-brand-assets.py`)**: Reduced `bundle.js` by **21.45%** (`1,658,719 B` → **`1,302,995 B`** / `1,272.46 KB`), served a compact **`6,596 B`** (`6.44 KB`) HTML shell booting compressed `/assets/app.v2.4.0.bin` (`120,752 B` gzipped) via `DecompressionStream`, served static assets on immutable `/assets/*` routes (`Cache-Control: public, max-age=31536000, immutable`), and optimized brand WebP/PNG/ICO assets (`-80.8%` Chrome initial transfer).
- **2-Tier Lazy Asset Loading (`AudioManager.js`, `AudioAssets.js`, `SpriteManager.js`, `GameSession.js`)**: Deferred `31` OGG Vorbis audio assets to on-demand `/assets/audio/*.ogg` fetches (6 Menu cues on unlock when unmuted; 25 Gameplay cues on `startRun()`; `0` fetches while muted), deferred `legacyAtlas` WebP (`22,622 B`) until Shop open or Legacy item equip, and eliminated eager `favicon32` canvas image decoding.
- **Canvas 2D Per-Frame Caching (`GameSession.js`, `Screens.js`)**: Cached offscreen floor thruster/zapper/laser glow sprites (`_ensureFloorGlowSprites()`) and static Menu background/header gradients (`Screens._getMenuGradients()`).
- **D1 Efficiency & Menu Boot Consolidation (`DatabaseConfig.js`, `D1Repository.js`, `EconomyRepository.js`, `GameSession.js`)**: Tuned D1 defaults (`timeoutMs: 3200`, `maxRetries: 1`, `retryBaseDelayMs: 120`), switched `ensurePlayer()` and `getWallet()` to read-first queries (`0` D1 writes for returning players), batched requester rank inside `getLeaderboard()`, cut returning-player menu boot from `8` calls to **`3`**, added in-flight deduplication (`_runDeduplicated`) and bounded backoff retries (`_fetchWithRetry`, max `2` retries on `5xx`/network only).

### Fixed
- **Audio Startup Cooldown Bug (`src/client/audio/AudioManager.js`)**: Replaced `_lastTriggerMs.get(cueId) || 0` with an explicit `undefined` check so first-ever playback of cooldown-gated cues (such as `jetpack_start`) is never dropped when `performance.now()` is below `cue.cooldownMs`.
- **Top-Level Worker Fail-Safe Error Boundary (`src/server/worker.js`)**: Caught unhandled worker/D1 failures to return structured JSON (`503 PERSISTENCE_UNAVAILABLE` or `500 INTERNAL_ERROR`) with `X-Correlation-Id` instead of raw V8 isolate HTTP `500`s.
- **Honest Offline Daily Mission UX (`GameSession.js`, `Screens.js`, `translations.js`)**: Removed fake `LOCAL PRACTICE SECTOR` daily fallback generation on HTTP failure, displaying a retryable `DAILY MISSION UNAVAILABLE` / `مأموریت روزانه در دسترس نیست` mission card instead.

### Changed
- **Shop Rationalization (`src/shared/CosmeticCatalog.js`, `ShopScreen.js`, `CATALOG_VERSION = '2.4.0-c4'`)**: Retired `14` verified zero-owner items (`available: false`, `retired: true`, `featured: false`) while preserving all `42` catalog entries (`28` active purchasable items) and `OWNED` tab equip/unequip compatibility for historical owners; rejected retired item purchases with `409 ITEM_UNAVAILABLE` (`retired: true`).

## [2.3.1] - 2026-11-27

P0 Production Hotfix: Run Persistence Under Slow Edge Starts, Onboarding Session Self-Healing, and Per-Mode All-Time Personal Records (`RULESET_VERSION = '2.3.0-r1'`).

### Fixed
- **Incident A — Normal Mode Runs Degrading to Practice Under Edge Latency & Rapid-Replay State Clobbering (`GameSession.js`, `Screens.js`, `translations.js`, `worker.js`, `D1Repository.js`)**: Held `SessionState.INTRO` transition smoothly at `HANDOFF` (browser-only / test-opt-in, `8s` `/api/run/start` timeout, `16.5s` hold deadline) with a `Syncing` pill so authoritative `serverSeed` and signed `run.token` attach across `0–5,000 ms` delays prior to `_simTick = 0`; failed closed to `SessionState.MENU` with an explicit bilingual recoverable error modal (`RETRY`/`CLOSE`) on permanent start failure instead of silently downgrading to unrewarded Practice; guarded `verifyRunOnEdge()` by `_runRequestSeq` so late Run 1 responses never overwrite Run 2 `coinsCollected`/`distanceMeters` (preventing `422 SCORE_MISMATCH`); restricted `GAMEOVER` quick-restart to explicit keyboard Space or `PLAY AGAIN`; added unauthenticated `409` fallback and ghost duplicate display-name protection; eliminated extra sequential D1 profile lookups in `/api/verify-run`; collapsed `generateGameHTML()` hydration into a single pass.
- **Incident B — Shared All-Time Records Across Modes & Difficulties (`Storage.js`, `GameSession.js`, `Screens.js`, `translations.js`, `D1Repository.js`, `database.js`)**: Separated lifetime personal bests per canonical `(mode, difficulty)` (`standard` vs `daily` × `cadet`, `pilot`, `ace`) across D1, Edge APIs, `localStorage` (`jet_rush_mode_records_v1`), Main Menu, HUD, and Game Over in both EN LTR and FA RTL, while clearing local records whenever player identity resets.

### Added
- **Non-Destructive D1 Migration `0007_v231_per_mode_records.sql`**: Adds `player_mode_records (player_id, mode, difficulty)` and backfills strictly from recorded `verified_runs` rows (`0` synthetic records created).
- **Authenticated Records Endpoint (`GET /api/player/records`, `worker.js`)**: Returns the authenticated player's per-mode & per-difficulty All-Time personal records (`401` when unauthenticated), alongside `mode` and `modeRecords` fields on `/api/verify-run` responses.
- **Verification & Compaction (`tests/v231_run_persistence_and_mode_records.test.js`, `scripts/verify-v2-3-1-live.js`, `scripts/build.js`)**: Expanded automated suite to **`181` passing tests**, completed independent live Phases 1–8 production audit (wall-clock `0–5,000 ms` + `PERMANENT_503` delay matrix, Incognito Chrome Normal `+3,000 ms` delay + Daily E2E, `6/6` mode×difficulty matrix, D1 ledger/record reconciliation, and security/ghost-name regressions), and extended `/*~PACK2*/` compaction (`bundle.js` = `1,619.84 KB`).

## [2.3.0] - 2026-11-27

Personal Global Leaderboard Rank, Case-Insensitive Unique Display Names, and Procedural Run Diversity (`RULESET_VERSION = '2.3.0-r1'`).

### Added
- **Personal Global & Scope Leaderboard Rank (`GET /api/leaderboard/rank`, `src/client/ui/Screens.js`)**: Authenticated endpoint returning exact `{ ranked, rank, totalPlayers, entry }` using deterministic 4-tier tie-breaking (`best_distance DESC`, `duration_ms ASC`, `achieved_at ASC`, `player_id ASC`), paired with a bilingual EN/FA RTL `_renderPersonalRankStrip()` on Desktop and Mobile Portrait start screens (keeping Top 5 rows untouched and public endpoints free of raw `player_id`s).
- **Case-Insensitive Unique Display Names (`GET /api/player/name-availability`, `OnboardingOverlay.js`, `database.js`, `D1Repository.js`)**: Added `normalizeDisplayNameKey()`, debounced (`280ms`) live availability checks (`AVAILABLE`, `OWN_NAME`, `TAKEN`, `INVALID`), strict `409 USERNAME_TAKEN` enforcement on explicit-name account creation and profile renames, self-case rename support, and header callsign conflict feedback.
- **Non-Destructive D1 Migration `0006_v230_unique_usernames.sql`**: Adds `display_name_normalized` and `name_conflict_legacy`, backfills normalized keys for 100% of existing players without deleting, merging, or silently renaming any account, marks secondary historical duplicate rows with `name_conflict_legacy = 1`, and creates partial `UNIQUE` index `idx_players_display_name_normalized_unique`.
- **Normal Mode vs. Daily Challenge RNG Separation & 4-Stream Diversity (`GameSession.js`, `SpawnDirector.js`, `SimulationCore.js`, `worker.js`)**: Separates `mode: 'standard'` (fresh CSPRNG seed per run) from `mode: 'daily'` (shared UTC daily seed), isolates obstacle, coin, missile, and laser PRNG streams (`0x4F425354`, `0x434F494E`, `0x4D495353`, `0x4C415352`), and adds pacing/spacing jitter plus anti-repetition selection with 100% bit-for-bit client/server parity (`RULESET_VERSION = '2.3.0-r1'`).
- **Tests & Live QA (`tests/leaderboard_and_usernames.test.js`, `tests/procedural_randomness_diversity.test.js`, `scripts/verify-v2-3-0-live.js`)**: Expanded suite to **172 tests** (including 10-gate live Edge acceptance + concurrent registration race + `v2.2.1` security regression).

### Security
- Preserved 100% of `v2.2.1` identity isolation: `GET /api/leaderboard/rank` requires `authenticatePlayerRequest(..., { required: true })` (`401` unauthenticated, `403 IDENTITY_MISMATCH` on forged `playerId`), `GET /api/player/name-availability` never exposes owner `player_id`s, and `tests/security_identity_isolation.test.js` (Tests A–J) verifies strict isolation across wallets, inventory, loadouts, and runs alongside `409 USERNAME_TAKEN` duplicate-name protection.

## [2.2.1] - 2026-11-26

P0 Security Hotfix: Identity Isolation, Account Impersonation Prevention & Cryptographic Session Hardening.

### Security
- **Closed Live `DEFAULT_SECRET` Token-Forgery Account Takeover (`src/server/security.js`)**: Unified Edge secret resolution via `resolveEdgeEnvVar()` (supporting ArvanCloud encrypted-JSON bindings) and prevented production environments (where Edge secrets are configured) from ever falling back to the public repository `DEFAULT_SECRET`.
- **Hardened `X-Player-Token` v2 (`src/server/security.js`, `migrations/d1/0005_v221_identity_security.sql`)**: Introduced domain-separated HMAC-SHA256 signing (`player_auth_v2`), 90-day `expiresAt`, unique 96-bit `jti`, D1-persisted `session_version` / `token_revoked_before`, 128-bit CSPRNG `player_id` generation (`p_<32 hex>`), and authenticated `POST /api/player/session/revoke` (with optional rotation).
- **Strict API Authorization & Identity Isolation (`src/server/worker.js`)**: Centralized `authenticatePlayerRequest()` across all routes — explicitly rejecting forged/mismatched `playerId`/`player_id` claims (`403 IDENTITY_MISMATCH`), cross-account run-token hijacking (`403 RUN_OWNERSHIP_MISMATCH`), and invalid/tampered/expired/revoked tokens (`401`, eliminating all silent fallbacks and silent session creation on bad credentials).
- **Eliminated Public Internal `playerId` Exposure (`src/server/database/D1Repository.js`, `src/server/database.js`, `src/client/ui/Screens.js`)**: Removed raw `playerId` from all public `/api/leaderboard` and `/api/daily-challenge/leaderboard` entries, replacing it with server-computed `isSelf`.
- **Client `401` Session Recovery & Display Name Preservation (`src/client/systems/GameSession.js`, `src/client/engine/Storage.js`, `src/server/worker.js`)**: Cleared invalidated local credentials cleanly on `401` without leaking cached wallet/loadout state, and preserved existing `players.display_name` when `playerName` is omitted on `/api/verify-run`.

### Added
- **Additive D1 Migration `0005_v221_identity_security.sql`**: Adds `session_version`, `token_revoked_before`, and non-unique case-insensitive `idx_players_display_name_nocase` with zero data loss.
- **Mandatory Security & Live Verification Suites**: `tests/security_identity_isolation.test.js` (Tests A–J, bringing the automated suite to **165 tests**) and `scripts/verify-p0-security-live.js` (9-gate live production 2-account acceptance).
- **Bundle Compaction**: Added 2-tier lossless `/*~PACK2*/` dictionary compaction (`scripts/build.js`, `src/server/worker.js`), keeping `bundle.js` at **`1,605.03 KB`** (`< 1,620 KB`).

## [2.2.0] - 2026-11-26

Phase 10: Gameplay Stabilization, Spawn Intelligence, Concurrent Power-Ups, Vehicle Refinement & Edge V8 Optimization (`2.2.0-r1`, `2.2.0-c3`).

### Added
- **Centralized Bidirectional `SpawnValidator`** (`src/client/systems/SpawnValidator.js`): Single geometric clearance authority validating zappers, rotating zapper swept-discs, laser corridors, missile lanes, coin patterns, power-ups, vehicle entry corridors, and Profit Bird Golden Trail coins with bounded candidate probing and zero forced unsafe spawns (`0` overlap violations across `300,000 m` tested).
- **Concurrent Multi-Power-Up `ActiveEffectsRegistry`** (`src/client/systems/powerups/PowerUpManager.js`, `PowerUpBehaviors.js`, `src/client/ui/Screens.js`): Supports 1–4 simultaneous independent power-ups with individual countdowns, layered player auras, stacked EN/FA RTL HUD bars, same-type duration refresh without multiplicative stacking (`no 4×`, `no 2-hit shield`), single-effect Energy Shield shatter, and 4 zero-allocation server counters.
- **Dedicated Vehicle Rarity Scheduler & `COMING_SOON` Enforcement** (`src/shared/GameplayDefinitions.js`, `VehicleSpawner.js`, `VehicleManager.js`): Guarantees `1–2` vehicle encounters per `2,000 m` across CADET (`1.76`), PILOT (`1.30`), and ACE (`1.02`) with a mandatory `600 m` (`7,200 px`) post-exit cooldown (`0` consecutive encounters). Authoritatively marks `sam`, `bad_as_hog`, and `lil_stomper` as `COMING_SOON` (`enabled: false`, `spawnWeight: 0`) with bilingual Shop badges while preserving their code and preview art.
- **Phase 10 Automated & Live Verification Suites**: `tests/phase10_stabilization_spawn_vehicles.test.js` (bringing the suite to **155 tests**) and `scripts/verify-phase10-live.js`.
- **MIT License**: Added standard root `LICENSE` file (`Copyright (c) 2026 Ali Faniani`) matching `package.json` and `README.md`.

### Changed
- **Profit Bird & Mr. Cuddles Reverse-Engineered Refinement**: Profit Bird (`900 t` / `15.0 s`, tap-to-flap, banknote exhaust, chomping beak, pilot in saddle, deterministic collision-safe 4-coin Golden Trail every `90 t` stopping cleanly on exit) and Mr. Cuddles (`1080 t` / `18.0 s`, authentic APK hold-dive + fire breath scorching floor scientists, release-rise sinusoidal wave + symmetric wing-flare air-brake, compact `52 × 38` hazard core vs `+18/+10` coin sweep); both enforce authoritative max duration, `170 px` exit clear, and `60 t` grace.
- **Catalog `2.2.0-c3` Reclassification**: Moved `char_legacy_scientist` from Pilots (`character_skin`) into Crew (`npc_pack`) so the shop presents `9` Pilots, `6` Crew packs, and `6` `MYTHIC` Legacy items (`0` real D1 players impacted).
- **Edge V8 `--jitless` Optimization (`RULESET_VERSION = '2.2.0-r1'`)**: Added sorted coin-group early-exit, per-group vertical AABB bounds (`_gMinY`/`_gMaxY`), lazy per-pattern compilation, and `vehState===0`/`puAny` fast-paths in `SimulationCore.js` (`−33.5%` warm / `−20.9%` cold `--jitless` CPU; `~1.15 ms / 1,000 ticks`), plus optimized 89-key `/*~PACK2*/` dictionary (`bundle.js = 1,615.55 KB`).

### Fixed
- **Legacy Black Scientist Clipping & Animation**: Fixed `-9 px` horizontal UV shift in `scripts/build-visual-assets.py` & `LegacyAtlasData.js` (`256 × 944` lossless WebP), aligned `Scientist.js` pose rows with `worker1Body.xml` (`WALK=0`, `PANIC_FLEE=1 @ 12fps`, `COWER/TRIP/ALERT=4`, `DEFEATED=2/3`), and fixed `CosmeticRenderer.drawNpc()` flip symmetry.
- **Shop Card Visual-Bounds Framing**: Compacted card-preview jetpack flames for optical centering, drew true trail geometry motifs (`diamond`, `star`, `bolt`, `spark`, `ring`, `circle`), and widened the dual Hazmat + Black Legacy Scientist Crew card for zero shoulder overlap or top clipping.

## [2.1.0] - 2026-11-26

Phase 9: Advanced Gameplay Expansion — deterministic Power-ups, 5 Interactive Vehicles, Jetpack-Specific Weapon Identity, Shop Visual Alignment, and Authoritative Edge Replay Parity (`2.1.0-r1`).

### Added
- **Deterministic Power-ups System** (`src/shared/GameplayDefinitions.js`, `src/client/systems/powerups/`): 4 deterministic power-ups seeded on an isolated PRNG stream (`seed ^ 0x50575255`) — **Coin Magnet** (`480 t`, viewport-bounded `r = 260 px` pull), **Energy Shield** (`720 t` max, single-hit absorption + `45 t` post-shatter grace + single-tick dedupe), **Coin Rush** (`480 t`, `2×` integer coin multiplier), and **Time Dilation** (`420 t`, `0.55×` world/hazard speed while player controls stay `1.0×`). Max 1 active timed power-up prevents stacking exploits.
- **Interactive Vehicles System** (`src/client/systems/vehicles/`): Explicit 6-state lifecycle (`NORMAL_FLIGHT`, `VEHICLE_ENTERING`, `VEHICLE_ACTIVE`, `VEHICLE_DAMAGED`, `VEHICLE_EXITING`, `NORMAL_FLIGHT_RESTORED`), `230 px` entry hazard clearance, survivability armor layer, isolated PRNG stream (`seed ^ 0x56454843`), and all 5 confirmed vehicles — **Strong Arm Machine (S.A.M.)** (finite `3 HP` armor, hold to raise shield arm & deflect flying missiles), **Bad As Hog** (`1.12×` speed chopper, variable hop + 4-pellet forward shotgun), **Lil' Stomper** (bipedal leap, airborne hold hover-thrusters, landing stomp shockwave), **Profit Bird** (strict rising-edge tap-to-flap, banknote exhaust, `+1` bonus coin per 4 flaps gated by `45 t` anti-spam cooldown), and **Mr. Cuddles** (articulated 5-segment cyber-dragon, hold climb + continuous dragon-fire breath).
- **Jetpack-Specific Weapon Identity** (`src/client/systems/WeaponRegistry.js`, `Projectile.js`, `ProjectileManager.js`): Data-driven visual/audio weapon profiles for all 10 catalog jetpacks (`jp_standard_assault` through `jp_legacy_industrial`), strictly cosmetic/zero pay-to-win and cleanly isolated from vehicle weapons.
- **Shop `VEHICLES` Showcase Tab & Bilingual HUD**: 10th `VEHICLES` showcase tab in `ShopScreen.js` (displaying all 5 vehicles without altering the 42-item server cosmetic catalog), non-overlapping active power-up duration meter and active vehicle status/HP/control-hint banner in `Screens.js` across EN LTR, FA RTL, Desktop, Mobile Portrait, and Mobile Landscape, plus synthesized power-up/vehicle/weapon cues in `AudioManager.js`.
- **Phase 9 Test & Live Verification Suites**: `tests/phase9_powerups_vehicles_weapons.test.js` (7 suites including exhaustive guided bot parity proving all 4 power-ups and all 5 vehicles match server `SimulationCore.js` bit-for-bit; total suite at **149 tests**) and `scripts/verify-phase9-live.js`.

### Changed
- **Authoritative Server Simulation (`RULESET_VERSION = '2.1.0-r1'`)**: Extended zero-allocation SoA `SimulationCore.js` with full Power-up and Vehicle parity (`0.61 ms` median JIT, `1.30 ms` `--jitless` on `2,500`-tick runs) and hardened `computeReplayHash()` in `src/server/security.js` to hash `totalTicks`, `initialThrust`, and `toggles`.
- **Split Zero-Parse Edge Compaction (`/*~PACK2 ... */`)**: `scripts/build.js` and `src/server/worker.js` separate raw base64 audio/visual assets from dictionary-packed client code and hydrate shared tables via single-pass `indexOf`/`slice`, reducing `bundle.js` to **`1,599.92 KB`** while keeping cold `--jitless` Edge `/` assembly at **`8.74 ms`** (`0.059 ms` warm cached).

### Fixed
- **Shop Card & Preview Visual Framing**: Fixed jetpack bottom flame clipping (all 10 jetpacks), character centering drift (all 10 skins), NPC downward shift & robot antenna clipping (all 5 crew packs), `vic_quantum_crown` top clip & `vic_classic_burst` framing (all 5 victory effects), and `mr_cuddles` tail-to-flame preview bounds (`{ x: -88, y: -30, w: 184, h: 60 }`), plus hid the cosmetic-only subtitle on interactive vehicle cards.

## [2.0.1] - 2026-11-26

Production recovery, character/jetpack polish, Mythic Legacy Collection, and promo code system.

### Added
- **Mythic Legacy Collection** (`2.0.1-c2`): 6 `MYTHIC` Legacy items (`char_legacy_pilot`, `char_legacy_scientist`, `jp_legacy_mg`, `jp_legacy_industrial`, `npc_legacy_scientists`, `vic_legacy_archive`) backed by authentic `v1.9.1` pixel-art sprites in `src/client/assets/LegacyAtlasData.js` (lossless WebP, `22.31 KB` raw), bringing the catalog to **42 items** across 6 slots.
- **Shop `LEGACY` tab & `PromoOverlay`**: `ShopScreen.js` now includes a 9th `LEGACY` tab, `MYTHIC` badge styling, and a `PROMO CODE` button opening `src/client/ui/PromoOverlay.js` (bilingual EN LTR / FA RTL).
- **Secure Promo Code System** (`migrations/d1/0004_v201_promo_codes.sql`, `src/server/economy/PromoRepository.js`): `promo_codes` and `promo_redemptions` tables, HMAC-SHA256 `PROMO_CODE_PEPPER` code hashing, constant-time `PROMO_ADMIN_SECRET` verification, fail-closed `503` when secrets are unset, and atomic single-batch D1 redemption (`POST /api/promo/redeem`, `POST /api/admin/promo/create`).
- **Live acceptance script**: `scripts/verify-phase8-1-live.js` and `tests/phase8_1_v201_recovery_promo_mythic.test.js` (suite now at **142 tests**).

### Changed
- **Audio restored to `v1.9.1`**: restored all 31 OGG Vorbis assets (`AudioAssets.js`), `AudioManager.js`, and `MusicController.js` from Git `95a0844` (`AUDIO_ENGINE_ORIGIN = 'restored_v191_ogg'`).
- **Character & Jetpack Attachment Hierarchy**: data-driven `CHARACTER_ATTACHMENT_ANCHORS`, `JETPACK_ATTACHMENT_OFFSETS`, `CosmeticRenderer.resolveAttachmentTransform()`, shoulder harness straps, two-segment articulated limbs, and visual-only inertia (`visualLean`, `jetpackLagY`, `breathPhase`) with zero physics/hitbox changes.
- **Shop card framing**: category-specific visual-bounds centering (`ShopScreen.getCardArtFraming()`) for characters, jetpacks, and NPCs.
- **O(1) Structure-of-Arrays `SimulationCore.js`**: zero-allocation module-level TypedArray simulator with world-space coin-group skipping, cutting 1,600-tick `--jitless` verification time by 2.5× (`3.98 ms` → `1.59 ms`; `1.09 ms` JIT) with 60/60 bit-for-bit parity.
- **Edge bundling & caching**: `scripts/build.js` deduplicates shared brand assets, strips server-only simulation code from the client bundle (`bundle.js` ≈ `1,615 KB`), and validates `bundle.js` under both `vm.compileFunction` and `node --check --input-type=module`; `worker.js` caches hydrated SPA HTML per isolate; `D1Repository.recordVerifiedRunBatch()` consolidates post-commit rank lookup into the single atomic batch.

### Fixed
- Long replays (`1,500–2,120+` ticks) no longer trip ArvanCloud Edge V8's per-request CPU limit during `/api/verify-run`.
- Strict ES module duplicate top-level helper collision (`isUniqueConstraintError` / `isCheckConstraintError`) between `EconomyRepository.js` and `PromoRepository.js`.
- Eliminated optimistic client coin mutation at `FINAL_REST`, added crash-safe pre-flight `PENDING` queue persistence (`IN_FLIGHT`), immediate `wallet.balance` sync in `flushPendingRuns()`, and automatic transient-5xx fast retry in `GameSession.js`.

## [2.0.0] - undated (release candidate prepared in this repository)

Codename **REBORN**. The release date is intentionally left blank until the first tagged release is cut.

### Added
- Cosmetic shop with a server-authoritative catalog of **36 items** in six slots (character skin, jetpack skin, flight trail, environment theme, NPC pack, victory effect): 6 free defaults and 30 purchasable items priced 80–2,400 coins (`src/shared/CosmeticCatalog.js`, catalog version `2.0.0-c1`).
- Virtual economy on Cloudflare D1 (migration `0003_v200_shop_economy.sql`): `player_wallets` (`CHECK balance >= 0`), append-only `currency_ledger` (`UNIQUE idempotency_key`), `player_inventory` (`UNIQUE (player_id, item_id)`), `player_loadout`.
- Edge API: `GET /api/shop/catalog`, `GET /api/player/wallet`, `GET /api/player/inventory`, `GET`/`POST /api/player/loadout`, `POST /api/shop/purchase` (idempotent, `Idempotency-Key` supported), dedicated shop rate limiter, and a `wallet` snapshot in the `/api/verify-run` response.
- Verified-run coin rewards are credited atomically with the run record and a `RUN_REWARD` ledger row.
- Bilingual (Persian RTL / English LTR) shop and hangar screen (`src/client/ui/ShopScreen.js`) with a live in-engine preview and two-step purchase confirmation; responsive desktop and portrait layouts.
- `CosmeticRenderer` shared by gameplay and shop preview; six environment themes in `ParallaxWorld`; additional trail particle shapes; equipped NPC packs applied to the intro and in-run scientists.
- Generated asset pipelines: `scripts/generate-original-assets.py` and `scripts/generate-original-audio.py`.
- Live acceptance script `scripts/verify-phase8-live.js`.
- Repository documentation: README, CHANGELOG, SECURITY, CONTRIBUTING, CODE_OF_CONDUCT, SUPPORT, architecture, development and release documents, GitHub issue/PR templates and a CI workflow.

### Changed
- **Visual assets**: sprite atlas regenerated as an original 28-region lossless WebP (`original_v200_reborn`).
- **Audio**: all 31 sound cues are now original, generated assets plus real-time Web Audio synthesis and a procedural soundtrack (`original_v200_synth`).
- Deployment bundle shrank from about 1,601 KB (`v1.9.1`) to about 939 KB.
- Economy and run-verification code paths batch Cloudflare D1 calls to cut Edge round trips (verify-run 4 → 2, purchase 5 → 2, wallet read 2 → 1).
- `package-lock.json` root version aligned with `package.json`.
- `.gitattributes` and `.editorconfig` added.

### Fixed
- Cryo-reactor jetpack renderer iterated a comma expression instead of an array.
- D1 `CHECK` constraint failures are now classified distinctly so concurrent overspend returns `402 INSUFFICIENT_FUNDS` instead of a generic error.
- Shop preview exhaust no longer overlaps the preview floor strip.

### Removed
- Pre-2.0.0 sprite atlas and audio payloads from the working tree (replaced by the generated assets above). They remain in local Git history (`95a0844`) — see the repository readiness report.

### Security
- Purchases ignore client-supplied prices and balances; ownership, balance floor and idempotency are enforced by D1 constraints inside atomic batches.
- Equipping requires ownership; unauthenticated economy routes return `401`.

### Known limitations
- Very long replays (about 1,000+ simulated ticks) can exceed the Edge CPU budget during verification.
- A built-in fallback signing secret exists in source when `ARVAN_EDGE_SECRET` is unset; see [SECURITY.md](SECURITY.md).
- No root `LICENSE` file yet (owner decision pending).

## [1.9.1] - undated *(pre-repository milestone)*

Database forensic audit and production recovery.

### Fixed
- Post-commit leaderboard rank lookup is now a single query, is non-fatal after the D1 batch commits, and uses a deterministic `player_id` tie-breaker; D1 client timeout raised to 10 s.
- Run verification client: bounded `PENDING` queue for failed submissions with automatic flush, 12 s client timeout, safe parsing of non-JSON gateway errors, and distinct status badges instead of a single "offline" state.
- Server clock tolerance for run timing raised from 1.5 s to 5 s.
- Manual leaderboard refresh bypasses cache end to end (`?refresh=1`).
- Mobile portrait: `100dvh` / `visualViewport` handling, tap-versus-drag separation, compact menu layout.

### Added
- Request correlation ids (`cid_*`) on API responses.

## [1.9.0] - undated *(pre-repository milestone)*

### Added
- Mandatory first-launch callsign onboarding bound to the signed player identity.
- Persian as the default language (`lang="fa" dir="rtl"`) with an English toggle.
- Manual leaderboard refresh button with duplicate-request guard and rate limit.
- Dedicated 420-wide scrollable portrait menu and zoomed portrait gameplay camera.
- Vector icon system (`IconRenderer`) replacing functional emoji.

### Changed
- Difficulty curves for `cadet` / `pilot` / `ace` rebalanced; simulation ruleset `1.9.0-r1`.
- Player-facing labels no longer mention infrastructure vendors.
- AI mission text limits enforced (32 / 100 / 120 characters) with optional Persian fields.

## [1.8.1] - undated *(pre-repository milestone)*

Integration and production audit.

### Security
- Build-time guard rejects server-only tokens in the client bundle; diagnostic edge-audit route returns `404`.

### Changed
- Production audit fixes verified across the automated test suite.

## [1.8.0] - undated *(pre-repository milestone)*

### Added
- AI daily challenge system using the ArvanCloud AI Gateway, server-side only, with strict output validation, deterministic fallback, a DB-enforced limit of one paid attempt per UTC day, a monthly budget, and request coalescing (`migrations/d1/0002_v180_ai_daily_challenges.sql`, `ai_generation_ledger`).
- Challenge leaderboard endpoint and mission card with honest AI/standard badges.

## [1.7.0] - undated *(pre-repository milestone)*

### Added
- Persistent storage on Cloudflare D1 (`migrations/d1/0001_v170_initial_schema.sql`): players, statistics, verified runs, leaderboard entries, daily challenges and challenge results.
- Server-signed anonymous player identity (`X-Player-Token`), profile and run-history endpoints.
- Global, daily and weekly leaderboards; atomic single-use run persistence with `409 RUN_ALREADY_CONSUMED` and fail-closed `503` on database outage.

## [1.6.1] - undated *(pre-repository milestone)*

### Fixed
- Jetpack nozzle, muzzle and flame origin now come from one geometry source (`Player.JETPACK_GEOMETRY`); duplicate procedural barrel removed.

### Added
- Development-only geometry debug overlay (disabled in production).

## [1.6.0] - undated *(pre-repository milestone)*

### Added
- Visual overhaul: lossless WebP sprite atlas, `SpriteManager`, `RenderHelpers`, cached three-layer laboratory background, floor reflections.
- Official branding: logo, favicons, Apple touch icon, PWA manifest, OpenGraph image routes.

### Changed
- Collectible density rebalanced while keeping zero zapper overlaps and deterministic daily seeds.

## [1.5.0] - undated *(pre-repository milestone)*

### Added
- Wall-breach cinematic intro sequence (`IntroSequence`).
- Weapon muzzle alignment via `Player.getWeaponTransform()`.

## [1.4.0] - undated *(pre-repository milestone)*

### Added
- Settings screen with live audio bus controls, English/Persian localization with RTL support.

## [1.3.0] - undated *(pre-repository milestone)*

### Added
- Layered Web Audio engine (buses, limiter, voice management, music controller).
- Pooled machine-gun projectiles and floor-locked scientist NPCs.

### Changed
- Collectible spawn density rebalanced per difficulty.

## [1.2.2] - undated *(pre-repository milestone)*

### Fixed
- Startup bug fixed in menu renderer; only Launch Mission (or Space) starts a run from the menu.

### Added
- Build-time syntax validation of the client bundle (`vm.compileFunction`).

## [1.2.1] - undated *(pre-repository milestone)*

### Fixed
- Coin/hazard clearance updated to use capsule and swept-disc geometry; word-formation frequency adjusted.

## [1.2.0] - undated *(pre-repository milestone)*

### Added
- Selectable difficulty (`cadet`, `pilot`, `ace`) bound into signed run tokens (`tokenVersion 2`).
- Branded collectible tokens and word patterns; redesigned main menu.

### Fixed
- Coins spawning inside hazards; render order of collectibles.

## [1.1.0] - undated *(pre-repository milestone)*

### Added
- Pause menu, persistent callsign with Unicode support, responsive full-bleed portrait rendering.

### Fixed
- Automatic restart on death and mobile portrait letterboxing.

## [1.0.0] - undated *(pre-repository milestone)*

### Added
- Initial playable endless runner: fixed-timestep physics, parallax world, procedural obstacle and coin placement, signed run tokens and an edge verification endpoint, deployment to ArvanCloud Edge.
