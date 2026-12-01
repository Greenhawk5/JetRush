// Jet Rush v1.7.0 — Typed Cloudflare D1 Error Hierarchy & Classification

export class D1Error extends Error {
    constructor(message, { code = 'D1_ERROR', status = 503, retryable = false, causeCode = null } = {}) {
        super(message);
        this.name = 'D1Error';
        this.code = code;
        this.status = status;
        this.retryable = Boolean(retryable);
        this.causeCode = causeCode;
    }
}

export class D1ConfigError extends D1Error {
    constructor(message = 'Cloudflare D1 is not configured') {
        super(message, { code: 'D1_NOT_CONFIGURED', status: 503, retryable: false });
        this.name = 'D1ConfigError';
    }
}

export class D1AuthError extends D1Error {
    constructor(message = 'Cloudflare D1 authentication or authorization failed', causeCode = null) {
        super(message, { code: 'D1_AUTH_ERROR', status: 503, retryable: false, causeCode });
        this.name = 'D1AuthError';
    }
}

export class D1ConstraintError extends D1Error {
    constructor(message = 'Database integrity constraint violation', { isUniqueViolation = false, isCheckViolation = false, causeCode = null } = {}) {
        super(message, { code: 'D1_CONSTRAINT_VIOLATION', status: 409, retryable: false, causeCode });
        this.name = 'D1ConstraintError';
        this.isUniqueViolation = Boolean(isUniqueViolation);
        this.isCheckViolation = Boolean(isCheckViolation);
    }
}

export class D1TimeoutError extends D1Error {
    constructor(message = 'Cloudflare D1 request timed out') {
        super(message, { code: 'D1_TIMEOUT', status: 503, retryable: true });
        this.name = 'D1TimeoutError';
    }
}

export class D1RateLimitError extends D1Error {
    constructor(message = 'Cloudflare D1 API rate limit exceeded', retryAfterSeconds = null) {
        super(message, { code: 'D1_RATE_LIMITED', status: 503, retryable: true });
        this.name = 'D1RateLimitError';
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

export class D1UnavailableError extends D1Error {
    constructor(message = 'Cloudflare D1 service temporarily unavailable', causeCode = null) {
        super(message, { code: 'D1_UNAVAILABLE', status: 503, retryable: true, causeCode });
        this.name = 'D1UnavailableError';
    }
}

export function classifyD1Error(httpStatus, errorPayload = null, fallbackMessage = 'Cloudflare D1 query failed') {
    let rawMsg = fallbackMessage;
    let causeCode = null;

    if (errorPayload && typeof errorPayload === 'object') {
        if (Array.isArray(errorPayload.errors) && errorPayload.errors.length > 0) {
            const first = errorPayload.errors[0];
            if (first && typeof first.message === 'string') rawMsg = first.message;
            if (first && first.code !== undefined) causeCode = String(first.code);
        } else if (typeof errorPayload.error === 'string') {
            rawMsg = errorPayload.error;
        } else if (typeof errorPayload.message === 'string') {
            rawMsg = errorPayload.message;
        }
    } else if (typeof errorPayload === 'string' && errorPayload.trim().length > 0) {
        rawMsg = errorPayload.trim();
    }

    const lower = rawMsg.toLowerCase();

    if (httpStatus === 401 || httpStatus === 403) {
        return new D1AuthError('Cloudflare D1 API authentication failed', causeCode || String(httpStatus));
    }
    if (httpStatus === 429) {
        return new D1RateLimitError('Cloudflare D1 API rate limit exceeded');
    }
    if (
        lower.includes('unique constraint failed') ||
        lower.includes('primary key must be unique') ||
        lower.includes('sqlite_constraint_unique') ||
        lower.includes('sqlite_constraint_primarykey')
    ) {
        return new D1ConstraintError('Unique constraint violation', { isUniqueViolation: true, causeCode });
    }
    if (
        lower.includes('check constraint failed') ||
        lower.includes('sqlite_constraint_check')
    ) {
        return new D1ConstraintError('Check constraint violation', { isUniqueViolation: false, isCheckViolation: true, causeCode });
    }
    if (lower.includes('constraint failed') || lower.includes('sqlite_constraint')) {
        return new D1ConstraintError('Database constraint violation', { isUniqueViolation: false, isCheckViolation: false, causeCode });
    }
    if (httpStatus >= 500 || httpStatus === 0) {
        return new D1UnavailableError('Cloudflare D1 service error', causeCode || String(httpStatus));
    }
    return new D1Error('Cloudflare D1 request rejected', {
        code: 'D1_QUERY_ERROR',
        status: httpStatus >= 400 && httpStatus < 500 ? 500 : 503,
        retryable: false,
        causeCode
    });
}

