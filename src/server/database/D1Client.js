// Jet Rush v1.7.0 — Production Cloudflare D1 HTTPS REST API Client
// Runs directly inside ArvanCloud Edge V8 Workers and Node.js with zero external dependencies.

import { loadD1Config } from './DatabaseConfig.js';
import {
    D1ConfigError,
    D1TimeoutError,
    D1UnavailableError,
    classifyD1Error
} from './D1Error.js';

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export class D1Client {
    constructor(options = {}) {
        this.config = options.config || loadD1Config(options);
        this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
        this.metrics = {
            totalRequests: 0,
            totalRetries: 0,
            totalErrors: 0,
            rowsRead: 0,
            rowsWritten: 0,
            lastLatencyMs: 0
        };
    }

    isConfigured() {
        return Boolean(this.config && this.config.configured && this.config.endpointUrl);
    }

    getMetrics() {
        return { ...this.metrics };
    }

    async _executeRequest(payload, { readOnly = true } = {}) {
        if (!this.isConfigured()) {
            throw new D1ConfigError('Cloudflare D1 credentials are not configured');
        }
        if (!this.fetchImpl) {
            throw new D1UnavailableError('Fetch API unavailable in current runtime');
        }

        const maxAttempts = readOnly ? (1 + this.config.maxRetries) : 1;
        let lastError = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const startedAt = Date.now();
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

            try {
                this.metrics.totalRequests++;
                const response = await this.fetchImpl(this.config.endpointUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${this.config.apiToken}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(payload),
                    signal: controller.signal
                });

                clearTimeout(timer);
                this.metrics.lastLatencyMs = Date.now() - startedAt;

                let data = null;
                try {
                    data = await response.json();
                } catch (parseErr) {
                    const err = classifyD1Error(response.status, null, 'Invalid JSON response from Cloudflare D1');
                    throw err;
                }

                if (!response.ok || !data || data.success !== true || !Array.isArray(data.result)) {
                    throw classifyD1Error(response.status, data, `Cloudflare D1 HTTP ${response.status}`);
                }

                // Validate each statement result and accumulate quota metrics
                for (let i = 0; i < data.result.length; i++) {
                    const item = data.result[i];
                    if (!item || item.success !== true) {
                        throw classifyD1Error(response.status, item || data, 'D1 statement execution failed');
                    }
                    if (item.meta) {
                        if (typeof item.meta.rows_read === 'number') this.metrics.rowsRead += item.meta.rows_read;
                        if (typeof item.meta.rows_written === 'number') this.metrics.rowsWritten += item.meta.rows_written;
                    }
                }

                return data.result;
            } catch (err) {
                clearTimeout(timer);
                this.metrics.lastLatencyMs = Date.now() - startedAt;

                let typedErr = err;
                if (err && err.name === 'AbortError') {
                    typedErr = new D1TimeoutError(`Cloudflare D1 timed out after ${this.config.timeoutMs}ms`);
                } else if (!err || !err.code) {
                    typedErr = new D1UnavailableError('Network failure communicating with Cloudflare D1');
                }

                lastError = typedErr;
                this.metrics.totalErrors++;

                if (readOnly && typedErr.retryable && attempt < maxAttempts) {
                    this.metrics.totalRetries++;
                    const delayMs = this.config.retryBaseDelayMs * Math.pow(2, attempt - 1);
                    await sleep(delayMs);
                    continue;
                }

                throw typedErr;
            }
        }

        throw lastError || new D1UnavailableError('Cloudflare D1 request failed');
    }

    async query(sql, params = [], options = {}) {
        const readOnly = options.readOnly !== undefined ? Boolean(options.readOnly) : true;
        const results = await this._executeRequest({ sql, params }, { readOnly });
        return results[0] || { results: [], success: true, meta: {} };
    }

    async queryAll(sql, params = [], options = {}) {
        const res = await this.query(sql, params, options);
        return Array.isArray(res.results) ? res.results : [];
    }

    async queryOne(sql, params = [], options = {}) {
        const rows = await this.queryAll(sql, params, options);
        return rows.length > 0 ? rows[0] : null;
    }

    async batch(statements, options = {}) {
        if (!Array.isArray(statements) || statements.length === 0) {
            return [];
        }
        const readOnly = options.readOnly !== undefined ? Boolean(options.readOnly) : false;
        const formatted = statements.map(stmt => ({
            sql: stmt.sql,
            params: Array.isArray(stmt.params) ? stmt.params : []
        }));
        return this._executeRequest({ batch: formatted }, { readOnly });
    }

    async healthCheck() {
        const row = await this.queryOne('SELECT 1 AS ok', [], { readOnly: true });
        return Boolean(row && Number(row.ok) === 1);
    }
}

