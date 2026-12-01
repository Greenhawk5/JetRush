import { TRANSLATIONS } from './translations.js';
import { getStoredLanguage, setStoredLanguage } from './localeStorage.js';
import { formatNumber, formatPercent, formatDistance, formatChallengeDate, isolateLtr, toPersianDigits } from './formatters.js';

const FONT_STACK_LATIN = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const FONT_STACK_PERSIAN = '"Vazirmatn", "Vazir", "Tahoma", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
const FONT_STACK_MONO = '"Consolas", "SFMono-Regular", monospace';

export class I18nManager {
    constructor() {
        this.language = getStoredLanguage();
        this._listeners = new Set();
        this._missingKeys = new Set();
        this.applyDocumentLocale();
    }

    getLanguage() {
        return this.language;
    }

    isRtl() {
        return this.language === 'fa';
    }

    getDirection() {
        return this.isRtl() ? 'rtl' : 'ltr';
    }

    setLanguage(lang) {
        const normalized = lang === 'fa' ? 'fa' : 'en';
        this.language = normalized;
        setStoredLanguage(normalized);
        this.applyDocumentLocale();
        for (const fn of this._listeners) {
            try { fn(normalized); } catch (e) {}
        }
        return normalized;
    }

    onChange(listener) {
        if (typeof listener === 'function') {
            this._listeners.add(listener);
        }
        return () => this._listeners.delete(listener);
    }

    applyDocumentLocale() {
        if (typeof document === 'undefined' || !document.documentElement) return;
        document.documentElement.lang = this.language;
        document.documentElement.dir = this.getDirection();
        document.title = this.t('app.pageTitle');
    }

    _resolvePath(dict, key) {
        if (!dict || !key) return undefined;
        const parts = String(key).split('.');
        let cur = dict;
        for (let i = 0; i < parts.length; i++) {
            if (cur && typeof cur === 'object' && parts[i] in cur) {
                cur = cur[parts[i]];
            } else {
                return undefined;
            }
        }
        return cur;
    }

    t(key, params = null) {
        let val = this._resolvePath(TRANSLATIONS[this.language], key);
        if (val === undefined && this.language !== 'en') {
            val = this._resolvePath(TRANSLATIONS.en, key);
        }
        if (val === undefined) {
            this._missingKeys.add(key);
            return String(key);
        }
        if (typeof val !== 'string') return val;
        if (!params) return val;

        return val.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, pKey) => {
            if (pKey in params && params[pKey] !== undefined && params[pKey] !== null) {
                return String(params[pKey]);
            }
            return match;
        });
    }

    font(sizePx = 12, weight = 'normal', useMono = false) {
        if (useMono && !this.isRtl()) {
            return `${weight} ${sizePx}px ${FONT_STACK_MONO}`;
        }
        const stack = this.isRtl() ? FONT_STACK_PERSIAN : FONT_STACK_LATIN;
        return `${weight} ${sizePx}px ${stack}`;
    }

    formatNumber(n) { return formatNumber(n, this.language); }
    formatPercent(ratio) { return formatPercent(ratio, this.language); }
    formatDistance(meters) { return formatDistance(meters, this.language); }
    formatDate(utcDate) { return formatChallengeDate(utcDate, this.language); }
    formatDigits(v) { return this.isRtl() ? toPersianDigits(v) : String(v); }
    isolate(v) { return isolateLtr(v); }

    formatCountdown(remainingMs) {
        const totalSec = Math.max(0, Math.floor((Number(remainingMs) || 0) / 1000));
        const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
        const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
        const secs = String(totalSec % 60).padStart(2, '0');
        return this.formatDigits(`${hrs}:${mins}:${secs}`);
    }

    // Safely resolves server-provided daily challenge title/description with English/AI support
    localizeChallenge(challenge) {
        if (!challenge) {
            return {
                title: this.t('daily.fallbackTitle'),
                desc: this.t('daily.fallbackDesc'),
                flavorText: '',
                isAi: false,
                date: this.formatDate(null)
            };
        }
        const rawTitle = challenge.title || '';
        const isAi = challenge.generationSource === 'ai' || challenge.source === 'ai_generated';
        const themes = TRANSLATIONS[this.language]?.daily?.themes;
        const localized = !isAi && themes ? themes[rawTitle] : null;
        const isFa = this.language === 'fa';
        const faTitle = isFa ? (challenge.titleFa || challenge.rules?.titleFa || '') : '';
        const faDesc = isFa ? (challenge.rules?.descriptionFa || '') : '';
        const faFlavor = isFa ? (challenge.flavorTextFa || challenge.rules?.flavorTextFa || '') : '';
        return {
            title: faTitle || (localized ? localized.title : rawTitle),
            desc: faDesc || (localized ? localized.desc : (challenge.rules && challenge.rules.description ? challenge.rules.description : this.t('daily.fallbackDesc'))),
            flavorText: faFlavor || challenge.flavorText || (challenge.rules && challenge.rules.flavorText) || '',
            isAi,
            date: this.formatDate(challenge.date)
        };
    }

    getDifficultyLabel(diffId) {
        const key = (diffId || 'pilot').toLowerCase();
        return this.t(`difficulty.${key}.name`);
    }
}

export const i18n = new I18nManager();

export function t(key, params = null) {
    return i18n.t(key, params);
}

