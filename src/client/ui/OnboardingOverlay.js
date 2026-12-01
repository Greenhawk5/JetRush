import { IconRenderer } from './IconRenderer.js';

/**
 * Mandatory first-launch callsign onboarding modal overlay.
 * Non-bypassable: blocks canvas input and cannot be dismissed with Escape or backdrop click.
 * Supports Persian (RTL) and English (LTR) with accessible responsive layout.
 */
export class OnboardingOverlay {
    constructor(i18n, onSubmit) {
        this.i18n = i18n;
        this.onSubmit = onSubmit;
        this.root = null;
        this.input = null;
        this.submitBtn = null;
        this.errorEl = null;
        this.countEl = null;
        this.submitting = false;
        this._mounted = false;
        this._availTimer = null;
        this._availSeq = 0;
        this._lastAvailState = null; // null | 'checking' | 'available' | 'taken' | 'invalid' | 'error'
    }

    isOpen() {
        return this._mounted && Boolean(this.root && this.root.parentNode);
    }

    mount() {
        if (typeof document === 'undefined' || this.isOpen()) return;

        const isRtl = this.i18n.isRtl();
        const dir = isRtl ? 'rtl' : 'ltr';
        const lang = isRtl ? 'fa' : 'en';

        const overlay = document.createElement('div');
        overlay.id = 'jr-onboarding-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'jr-onboard-title');
        overlay.setAttribute('dir', dir);
        overlay.setAttribute('lang', lang);

        overlay.innerHTML = `
            <div class="jr-onboard-card" dir="${dir}">
                <div class="jr-onboard-badge">
                    ${IconRenderer.svg('spark', 14, '#00e5ff')}
                    <span>${this._esc(this.i18n.t('onboarding.badge'))}</span>
                </div>
                <h1 id="jr-onboard-title" class="jr-onboard-title">${this._esc(this.i18n.t('onboarding.title'))}</h1>
                <p class="jr-onboard-subtitle">${this._esc(this.i18n.t('onboarding.subtitle'))}</p>
                <form class="jr-onboard-form" novalidate>
                    <label for="jr-callsign-input" class="jr-onboard-label">${this._esc(this.i18n.t('onboarding.label'))}</label>
                    <div class="jr-onboard-input-wrap">
                        <input
                            id="jr-callsign-input"
                            class="jr-onboard-input"
                            type="text"
                            maxlength="16"
                            autocomplete="nickname"
                            autocorrect="off"
                            spellcheck="false"
                            placeholder="${this._esc(this.i18n.t('onboarding.placeholder'))}"
                        />
                        <span id="jr-callsign-count" class="jr-onboard-count">0/16</span>
                    </div>
                    <p id="jr-onboard-error" class="jr-onboard-error" aria-live="polite"></p>
                    <button type="submit" id="jr-onboard-submit" class="jr-onboard-submit">
                        ${IconRenderer.svg('play', 16, '#05101a')}
                        <span>${this._esc(this.i18n.t('onboarding.submit'))}</span>
                    </button>
                </form>
                <div class="jr-onboard-notice">
                    ${IconRenderer.svg('settings', 15, '#94a3b8')}
                    <span>${this._esc(this.i18n.t('onboarding.settingsNotice'))}</span>
                </div>
            </div>
        `;

        // Block clicks/touches on backdrop from reaching canvas; prevent Escape dismissal
        overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
        overlay.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        overlay.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
            }
        });

        document.body.appendChild(overlay);
        this.root = overlay;
        this.input = overlay.querySelector('#jr-callsign-input');
        this.submitBtn = overlay.querySelector('#jr-onboard-submit');
        this.errorEl = overlay.querySelector('#jr-onboard-error');
        this.countEl = overlay.querySelector('#jr-callsign-count');
        this._mounted = true;

        const form = overlay.querySelector('.jr-onboard-form');
        this.input.addEventListener('input', () => {
            const raw = (this.input.value || '').trim().replace(/\s+/g, ' ');
            const len = Array.from(raw).length;
            this.countEl.textContent = `${len}/16`;
            if (this._availTimer) {
                clearTimeout(this._availTimer);
                this._availTimer = null;
            }
            if (len === 0) {
                this._lastAvailState = null;
                this._setStatus('', '#f87171');
                return;
            }
            if (len < 2 || len > 16) {
                this._lastAvailState = 'invalid';
                this._setStatus(this.i18n.t('onboarding.invalid'), '#f87171');
                return;
            }
            this._lastAvailState = 'checking';
            this._setStatus(this.i18n.t('onboarding.checking'), '#94a3b8');
            const seq = ++this._availSeq;
            this._availTimer = setTimeout(() => this._checkAvailability(raw, seq), 280);
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (this.submitting) return;
            await this._handleSubmit();
        });

        setTimeout(() => {
            if (this.input && this.isOpen()) {
                this.input.focus();
            }
        }, 40);
    }

    _setStatus(msg, color = '#f87171') {
        if (!this.errorEl) return;
        this.errorEl.textContent = msg || '';
        this.errorEl.style.color = color;
    }

    async _checkAvailability(candidate, seq) {
        if (!this.isOpen() || seq !== this._availSeq) return;
        try {
            const resp = await fetch(`/api/player/name-availability?name=${encodeURIComponent(candidate)}`);
            if (!this.isOpen() || seq !== this._availSeq) return;
            if (!resp.ok) {
                this._lastAvailState = 'error';
                this._setStatus(this.i18n.t('onboarding.checkError'), '#fbbf24');
                return;
            }
            const data = await resp.json();
            if (!this.isOpen() || seq !== this._availSeq) return;
            if (data && data.success) {
                if (!data.valid) {
                    this._lastAvailState = 'invalid';
                    this._setStatus(this.i18n.t('onboarding.invalid'), '#f87171');
                } else if (data.available) {
                    this._lastAvailState = 'available';
                    this._setStatus(this.i18n.t('onboarding.available'), '#34d399');
                } else {
                    this._lastAvailState = 'taken';
                    this._setStatus(this.i18n.t('onboarding.taken'), '#f87171');
                }
            }
        } catch (e) {
            if (!this.isOpen() || seq !== this._availSeq) return;
            this._lastAvailState = 'error';
            this._setStatus(this.i18n.t('onboarding.checkError'), '#fbbf24');
        }
    }

    async _handleSubmit() {
        const raw = (this.input.value || '').trim().replace(/\s+/g, ' ');
        const len = Array.from(raw).length;
        if (len < 2 || len > 16) {
            this._setStatus(this.i18n.t('onboarding.invalid'), '#f87171');
            this.input.focus();
            return;
        }
        if (this._lastAvailState === 'taken') {
            this._setStatus(this.i18n.t('onboarding.taken'), '#f87171');
            this.input.focus();
            return;
        }

        this.submitting = true;
        this.submitBtn.disabled = true;
        this.submitBtn.querySelector('span').textContent = this.i18n.t('onboarding.saving');
        this._setStatus('', '#f87171');

        try {
            const res = await this.onSubmit(raw);
            if (res && res.success) {
                this.unmount();
                return;
            }
            const msg = (res && res.error) ? res.error : this.i18n.t('onboarding.error');
            this._setStatus(msg, '#f87171');
        } catch (err) {
            this._setStatus(this.i18n.t('onboarding.error'), '#f87171');
        } finally {
            this.submitting = false;
            if (this.submitBtn && this.isOpen()) {
                this.submitBtn.disabled = false;
                this.submitBtn.querySelector('span').textContent = this.i18n.t('onboarding.submit');
            }
        }
    }

    unmount() {
        if (this._availTimer) {
            clearTimeout(this._availTimer);
            this._availTimer = null;
        }
        if (this.root && this.root.parentNode) {
            this.root.parentNode.removeChild(this.root);
        }
        this.root = null;
        this.input = null;
        this.submitBtn = null;
        this.errorEl = null;
        this.countEl = null;
        this._mounted = false;
        this.submitting = false;
    }

    _esc(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
}

