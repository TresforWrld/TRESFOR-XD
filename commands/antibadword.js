/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/antibadword.js
 * Description : Validates group admin permission, extracts command arguments,
 *               delegates to handleAntiBadwordCommand, and formats status/error
 *               banners in TRESFOR-XD style.
 * ============================================================================ */

const { handleAntiBadwordCommand } = require('../lib/antibadword');
const isAdminHelper = require('../lib/isAdmin');
const settings = require('../settings');

function getBrandTitle() {
    return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatAntiBadwordBanner(lines, headerTag = '🤬 𝐀𝐍𝐓𝐈𝐁𝐀𝐃𝐖𝐎𝐑𝐃') {
    const brand = getBrandTitle();
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function normalizeJid(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed.includes('@')) return trimmed;
    const [userPart, domainPart] = trimmed.split('@');
    const cleanUser = userPart.includes(':') ? userPart.split(':')[0] : userPart;
    return `${cleanUser}@${domainPart}`;
}

function extractMessageText(message) {
    const m = message?.message || {};
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        ''
    ).trim();
}

// --- Antibadword Command Handler ---
async function antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin) {
    try {
        if (!sock || !chatId || !message?.key) return;

        let hasAdminAccess = Boolean(isSenderAdmin || message.key.fromMe);
        if (!hasAdminAccess && String(chatId).endsWith('@g.us')) {
            const actorJid = normalizeJid(
                senderId || message?.key?.participant || message?.participant || ''
            );
            if (actorJid && typeof isAdminHelper === 'function') {
                try {
                    const check = await isAdminHelper(sock, chatId, actorJid);
                    hasAdminAccess = Boolean(check?.isSenderAdmin);
                } catch (_) {}
            }
        }

        if (!hasAdminAccess) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntiBadwordBanner([
                        '🚫 𝐀𝐝𝐦𝐢𝐧 𝐎𝐧𝐥𝐲',
                        '𝐅𝐨𝐫 𝐆𝐫𝐨𝐮𝐩 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲!'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐁𝐀𝐃𝐖𝐎𝐑𝐃 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍')
                },
                { quoted: message }
            );
            return;
        }

        const rawText = extractMessageText(message);
        const match = rawText
            .replace(/^[.!#/\\]?antibadword\b/i, '')
            .trim();

        await handleAntiBadwordCommand(sock, chatId, message, match);
    } catch (error) {
        console.error('[ANTIBADWORD] Error in antibadword command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAntiBadwordBanner([
                        '❌ 𝐂𝐨𝐦𝐦𝐚𝐧𝐝 𝐄𝐫𝐫𝐨𝐫',
                        '𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐚𝐧𝐭𝐢𝐛𝐚𝐝𝐰𝐨𝐫𝐝 𝐜𝐨𝐦𝐦𝐚𝐧𝐝'
                    ], '⚠️ 𝐀𝐍𝐓𝐈𝐁𝐀𝐃𝐖𝐎𝐑𝐃 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (replyErr) {
            console.error('[ANTIBADWORD] Error reply failed:', replyErr?.message || replyErr);
        }
    }
}

module.exports = antibadwordCommand;
