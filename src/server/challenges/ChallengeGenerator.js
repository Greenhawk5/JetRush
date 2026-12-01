// Jet Rush v1.8.0 — ArvanCloud AI Gateway Client (Single-Shot, Zero Automatic Retries)
// Calls DeepSeek-V4.1-Flash via OpenAI-compatible /v1/chat/completions with strict cost & timeout controls.

import { loadAiGatewayConfig, parseAiTokenUsage } from './AIUsageTracker.js';
import { validateAiChallengeOutput } from './ChallengeValidator.js';

export const AI_PROMPT_VERSION = 'v1.2';

export class ChallengeGenerator {
    constructor(options = {}) {
        this.config = options.config || loadAiGatewayConfig(options);
        this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    }

    isConfigured() {
        return Boolean(this.config && this.config.configured && this.config.completionsUrl);
    }

    buildPromptMessages(utcDate) {
        return [
            {
                role: 'system',
                content: 'You are the Laboratory Mission Control AI for Jet Rush, a sci-fi jetpack endless runner. Keep internal thinking very brief and output ONLY a raw JSON object with keys "title", "description", "flavor_text", and optionally "title_fa", "description_fa", "flavor_text_fa" (natural Persian). No markdown, no HTML, no URLs, no extra keys. Strict char limits: title 3-32 chars uppercase, description 12-100 chars, flavor_text 8-120 chars; title_fa <=32 chars, description_fa <=100 chars, flavor_text_fa <=120 chars.'
            },
            {
                role: 'user',
                content: `Generate today's canonical daily lab mission briefing for UTC date ${utcDate}.`
            }
        ];
    }

    /**
     * Executes AT MOST ONE external AI request. Never retries on error/timeout/rate-limit.
     */
    async generateNarrative(utcDate) {
        if (!this.isConfigured()) {
            return { ok: false, reason: 'AI_NOT_CONFIGURED', httpStatus: null, usage: null };
        }
        if (!this.fetchImpl) {
            return { ok: false, reason: 'AI_FETCH_UNAVAILABLE', httpStatus: null, usage: null };
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

        try {
            const response = await this.fetchImpl(this.config.completionsUrl, {
                method: 'POST',
                headers: {
                    'Authorization': `apikey ${this.config.apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: this.config.model,
                    messages: this.buildPromptMessages(utcDate),
                    max_tokens: this.config.maxOutputTokens,
                    temperature: 0.7
                }),
                signal: controller.signal
            });

            clearTimeout(timer);

            if (response.status === 401 || response.status === 403) {
                return { ok: false, reason: 'AI_AUTH_ERROR', httpStatus: response.status, usage: null };
            }
            if (response.status === 429) {
                return { ok: false, reason: 'AI_RATE_LIMITED', httpStatus: 429, usage: null };
            }
            if (!response.ok) {
                return { ok: false, reason: 'AI_GATEWAY_ERROR', httpStatus: response.status, usage: null };
            }

            let data;
            try {
                data = await response.json();
            } catch (e) {
                return { ok: false, reason: 'AI_INVALID_JSON', httpStatus: response.status, usage: null };
            }

            const usage = parseAiTokenUsage(data, this.config);
            const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
            const finishReason = choice && typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
            const msg = choice && choice.message ? choice.message : null;
            const rawContent = msg && msg.content;
            const reasoningContent = msg && (msg.reasoning_content || msg.reasoning);

            if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
                const reason = (finishReason === 'length' || (typeof reasoningContent === 'string' && reasoningContent.trim().length > 0))
                    ? 'AI_REASONING_TOKEN_EXHAUSTED'
                    : 'AI_EMPTY_OUTPUT';
                return { ok: false, reason, finishReason, httpStatus: response.status, usage };
            }

            const validated = validateAiChallengeOutput(rawContent);
            if (!validated.valid) {
                return { ok: false, reason: validated.reason, httpStatus: response.status, usage };
            }

            return {
                ok: true,
                content: validated.content,
                model: data.model || this.config.model,
                promptVersion: AI_PROMPT_VERSION,
                httpStatus: response.status,
                usage
            };
        } catch (err) {
            clearTimeout(timer);
            if (err && err.name === 'AbortError') {
                return { ok: false, reason: 'AI_TIMEOUT', httpStatus: null, usage: null };
            }
            return { ok: false, reason: 'AI_NETWORK_ERROR', httpStatus: null, usage: null };
        }
    }
}

