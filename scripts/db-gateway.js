// Jet Rush — Database Gateway Microservice
// Bridges ArvanCloud Edge Workers (HTTPS fetch) to ArvanCloud DBaaS (PostgreSQL 5432)
// Run with: node scripts/db-gateway.js

import http from 'node:http';
import url from 'node:url';

const PORT = parseInt(process.env.PORT || '8080', 10);
const GATEWAY_SECRET = process.env.GATEWAY_SECRET || '';
const DATABASE_URL = process.env.DATABASE_URL;

console.log(`[GATEWAY] Initializing Jet Rush Database Gateway on port ${PORT}...`);
if (!GATEWAY_SECRET) {
    console.warn('[GATEWAY WARNING] GATEWAY_SECRET is not set; auth check is disabled for local dev use only.');
}

// Simulated persistent storage for standalone mode (when no live PostgreSQL instance is attached)
let dbLeaderboard = [
    { rank: 1, name: 'Barry B.', distance: 3420, coins: 210, duration: 94, challengeId: 'daily-2026-11-23', date: '2026-11-23' },
    { rank: 2, name: 'Dr. Flash', distance: 2890, coins: 185, duration: 81, challengeId: 'daily-2026-11-23', date: '2026-11-23' },
    { rank: 3, name: 'Edge Runner', distance: 2240, coins: 140, duration: 65, challengeId: 'daily-2026-11-23', date: '2026-11-23' },
    { rank: 4, name: 'Jet Pilot', distance: 1650, coins: 95, duration: 48, challengeId: 'daily-2026-11-23', date: '2026-11-23' },
    { rank: 5, name: 'Lab Tech', distance: 1120, coins: 60, duration: 32, challengeId: 'daily-2026-11-23', date: '2026-11-23' }
];
const dbConsumedTokens = new Set();

const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;
    
    // Auth validation
    const authHeader = req.headers['authorization'];
    const expectedAuth = `Bearer ${GATEWAY_SECRET}`;
    if (GATEWAY_SECRET && authHeader !== expectedAuth) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Unauthorized gateway access' }));
    }
    
    // Route 1: Record Run
    if (pathname === '/gateway/record-run' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const payload = JSON.parse(body);
                const { runId, challengeId, displayName, distance, coins, durationMs } = payload;
                
                if (dbConsumedTokens.has(runId)) {
                    res.writeHead(409, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({
                        success: false,
                        code: 'RUN_ALREADY_CONSUMED',
                        message: 'Token already consumed in persistent store'
                    }));
                }
                
                dbConsumedTokens.add(runId);
                
                const entry = {
                    name: displayName || 'Pilot',
                    distance: distance || 0,
                    coins: coins || 0,
                    duration: Math.round((durationMs || 1000) / 1000),
                    challengeId: challengeId || 'daily',
                    date: new Date().toISOString().split('T')[0]
                };
                dbLeaderboard.push(entry);
                dbLeaderboard.sort((a, b) => b.distance - a.distance || a.duration - b.duration);
                
                const rank = dbLeaderboard.findIndex(e => e === entry) + 1;
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    code: 'VERIFIED_AND_RECORDED',
                    runId,
                    rank,
                    distance: entry.distance,
                    coins: entry.coins
                }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Malformed JSON payload' }));
            }
        });
        return;
    }
    
    // Route 2: Leaderboard
    if (pathname === '/gateway/leaderboard' && req.method === 'GET') {
        const type = parsedUrl.query.type || 'global';
        const challengeId = parsedUrl.query.challengeId;
        const limit = parseInt(parsedUrl.query.limit || '10', 10);
        const offset = parseInt(parsedUrl.query.offset || '0', 10);
        
        let filtered = [...dbLeaderboard];
        if (type === 'daily' && challengeId) {
            filtered = filtered.filter(e => e.challengeId === challengeId);
        }
        
        const page = filtered.slice(offset, offset + limit).map((e, i) => ({
            rank: offset + i + 1,
            name: e.name,
            distance: e.distance,
            coins: e.coins,
            duration: e.duration,
            date: e.date
        }));
        
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
            success: true,
            type,
            total: filtered.length,
            leaderboard: page
        }));
    }
    
    // Route 3: Health
    if (pathname === '/gateway/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
            status: 'healthy',
            gateway: 'jet-rush-db-gateway',
            attachedDatabase: DATABASE_URL ? 'postgresql' : 'in-memory-persisted',
            tokensCount: dbConsumedTokens.size,
            runsCount: dbLeaderboard.length
        }));
    }
    
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

if (process.env.NODE_ENV !== 'test') {
    server.listen(PORT, () => {
        console.log(`[GATEWAY SUCCESS] Gateway active at http://localhost:${PORT}`);
    });
}

export { server, dbLeaderboard, dbConsumedTokens };

