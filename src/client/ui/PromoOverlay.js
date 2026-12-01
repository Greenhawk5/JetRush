import { IconRenderer } from './IconRenderer.js';

/**
 * Bilingual (English LTR / Persian RTL) Shop Promo Code Redemption Modal.
 * Strictly server-authoritative: NEVER optimistically adds coins before server 200 OK.
 */
export class PromoOverlay {
    constructor(i18n, onRedeem, onClose = null) {
        this.i18n = i18n;
        this.onRedeem = onRedeem;
        this.onClose = onClose;
        this.root = null;
        this.input = null;
        this.submitBtn = null;
        this.statusEl = null;
        this.submitting = false;
        this._mounted = false;
    }

    isOpen() {
        return this._mounted && Boolean(this.root && this.root.parentNode);
    }

    _esc(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    mount() {
        if (typeof document === 'undefined' || this.isOpen()) return;

        const isRtl = this.i18n.isRtl();
        const dir = isRtl ? 'rtl' : 'ltr';
        const lang = isRtl ? 'fa' : 'en';

        const overlay = document.createElement('div');
        overlay.id = 'jr-promo-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'jr-promo-title');
        overlay.setAttribute('dir', dir);
        overlay.setAttribute('lang', lang);

        overlay.innerHTML = `
            <div class="jr-onboard-card jr-promo-card" dir="${dir}">
                <div class="jr-promo-top">
                    <div class="jr-onboard-badge jr-promo-badge">
                        ${IconRenderer.svg('spark', 14, '#fbbf24')}
                        <span>${this._esc(this.i18n.t('shop.promoBtn'))}</span>
                    </div>
                    <button type="button" id="jr-promo-close-x" class="jr-promo-close-x" aria-label="${this._esc(this.i18n.t('shop.promoClose'))}">&times;</button>
                </div>
                <h2 id="jr-promo-title" class="jr-onboard-title">${this._esc(this.i18n.t('shop.promoTitle'))}</h2>
                <p class="jr-onboard-subtitle">${this._esc(this.i18n.t('shop.promoSubtitle'))}</p>
                <form class="jr-promo-form" novalidate>
                    <div class="jr-onboard-input-wrap">
                        <input
                            id="jr-promo-input"
                            class="jr-onboard-input jr-promo-input"
                            type="text"
                            maxlength="32"
                            autocomplete="off"
                            autocorrect="off"
                            autocapitalize="characters"
                            spellcheck="false"
                            dir="ltr"
                            placeholder="${this._esc(this.i18n.t('shop.promoPlaceholder'))}"
                        />
                    </div>
                    <p id="jr-promo-status" class="jr-promo-status" aria-live="polite"></p>
                    <div class="jr-promo-actions">
                        <button type="submit" id="jr-promo-submit" class="jr-onboard-submit jr-promo-submit">
                            <span>${this._esc(this.i18n.t('shop.promoSubmit'))}</span>
                        </button>
                        <button type="button" id="jr-promo-cancel" class="jr-promo-cancel">
                            <span>${this._esc(this.i18n.t('shop.promoClose'))}</span>
                        </button>
                    </div>
                </form>
            </div>
        `;

        overlay.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            if (e.target === overlay && !this.submitting) {
                this.unmount();
            }
        });
        overlay.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        overlay.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Escape' && !this.submitting) {
                e.preventDefault();
                this.unmount();
            }
        });

        document.body.appendChild(overlay);
        this.root = overlay;
        this.input = overlay.querySelector('#jr-promo-input');
        this.submitBtn = overlay.querySelector('#jr-promo-submit');
        this.statusEl = overlay.querySelector('#jr-promo-status');
        this._mounted = true;

        const form = overlay.querySelector('.jr-promo-form');
        const closeX = overlay.querySelector('#jr-promo-close-x');
        const cancelBtn = overlay.querySelector('#jr-promo-cancel');

        closeX.addEventListener('click', () => { if (!this.submitting) this.unmount(); });
        cancelBtn.addEventListener('click', () => { if (!this.submitting) this.unmount(); });
        this.input.addEventListener('input', () => {
            if (this.statusEl) {
                this.statusEl.textContent = '';
                this.statusEl.className = 'jr-promo-status';
            }
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (this.submitting) return;
            await this._handleSubmit();
        });

        setTimeout(() => {
            if (this.input && this.isOpen()) this.input.focus();
        }, 40);
    }

    async _handleSubmit() {
        const raw = (this.input.value || '').trim();
        if (!raw) {
            this._setStatus(this.i18n.t('shop.promoErrEmpty'), 'error');
            this.input.focus();
            return;
        }

        this.submitting = true;
        this.submitBtn.disabled = true;
        this.submitBtn.querySelector('span').textContent = this.i18n.t('shop.promoRedeeming');
        this._setStatus('', '');

        try {
            const res = await this.onRedeem(raw);
            if (res && res.success) {
                const formatted = this.i18n.formatNumber(res.rewardAmount || 0);
                this._setStatus(this.i18n.t('shop.promoSuccess', { amount: formatted }), 'success');
                this.input.value = '';
            } else {
                const msg = (res && res.message) ? res.message : this.i18n.t('shop.promoErrServer');
                this._setStatus(msg, 'error');
            }
        } catch (err) {
            this._setStatus(this.i18n.t('shop.promoErrServer'), 'error');
        } finally {
            this.submitting = false;
            if (this.submitBtn && this.isOpen()) {
                this.submitBtn.disabled = false;
                this.submitBtn.querySelector('span').textContent = this.i18n.t('shop.promoSubmit');
            }
        }
    }

    _setStatus(text, kind) {
        if (!this.statusEl) return;
        this.statusEl.textContent = text;
        this.statusEl.className = kind ? `jr-promo-status jr-promo-${kind}` : 'jr-promo-status';
    }

    unmount() {
        if (this.root && this.root.parentNode) {
            this.root.parentNode.removeChild(this.root);
        }
        this.root = null;
        this.input = null;
        this.submitBtn = null;
        this.statusEl = null;
        this._mounted = false;
        this.submitting = false;
        if (typeof this.onClose === 'function') {
            this.onClose();
        }
    }
}

