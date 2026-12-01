// Jet Rush v1.7.0 — Server-Side Cloudflare D1 Configuration Loader
// Safely unwraps ArvanCloud Edge encrypted JSON environment variables without ever exposing secrets.

export function unwrapEdgeEnvValue(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);

    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        if (
            (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
            (trimmed.startsWith('{') && trimmed.endsWith('}'))
        ) {
            try {
                const parsed = JSON.parse(trimmed);
                if (typeof parsed === 'string') {
                    return parsed.trim() || null;
                }
                if (parsed && typeof parsed === 'object' && typeof parsed.value === 'string') {
                    return parsed.value.trim() || null;
                }
            } catch (e) {
                // Use raw trimmed string if not valid JSON
            }
        }
        return trimmed;
    }

    if (typeof raw === 'object' && typeof raw.value === 'string') {
        return raw.value.trim() || null;
    }

    return null;
}

export function resolveEdgeEnvVar(name, overrideValue = null) {
    const direct = unwrapEdgeEnvValue(overrideValue);
    if (direct) return direct;

    if (typeof globalThis !== 'undefined') {
        if (globalThis.env && Object.prototype.hasOwnProperty.call(globalThis.env, name)) {
            const val = unwrapEdgeEnvValue(globalThis.env[name]);
            if (val) return val;
        }
        if (Object.prototype.hasOwnProperty.call(globalThis, name)) {
            const val = unwrapEdgeEnvValue(globalThis[name]);
            if (val) return val;
        }
    }

    if (typeof process !== 'undefined' && process && process.env && Object.prototype.hasOwnProperty.call(process.env, name)) {
        const val = unwrapEdgeEnvValue(process.env[name]);
        if (val) return val;
    }

    return null;
}

export function loadD1Config(options = {}) {
    const accountId = resolveEdgeEnvVar('CF_ACCOUNT_ID', options.accountId);
    const databaseId = resolveEdgeEnvVar('CF_DATABASE_ID', options.databaseId);
    const apiToken = resolveEdgeEnvVar('CF_D1_API_TOKEN', options.apiToken);

    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs >= 500
        ? Math.min(15000, Math.floor(options.timeoutMs))
        : 3200;
    const maxRetries = Number.isInteger(options.maxRetries) && options.maxRetries >= 0
        ? Math.min(3, options.maxRetries)
        : 1;
    const retryBaseDelayMs = Number.isFinite(options.retryBaseDelayMs) && options.retryBaseDelayMs >= 20
        ? Math.min(1000, Math.floor(options.retryBaseDelayMs))
        : 120;

    const configured = Boolean(accountId && databaseId && apiToken);
    const baseUrl = options.baseUrl || 'https://api.cloudflare.com/client/v4';
    const endpointUrl = configured
        ? `${baseUrl}/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`
        : null;

    return {
        configured,
        accountId,
        databaseId,
        apiToken,
        endpointUrl,
        timeoutMs,
        maxRetries,
        retryBaseDelayMs
    };
}

export function getSafeConfigSummary(config) {
    return {
        configured: Boolean(config && config.configured),
        hasAccountId: Boolean(config && config.accountId),
        hasDatabaseId: Boolean(config && config.databaseId),
        hasApiToken: Boolean(config && config.apiToken),
        timeoutMs: config ? config.timeoutMs : 5000
    };
}

