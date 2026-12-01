# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| `2.4.x` | ✅ |
| `< 2.4.0` | ❌ (superseded by `v2.4.0` stability, security & bundle release) |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Use GitHub's private reporting: open the repository's **Security** tab → **Report a vulnerability** (`https://github.com/Greenhawk5/JetRush/security/advisories/new`). If private reporting is not enabled yet, open a minimal public issue that says only "security contact requested" — without any technical detail — and the maintainer will arrange a private channel. No security e-mail address is published for this project.

Please include: affected version, endpoint or file, reproduction steps, impact, and any proof-of-concept that does not touch other players' data.

### What to expect
This is a solo-maintained open-source project; no response-time SLA is promised. The maintainer aims to acknowledge reports, confirm or decline them, fix confirmed issues, and credit reporters who want credit.

### Responsible disclosure
- Test only against your own data; do not read, modify or delete other players' records.
- Do not run load or denial-of-service tests against the live deployment.
- Give the maintainer reasonable time to fix before public disclosure.
- Do not use real credentials you may find; report them instead.

## Handling sensitive information

Never commit or paste into issues: `.env*` files, `ARVAN_EDGE_SECRET`, `ARVAN_EDGE_SECRET_V2`, `CF_D1_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_DATABASE_ID`, `ARVAN_AI_API_KEY`, `PROMO_ADMIN_SECRET`, or `PROMO_CODE_PEPPER`. Secrets are supplied only as Edge environment variables. `scripts/build.js` aborts if server-only tokens appear in the client bundle. If a secret is exposed, rotate it immediately and treat the old value as compromised.

## Security architecture (summary)

- **Identity isolation & tokens (`v2.2.1`+):** Every account is permanently keyed by a server-generated 128-bit cryptographic `player_id`; display names are unique case-insensitively (`display_name_normalized`) and strictly cosmetic, never authenticating or resolving accounts. Player sessions use domain-separated HMAC-SHA256 `v2` tokens (`X-Player-Token`) with 90-day `expiresAt`, unique `jti`, and D1-backed `session_version` / `token_revoked_before` revocation (`POST /api/player/session/revoke`). Forged `playerId`/`player_id` claims are explicitly rejected (`403 IDENTITY_MISMATCH`), cross-account run-token hijacking is rejected (`403 RUN_OWNERSHIP_MISMATCH`), and public leaderboards never expose raw internal `playerId`s.
- **Run tokens & score integrity:** Single-use HMAC-SHA256 signed `v3` run tokens (15-minute lifetime) bound to the authenticated `player_id`. The Edge re-simulates the submitted input history with `SimulationCore`; the stored score is the server's, not the client's. Duplicate run IDs are rejected in memory and by a D1 primary key.
- **Economy & retirement refunds:** Prices and availability come strictly from the server catalog (`CosmeticCatalog`). Balance floor (`CHECK balance >= 0`), ownership uniqueness, retired-item rejection (`409 ITEM_UNAVAILABLE`), ledger-verified idempotent refunds (`EconomyRepository.refundRetiredItem()`), and idempotency keys are enforced inside atomic D1 batches.
- **Fail-safe error boundary:** Unhandled exceptions in request routing return sanitized JSON (`503 PERSISTENCE_UNAVAILABLE` or `500 INTERNAL_ERROR`) with a correlation ID and zero stack traces or credentials.
- **Input handling:** Bounded request bodies, strict validation, parameterised SQL (bound `?` placeholders), sanitised display names and AI output.
- **Rate limiting:** Per-IP limiters on sensitive routes (per-isolate, best effort).
- **AI Gateway:** Called server-side only, with a daily attempt cap and monthly budget; the key never reaches the browser.

## Known security considerations

1. **Signing secret configuration.** `src/server/security.js` unwraps `ARVAN_EDGE_SECRET` (and optional `ARVAN_EDGE_SECRET_V2`) including ArvanCloud encrypted-JSON bindings, and refuses to fall back to the local development constant whenever production Edge secrets (`PROMO_CODE_PEPPER` or `CF_D1_API_TOKEN`) are configured. **Operators must still configure a dedicated high-entropy `ARVAN_EDGE_SECRET` in production.**
2. **Anonymous identity.** Player tokens identify a browser profile, not a person; there is no self-service password recovery.
3. **Per-isolate state.** Rate limits and the in-memory session lock do not coordinate across Edge isolates; D1 constraints (`session_version`, `UNIQUE`, `CHECK`) are the durable control.
4. **Public leaderboard caching.** Unauthenticated leaderboard responses omit raw `playerId` and may be cached briefly; authenticated responses use `private, no-store`.
5. **Dependencies.** The shipped `bundle.js` Edge Worker has zero runtime dependencies; development/build-only `devDependencies` are `esbuild` and `pg`. Run `npm audit` before releases.
6. **Replay cost.** Body size (64 KB) and tick caps (54,000) bound replay verification work against DoS.
