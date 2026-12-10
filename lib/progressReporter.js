/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/progressReporter.js
 * Description : Self-editing progress card helper with a 3s–7s pace per step
 *               matching the broadcast live-edit pattern.
 * ============================================================================ */

const { formatCard } = require('./uiFormat');

const MIN_STEP_DELAY_MS = 3000; // 3 seconds minimum
const MAX_STEP_DELAY_MS = 7000; // 7 seconds maximum

function getStepDelayMs() {
    return MIN_STEP_DELAY_MS + Math.floor(Math.random() * (MAX_STEP_DELAY_MS - MIN_STEP_DELAY_MS + 1));
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSelfEditingProgress(sock, chatId, quotedMessage, title, steps = []) {
    if (!sock || !chatId || !Array.isArray(steps) || steps.length === 0) return;

    let statusMsg = null;
    try {
        statusMsg = await sock.sendMessage(
            chatId,
            {
                text: formatCard(title, steps[0].lines, { includeFooterEmoji: false })
            },
            quotedMessage ? { quoted: quotedMessage } : undefined
        );
    } catch (_) {
        return;
    }

    for (let i = 1; i < steps.length; i++) {
        const delayMs = steps[i].delayMs ?? getStepDelayMs();
        await sleep(delayMs);

        if (!statusMsg?.key) continue;
        try {
            await sock.sendMessage(chatId, {
                text: formatCard(title, steps[i].lines, { includeFooterEmoji: false }),
                edit: statusMsg.key
            });
        } catch (_) {
            // Ignore edit errors on messages/clients that don't support editing
        }
    }
}

module.exports = {
    MIN_STEP_DELAY_MS,
    MAX_STEP_DELAY_MS,
    getStepDelayMs,
    sleep,
    runSelfEditingProgress
};
