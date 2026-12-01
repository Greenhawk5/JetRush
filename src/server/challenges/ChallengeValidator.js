// Jet Rush v1.8.0 — Strict AI Output Schema & Safety Validator
// Treats AI output as untrusted input: validates JSON structure, field bounds, Unicode NFC, and blocks XSS/URLs.

const ALLOWED_AI_KEYS = new Set([
    'title',
    'description',
    'flavor_text',
    'title_fa',
    'description_fa',
    'flavor_text_fa'
]);

function cpLen(str) {
    return Array.from(String(str || '')).length;
}

function normalizeAndStripControlChars(str) {
    let s = String(str);
    try {
        s = s.normalize('NFC');
    } catch (e) {}
    return s
        .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function hasUnsafeMarkupOrUrl(str) {
    if (/[<>]/.test(str)) return true;
    if (/javascript\s*:|data\s*:|vbscript\s*:|on[a-z]+\s*=/i.test(str)) return true;
    if (/https?:\/\/|www\./i.test(str)) return true;
    return false;
}

export function extractJsonFromAiText(rawText) {
    if (typeof rawText !== 'string') return null;
    let trimmed = rawText.trim();
    if (!trimmed) return null;

    // Strip optional markdown code fences (```json ... ```)
    const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fenceMatch) {
        trimmed = fenceMatch[1].trim();
    }

    try {
        return JSON.parse(trimmed);
    } catch (e) {
        // Attempt bounded extraction of first {...} object if model wrapped JSON in prose
        const firstBrace = trimmed.indexOf('{');
        const lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            try {
                return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
            } catch (e2) {
                return null;
            }
        }
        return null;
    }
}

export function validateAiChallengeOutput(rawText) {
    const parsed = typeof rawText === 'string' ? extractJsonFromAiText(rawText) : rawText;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { valid: false, reason: 'AI_INVALID_JSON' };
    }

    const keys = Object.keys(parsed);
    for (let i = 0; i < keys.length; i++) {
        if (!ALLOWED_AI_KEYS.has(keys[i])) {
            return { valid: false, reason: 'AI_UNEXPECTED_FIELDS' };
        }
    }

    if (typeof parsed.title !== 'string' || typeof parsed.description !== 'string') {
        return { valid: false, reason: 'AI_MISSING_REQUIRED_FIELDS' };
    }
    if (parsed.flavor_text !== undefined && typeof parsed.flavor_text !== 'string') {
        return { valid: false, reason: 'AI_INVALID_FIELD_TYPE' };
    }
    if ((parsed.title_fa !== undefined && typeof parsed.title_fa !== 'string') ||
        (parsed.description_fa !== undefined && typeof parsed.description_fa !== 'string') ||
        (parsed.flavor_text_fa !== undefined && typeof parsed.flavor_text_fa !== 'string')) {
        return { valid: false, reason: 'AI_INVALID_FIELD_TYPE' };
    }

    const title = normalizeAndStripControlChars(parsed.title);
    const description = normalizeAndStripControlChars(parsed.description);
    const flavorText = parsed.flavor_text !== undefined
        ? normalizeAndStripControlChars(parsed.flavor_text)
        : '';
    const titleFa = parsed.title_fa !== undefined ? normalizeAndStripControlChars(parsed.title_fa) : '';
    const descriptionFa = parsed.description_fa !== undefined ? normalizeAndStripControlChars(parsed.description_fa) : '';
    const flavorTextFa = parsed.flavor_text_fa !== undefined ? normalizeAndStripControlChars(parsed.flavor_text_fa) : '';

    if (cpLen(title) < 3 || cpLen(title) > 32) {
        return { valid: false, reason: 'AI_TITLE_LENGTH_OUT_OF_BOUNDS' };
    }
    if (cpLen(description) < 12 || cpLen(description) > 100) {
        return { valid: false, reason: 'AI_DESCRIPTION_LENGTH_OUT_OF_BOUNDS' };
    }
    if (cpLen(flavorText) > 120 || (parsed.flavor_text !== undefined && cpLen(flavorText) < 6)) {
        return { valid: false, reason: 'AI_FLAVOR_LENGTH_OUT_OF_BOUNDS' };
    }
    if (titleFa && (cpLen(titleFa) < 2 || cpLen(titleFa) > 32)) {
        return { valid: false, reason: 'AI_TITLE_FA_LENGTH_OUT_OF_BOUNDS' };
    }
    if (descriptionFa && (cpLen(descriptionFa) < 8 || cpLen(descriptionFa) > 100)) {
        return { valid: false, reason: 'AI_DESCRIPTION_FA_LENGTH_OUT_OF_BOUNDS' };
    }
    if (flavorTextFa && (cpLen(flavorTextFa) < 4 || cpLen(flavorTextFa) > 120)) {
        return { valid: false, reason: 'AI_FLAVOR_FA_LENGTH_OUT_OF_BOUNDS' };
    }

    if (hasUnsafeMarkupOrUrl(title) || hasUnsafeMarkupOrUrl(description) || hasUnsafeMarkupOrUrl(flavorText) ||
        hasUnsafeMarkupOrUrl(titleFa) || hasUnsafeMarkupOrUrl(descriptionFa) || hasUnsafeMarkupOrUrl(flavorTextFa)) {
        return { valid: false, reason: 'AI_UNSAFE_CONTENT_REJECTED' };
    }

    return {
        valid: true,
        content: {
            title,
            description,
            flavorText,
            titleFa,
            descriptionFa,
            flavorTextFa
        }
    };
}

