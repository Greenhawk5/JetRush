const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

// Converts Latin ASCII digits to Persian digits safely without modifying non-digit text
export function toPersianDigits(input) {
    return String(input).replace(/\d/g, d => PERSIAN_DIGITS[Number(d)]);
}

// Formats integer or numeric string with locale grouping and digits
export function formatNumber(value, lang = 'en') {
    const num = Number(value);
    if (!Number.isFinite(num)) {
        return lang === 'fa' ? toPersianDigits(String(value)) : String(value);
    }
    const rounded = Math.round(num);
    const withCommas = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fa' ? '٬' : ',');
    return lang === 'fa' ? toPersianDigits(withCommas) : withCommas;
}

// Formats percentage 0..1 as '85%' (EN) or '٪۸۵' (FA)
export function formatPercent(ratio01, lang = 'en') {
    const pct = Math.max(0, Math.min(100, Math.round((Number(ratio01) || 0) * 100)));
    return lang === 'fa' ? `${toPersianDigits(pct)}٪` : `${pct}%`;
}

// Formats distance cleanly with unit
export function formatDistance(meters, lang = 'en') {
    const formatted = formatNumber(meters, lang);
    return lang === 'fa' ? `${formatted} متر` : `${formatted} M`;
}

// Wraps Latin identifiers/codes in Unicode Directional Isolate (FSI ... PDI)
// so mixed Persian + English badges, seeds, or pilot handles never scramble order in RTL text.
export function isolateLtr(text) {
    return `\u2066${String(text)}\u2069`;
}

// Converts UTC YYYY-MM-DD presentation cleanly while keeping authoritative UTC server date untouched
export function formatChallengeDate(utcDateStr, lang = 'en') {
    if (!utcDateStr || typeof utcDateStr !== 'string') {
        return lang === 'fa' ? 'فعال' : 'ACTIVE';
    }
    if (lang !== 'fa') return utcDateStr;
    try {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(utcDateStr.trim());
        if (m) {
            const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
            const formatted = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                timeZone: 'UTC'
            }).format(dt);
            return formatted;
        }
    } catch (e) {}
    return toPersianDigits(utcDateStr);
}

