/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/progresscmds.js
 * Description : Lists commands that show progress and runs a fixed 3s–7s
 *               self-editing progress update on a single message (reusing an
 *               existing status message when provided or creating one when not).
 * ============================================================================ */

const { formatCard, formatError } = require('../lib/uiFormat');
const { runSelfEditingProgress } = require('../lib/progressReporter');

const PROGRESS_COMMANDS = [
    '.broadcast / .bc',
    '.tostatus',
    '.add',
    '.kick',
    '.vcf',
    '.docfind / .finddoc',
    '.update',
    '.clearsession / .cleartmp',
    '.minibot / .mb'
];

async function progressCommandsCmd(sock, chatId, message, existingMsg = null) {
    try {
        if (!sock || !chatId || !message?.key) return;

        const commandLines = PROGRESS_COMMANDS.map((cmd, idx) => `${idx + 1}. *${cmd}*`);

        await runSelfEditingProgress(
            sock,
            chatId,
            message,
            '📊 𝐏𝐑𝐎𝐆𝐑𝐄𝐒𝐒 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒',
            [
                {
                    lines: [
                        `Scanning *${PROGRESS_COMMANDS.length}* progress commands...`,
                        'Fixed pace : *3s–7s* self-editing update'
                    ]
                },
                {
                    lines: [
                        'Commands that show progress:',
                        '━━━━━━━━━━━━━━━━━━━━',
                        ...commandLines
                    ]
                }
            ],
            existingMsg
        );
    } catch (err) {
        console.error('[PROGRESSCMDS] Error:', err?.message || err);
        await sock.sendMessage(
            chatId,
            { text: formatError('❌ 𝐏𝐑𝐎𝐆𝐑𝐄𝐒𝐒𝐂𝐌𝐃𝐒 𝐄𝐑𝐑𝐎𝐑', 'Could not display progress commands.') },
            { quoted: message }
        );
    }
}

module.exports = progressCommandsCmd;
module.exports.PROGRESS_COMMANDS = PROGRESS_COMMANDS;
