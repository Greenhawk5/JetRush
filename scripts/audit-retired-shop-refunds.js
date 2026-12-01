// Read-only audit (and opt-in transactional refund runner) for retired Jet Rush cosmetics in D1.
// Default mode is strictly read-only (--dry-run). Mutations require explicit `--execute --confirm-refund`.

import { execSync } from 'node:child_process';
import { RETIRED_ITEM_IDS, getCatalogItem } from '../src/shared/CosmeticCatalog.js';
import { D1Client } from '../src/server/database/D1Client.js';
import { EconomyRepository } from '../src/server/economy/EconomyRepository.js';

function queryRemoteD1(sql) {
    const oneLine = String(sql).replace(/\s+/g, ' ').trim();
    const raw = execSync(`npx wrangler d1 execute jetrushdb --remote --json --command "${oneLine}"`, {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe']
    });
    const parsed = JSON.parse(raw);
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    return (first && Array.isArray(first.results)) ? first.results : [];
}

async function main() {
    const args = new Set(process.argv.slice(2));
    const executeMode = args.has('--execute') && args.has('--confirm-refund');

    const quotedIds = RETIRED_ITEM_IDS.map(id => `'${id.replace(/'/g, "''")}'`).join(',');
    const invRows = queryRemoteD1(
        `SELECT player_id, item_id, acquisition_source, purchase_tx_id, acquired_at
         FROM player_inventory
         WHERE item_id IN (${quotedIds})
         ORDER BY acquired_at ASC;`
    );
    const loadoutRows = queryRemoteD1(
        `SELECT player_id, character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect
         FROM player_loadout
         WHERE character_skin IN (${quotedIds})
            OR jetpack_skin IN (${quotedIds})
            OR trail_effect IN (${quotedIds})
            OR environment_theme IN (${quotedIds})
            OR npc_pack IN (${quotedIds})
            OR victory_effect IN (${quotedIds});`
    );

    const summary = {
        retiredItemCount: RETIRED_ITEM_IDS.length,
        retiredItems: RETIRED_ITEM_IDS.map(id => {
            const it = getCatalogItem(id);
            return { itemId: id, category: it?.category, price: it?.price };
        }),
        ownedInventoryMatches: invRows.length,
        equippedLoadoutMatches: loadoutRows.length,
        affectedInventoryRows: invRows,
        affectedLoadoutRows: loadoutRows,
        executeMode
    };

    console.log(JSON.stringify(summary, null, 2));

    if (executeMode && invRows.length > 0) {
        const d1 = new D1Client();
        if (!d1.isConfigured()) {
            console.error('[AUDIT] Affected owners detected, but D1 HTTPS credentials (CF_ACCOUNT_ID/CF_DATABASE_ID/CF_D1_API_TOKEN) are not set in env.');
            process.exit(2);
        }
        const economy = new EconomyRepository({ d1Client: d1 });
        const receipts = [];
        for (const row of invRows) {
            const res = await economy.refundRetiredItem({
                playerId: row.player_id,
                itemId: row.item_id,
                reason: 'SHOP_ITEM_RETIREMENT_REFUND'
            });
            receipts.push({ playerId: row.player_id, itemId: row.item_id, success: res.success, status: res.status, code: res.code || null, receipt: res.receipt || null });
            if (!res.success) {
                console.error(`[AUDIT] Refund stopped on ${row.player_id}/${row.item_id}: ${res.code}`);
                console.log(JSON.stringify({ receipts }, null, 2));
                process.exit(2);
            }
        }
        console.log(JSON.stringify({ refundedCount: receipts.length, receipts }, null, 2));
    }
}

main().catch(err => {
    console.error('[AUDIT FATAL]', err);
    process.exit(1);
});
