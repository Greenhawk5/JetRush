// Jet Rush v1.8.0 — AI Gateway Configuration & Token/Cost Usage Tracker
// Resolves server-side Arvan AI Gateway credentials securely; never exposes secrets or fabricates pricing.

import { resolveEdgeEnvVar } from '../database/DatabaseConfig.js';

export const DEFAULT_ARVAN_AI_GATEWAY_URL = 'https://api.arvancloudai.ir/v1';
export const DEFAULT_ARVAN_AI_MODEL = 'DeepSeek-V4.1-Flash';

export function loadAiGatewayConfig(options = {}) {
    const apiKey = resolveEdgeEnvVar('ARVAN_AI_API_KEY', options.apiKey);
    const rawGatewayUrl = resolveEdgeEnvVar('ARVAN_AI_GATEWAY_URL', options.gatewayUrl) || DEFAULT_ARVAN_AI_GATEWAY_URL;
    const gatewayUrl = rawGatewayUrl.replace(/\/+$/, '');
    const model = resolveEdgeEnvVar('ARVAN_AI_MODEL', options.model) || DEFAULT_ARVAN_AI_MODEL;

    const rawBudget = parseInt(resolveEdgeEnvVar('AI_MONTHLY_BUDGET', options.monthlyBudget) || '31', 10);
    const monthlyBudget = Number.isFinite(rawBudget) ? Math.max(1, Math.min(31, rawBudget)) : 31;

    const rawMaxTokens = parseInt(resolveEdgeEnvVar('AI_MAX_OUTPUT_TOKENS', options.maxOutputTokens) || '1024', 10);
    const maxOutputTokens = Number.isFinite(rawMaxTokens) ? Math.max(64, Math.min(2048, rawMaxTokens)) : 1024;

    const rawTimeout = parseInt(resolveEdgeEnvVar('AI_TIMEOUT_MS', options.timeoutMs) || '12000', 10);
    const timeoutMs = Number.isFinite(rawTimeout) ? Math.max(1000, Math.min(20000, rawTimeout)) : 12000;

    const rawInRate = resolveEdgeEnvVar('AI_INPUT_COST_PER_1M', options.inputCostPer1M);
    const rawOutRate = resolveEdgeEnvVar('AI_OUTPUT_COST_PER_1M', options.outputCostPer1M);
    const inputCostPer1M = rawInRate !== null && Number.isFinite(Number(rawInRate)) ? Number(rawInRate) : null;
    const outputCostPer1M = rawOutRate !== null && Number.isFinite(Number(rawOutRate)) ? Number(rawOutRate) : null;

    return {
        configured: Boolean(apiKey),
        apiKey,
        gatewayUrl,
        completionsUrl: `${gatewayUrl}/chat/completions`,
        model,
        monthlyBudget,
        maxOutputTokens,
        timeoutMs,
        inputCostPer1M,
        outputCostPer1M
    };
}

export function parseAiTokenUsage(responseJson, config = null) {
    const usage = (responseJson && typeof responseJson === 'object' && responseJson.usage) ? responseJson.usage : {};
    const inputTokens = Math.max(0, Math.floor(Number(usage.prompt_tokens || usage.input_tokens || 0)));
    const outputTokens = Math.max(0, Math.floor(Number(usage.completion_tokens || usage.output_tokens || 0)));
    const totalTokens = Math.max(inputTokens + outputTokens, Math.floor(Number(usage.total_tokens || 0)));

    let estimatedCostUsd = null;
    if (
        config &&
        typeof config.inputCostPer1M === 'number' &&
        typeof config.outputCostPer1M === 'number'
    ) {
        estimatedCostUsd = Number(
            ((inputTokens * config.inputCostPer1M + outputTokens * config.outputCostPer1M) / 1000000).toFixed(8)
        );
    }

    return {
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd
    };
}

