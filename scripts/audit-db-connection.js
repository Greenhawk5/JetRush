// Jet Rush — Direct PostgreSQL Connectivity Audit Script
// Connects to ArvanCloud DBaaS PostgreSQL 17, executes safe queries, and performs a transactional write/rollback test.
// SECURITY: Passwords and connection strings are strictly redacted from all outputs.

import pg from 'pg';

const host = process.env.PGHOST;
const port = parseInt(process.env.PGPORT || '5432', 10);
const database = process.env.PGDATABASE || 'default';
const user = process.env.PGUSER || 'base-user';
const password = process.env.PGPASSWORD;

if (!host || !password) {
    console.error('[ERROR] PGHOST and PGPASSWORD environment variables are required.');
    process.exit(1);
}

console.log('=== ARVANCLOUD POSTGRESQL CONNECTIVITY AUDIT ===');
console.log(`Target: ${user}@${host}:${port}/${database}`);
console.log(`Password: [REDACTED] (${password.length} characters)`);
console.log(`SSL Mode: false (Server responded 'N' to SSLRequest)`);

const client = new pg.Client({
    host,
    port,
    database,
    user,
    password,
    ssl: false // Arvan DBaaS PostgreSQL 17.9 instance disabled SSLRequest
});

async function runAudit() {
    console.log('\n[1/4] Establishing TCP connection and performing SCRAM-SHA-256 handshake...');
    const startTime = Date.now();
    await client.connect();
    const connectLatency = Date.now() - startTime;
    console.log(`[SUCCESS] Connected and authenticated in ${connectLatency}ms!`);

    console.log('\n[2/4] Executing safe read-only audit queries...');
    
    // 1. SELECT version();
    const resVersion = await client.query('SELECT version();');
    console.log(`  Engine Version: ${resVersion.rows[0].version}`);

    // 2. SELECT current_database();
    const resDb = await client.query('SELECT current_database();');
    console.log(`  Current Database: ${resDb.rows[0].current_database}`);

    // 3. SELECT current_user;
    const resUser = await client.query('SELECT current_user;');
    console.log(`  Current User: ${resUser.rows[0].current_user}`);

    // 4. SELECT NOW();
    const resNow = await client.query('SELECT NOW() as current_time;');
    console.log(`  Server Timestamp (UTC): ${resNow.rows[0].current_time}`);

    console.log('\n[3/4] Performing isolated transactional write & rollback test...');
    await client.query('BEGIN;');
    
    // Create an isolated temporary test table
    await client.query(`
        CREATE TEMPORARY TABLE IF NOT EXISTS test_audit_probe (
            id SERIAL PRIMARY KEY,
            probe_key VARCHAR(64) NOT NULL,
            recorded_at TIMESTAMPTZ DEFAULT NOW()
        );
    `);
    
    // Insert test record
    const testProbeKey = `probe_${Date.now()}`;
    await client.query(
        'INSERT INTO test_audit_probe (probe_key) VALUES ($1);',
        [testProbeKey]
    );
    
    // Read back test record
    const resRead = await client.query(
        'SELECT * FROM test_audit_probe WHERE probe_key = $1;',
        [testProbeKey]
    );
    console.log(`  Write Verification: Successfully wrote and retrieved probe record ID: ${resRead.rows[0].id}, Key: ${resRead.rows[0].probe_key}`);

    // Rollback transaction to ensure zero state change
    await client.query('ROLLBACK;');
    console.log('  Transaction successfully ROLLED BACK (zero permanent modifications).');

    console.log('\n[4/4] Verifying production tables status...');
    const resTables = await client.query(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' 
        ORDER BY table_name;
    `);
    console.log(`  Public Tables Found (${resTables.rows.length}):`, resTables.rows.map(r => r.table_name));

    await client.end();
    console.log('\n=== DIRECT POSTGRESQL CONNECTIVITY AUDIT: 100% SUCCESSFUL ===');
}

runAudit().catch(err => {
    // Redact password if present in error message
    const cleanMsg = err.message ? err.message.replace(new RegExp(password, 'g'), '[REDACTED]') : String(err);
    console.error('[AUDIT FAILED]', cleanMsg);
    process.exit(1);
});

