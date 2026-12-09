/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/clear.js
 * Description : Clears the bot's messages in a chat using store records and
 *               formats status/error notices in TRESFOR-XD banner style.
 * ============================================================================ */

const store = require('../lib/lightweight_store');
const settings = require('../settings');

const CLEAR_DELAY_MS = 200;
const NOTICE_DELETE_DELAY_MS = 1500;

function formatClearBanner(lines, headerTag = '🧹 𝐂𝐋𝐄𝐀𝐑 𝐂𝐇𝐀𝐓') {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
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

function getBotIdentitySet(sock) {
    const ids = new Set();
    const rawIds = [
        sock?.user?.id,
        sock?.user?.lid,
        sock?.user?.phoneNumber
    ];

    for (const raw of rawIds) {
        if (!raw || typeof raw !== 'string') continue;
        const clean = raw.trim().toLowerCase();
        ids.add(clean);
        const normalized = normalizeJid(clean);
        if (normalized) ids.add(normalized.toLowerCase());
        const num = (normalized || clean).split('@')[0].split(':')[0].replace(/\D/g, '');
        if (num) ids.add(`num:${num}`);
    }

    return ids;
}

function isBotMessage(msgObj, botIds) {
    if (!msgObj || typeof msgObj !== 'object' || !msgObj?.key?.id) return false;
    if (msgObj.message?.protocolMessage) return false;
    if (msgObj.key?.fromMe) return true;

    const sender = normalizeJid(msgObj?.key?.participant || msgObj?.participant || '').toLowerCase();
    if (!sender || botIds.size === 0) return false;
    if (botIds.has(sender)) return true;

    const num = sender.split('@')[0].split(':')[0].replace(/\D/g, '');
    return Boolean(num && botIds.has(`num:${num}`));
}

function getChatStoreMessages(chatId) {
    const bucket = store?.messages?.[chatId];
    if (!bucket) return [];

    if (Array.isArray(bucket)) {
        return bucket.filter((m) => m && typeof m === 'object' && m?.key?.id);
    }
    if (bucket instanceof Map || bucket instanceof Set) {
        return Array.from(bucket.values ? bucket.values() : bucket)
            .filter((m) => m && typeof m === 'object' && m?.key?.id);
    }
    if (typeof bucket === 'object') {
        if (Array.isArray(bucket.messages)) {
            return bucket.messages.filter((m) => m && typeof m === 'object' && m?.key?.id);
        }
        return Object.values(bucket)
            .filter((m) => m && typeof m === 'object' && m?.key?.id);
    }

    return [];
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Main Command Handler ---
async function clearCommand(sock, chatId, msg) {
    try {
        if (!sock || !chatId) return;

        const botIds = getBotIdentitySet(sock);
        const chatMessages = getChatStoreMessages(chatId);
        const botMessages = [];
        const seenIds = new Set();

        for (let i = chatMessages.length - 1; i >= 0; i--) {
            const m = chatMessages[i];
            const msgId = m?.key?.id;
            if (!msgId || seenIds.has(msgId)) continue;
            if (isBotMessage(m, botIds)) {
                botMessages.push(m);
                seenIds.add(msgId);
            }
        }

        const statusMsg = await sock.sendMessage(
            chatId,
            {
                text: formatClearBanner([
                    '🧹 𝐂𝐥𝐞𝐚𝐫𝐢𝐧𝐠 𝐛𝐨𝐭 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬...'
                ], '🧹 𝐂𝐋𝐄𝐀𝐑 𝐂𝐇𝐀𝐓')
            },
            msg?.key ? { quoted: msg } : undefined
        );

        for (const m of botMessages) {
            try {
                const participant = normalizeJid(m?.key?.participant || m?.participant || '');
                await sock.sendMessage(chatId, {
                    delete: {
                        remoteJid: chatId,
                        fromMe: Boolean(m?.key?.fromMe),
                        id: m.key.id,
                        ...(participant ? { participant } : {})
                    }
                });
                await sleep(CLEAR_DELAY_MS);
            } catch (_) {
                // Continue deleting remaining bot messages
            }
        }

        if (statusMsg?.key) {
            await sleep(NOTICE_DELETE_DELAY_MS);
            try {
                await sock.sendMessage(chatId, { delete: statusMsg.key });
            } catch (_) {}
        }
    } catch (error) {
        console.error('[CLEAR] Error clearing messages:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatClearBanner([
                        '❌ 𝐂𝐥𝐞𝐚𝐫 𝐄𝐫𝐫𝐨𝐫',
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐜𝐥𝐞𝐚𝐫𝐢𝐧𝐠 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬.'
                    ], '⚠️ 𝐂𝐋𝐄𝐀𝐑 𝐄𝐑𝐑𝐎𝐑')
                },
                msg?.key ? { quoted: msg } : undefined
            );
        } catch (replyErr) {
            console.error('[CLEAR] Error reply failed:', replyErr?.message || replyErr);
        }
    }
}

module.exports = { clearCommand };
