/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/progressReporter.js
 * Description : Self-editing progress helper with a 3s–7s pace per step.
 *               Reuses an existing message (e.g. "Downloading...") when
 *               provided, or creates one and edits it in place when none exists.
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

async function editMessageNow(sock, chatId, targetMsg, title, lines) {
    if (!sock || !chatId || !targetMsg?.key) return;
    try {
        await sock.sendMessage(chatId, {
            text: formatCard(title, lines, { includeFooterEmoji: false }),
            edit: targetMsg.key
        });
    } catch (_) {
        // Ignore edit errors if message or client does not support editing
    }
}

/**
 * Runs 3s–7s paced progress updates on a single message:
 * - If `existingMsg` is passed (e.g. a "Downloading..." message), it edits that
 *   same message rather than sending a separate progress message.
 * - If `existingMsg` is null/undefined, it creates the message first and edits
 *   it in place for subsequent steps.
 */
async function runSelfEditingProgress(sock, chatId, quotedMessage, title, steps = [], existingMsg = null) {
    if (!sock || !chatId || !Array.isArray(steps) || steps.length === 0) return existingMsg || null;

    let statusMsg = existingMsg || null;

    if (statusMsg?.key) {
        await editMessageNow(sock, chatId, statusMsg, title, steps[0].lines);
    } else {
        try {
            statusMsg = await sock.sendMessage(
                chatId,
                {
                    text: formatCard(title, steps[0].lines, { includeFooterEmoji: false })
                },
                quotedMessage ? { quoted: quotedMessage } : undefined
            );
        } catch (_) {
            return null;
        }
    }

    for (let i = 1; i < steps.length; i++) {
        const delayMs = steps[i].delayMs ?? getStepDelayMs();
        await sleep(delayMs);

        if (!statusMsg?.key) continue;
        await editMessageNow(sock, chatId, statusMsg, title, steps[i].lines);
    }

    return statusMsg;
}

module.exports = {
    MIN_STEP_DELAY_MS,
    MAX_STEP_DELAY_MS,
    getStepDelayMs,
    sleep,
    editMessageNow,
    runSelfEditingProgress
};
