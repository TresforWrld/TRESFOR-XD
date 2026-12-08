/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/promote.js
 * Description : Handles manual group member promotions (.promote) and automatic
 *               group participant promotion events in TRESFOR-XD banner style
 *               without duplicate promotion announcements.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

const RECENT_PROMO_TTL_MS = 10000;
const recentCommandPromotions = new Map();

function formatPromoteBanner(lines, headerTag = '👑 𝐆𝐑𝐎𝐔𝐏 𝐏𝐑𝐎𝐌𝐎𝐓𝐈𝐎𝐍') {
    const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function resolveJidString(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.id || raw.jid || raw.lid || raw.phoneNumber || '').trim();
    }
    return String(raw).trim();
}

function normalizeUserKey(jid) {
    return resolveJidString(jid).split(':')[0].split('@')[0].trim();
}

function formatMentionTag(jid) {
    const clean = normalizeUserKey(jid);
    return clean ? `@${clean}` : '@user';
}

function getBotJid(sock) {
    const rawId = resolveJidString(sock?.user?.id || sock?.user?.lid || '');
    if (!rawId) return '';
    return rawId.includes(':') ? `${rawId.split(':')[0]}@s.whatsapp.net` : rawId;
}

function cleanupExpiredPromotions(now = Date.now()) {
    for (const [key, expiresAt] of recentCommandPromotions.entries()) {
        if (expiresAt <= now) {
            recentCommandPromotions.delete(key);
        }
    }
}

function markCommandPromotions(groupId, jids = []) {
    const now = Date.now();
    cleanupExpiredPromotions(now);
    for (const jid of jids) {
        const userKey = normalizeUserKey(jid);
        if (userKey) {
            recentCommandPromotions.set(`${groupId}:${userKey}`, now + RECENT_PROMO_TTL_MS);
        }
    }
}

function consumeRecentCommandPromotion(groupId, jid) {
    const now = Date.now();
    cleanupExpiredPromotions(now);
    const userKey = normalizeUserKey(jid);
    if (!userKey) return false;
    const key = `${groupId}:${userKey}`;
    const expiresAt = recentCommandPromotions.get(key);
    if (expiresAt && expiresAt > now) {
        recentCommandPromotions.delete(key);
        return true;
    }
    return false;
}

// --- Manual Promotion Command (.promote) ---
async function promoteCommand(sock, chatId, mentionedJids, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatPromoteBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐚 𝐠𝐫𝐨𝐮𝐩.'
                ], '⚠️ 𝐏𝐑𝐎𝐌𝐎𝐓𝐄 𝐈𝐍𝐅𝐎')
            }, { quoted: message });
            return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const adminCheck = typeof isAdmin === 'function'
            ? await isAdmin(sock, chatId, senderId)
            : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, senderId) : null);

        if (adminCheck && adminCheck.isSenderAdmin === false) {
            await sock.sendMessage(chatId, {
                text: formatPromoteBanner([
                    '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                    '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐩𝐫𝐨𝐦𝐨𝐭𝐞 𝐦𝐞𝐦𝐛𝐞𝐫𝐬.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            }, { quoted: message });
            return;
        }

        if (adminCheck && adminCheck.isBotAdmin === false) {
            await sock.sendMessage(chatId, {
                text: formatPromoteBanner([
                    '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                    '𝐁𝐨𝐭 𝐦𝐮𝐬𝐭 𝐛𝐞 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐭𝐨 𝐩𝐫𝐨𝐦𝐨𝐭𝐞 𝐦𝐞𝐦𝐛𝐞𝐫𝐬.'
                ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
            return;
        }

        let userToPromote = [];

        if (Array.isArray(mentionedJids) && mentionedJids.length > 0) {
            userToPromote = mentionedJids.map(resolveJidString).filter(Boolean);
        } else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
            const quotedParticipant = resolveJidString(message.message.extendedTextMessage.contextInfo.participant);
            if (quotedParticipant) userToPromote = [quotedParticipant];
        }

        userToPromote = [...new Set(userToPromote)];

        if (userToPromote.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatPromoteBanner([
                    '⚠️ 𝐓𝐚𝐫𝐠𝐞𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐌𝐞𝐧𝐭𝐢𝐨𝐧 𝐚 𝐮𝐬𝐞𝐫 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐩𝐫𝐨𝐦𝐨𝐭𝐞.'
                ], '⚠️ 𝐏𝐑𝐎𝐌𝐎𝐓𝐄 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        // Record before updating so an immediate group-participants.update event is suppressed
        markCommandPromotions(chatId, userToPromote);
        await sock.groupParticipantsUpdate(chatId, userToPromote, 'promote');

        const promoterJid = getBotJid(sock);
        const promotedLines = userToPromote.map((jid) => `• ${formatMentionTag(jid)}`);
        const mentionList = [...new Set([...userToPromote, promoterJid].filter(Boolean))];

        const bannerLines = [
            `𝐏𝐫𝐨𝐦𝐨𝐭𝐞𝐝 (${userToPromote.length}) :`,
            ...promotedLines,
            '',
            `𝐏𝐫𝐨𝐦𝐨𝐭𝐞𝐝 𝐁𝐲 : ${promoterJid ? formatMentionTag(promoterJid) : botName}`,
            `𝐃𝐚𝐭𝐞        : ${new Date().toLocaleString()}`,
            `𝐁𝐲          : ${botName}`
        ];

        await sock.sendMessage(chatId, {
            text: formatPromoteBanner(bannerLines, '👑 𝐆𝐑𝐎𝐔𝐏 𝐏𝐑𝐎𝐌𝐎𝐓𝐈𝐎𝐍'),
            mentions: mentionList
        }, { quoted: message });
    } catch (error) {
        console.error('[PROMOTE] Error in promote command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatPromoteBanner([
                    '❌ 𝐏𝐫𝐨𝐦𝐨𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐦𝐨𝐭𝐞 𝐮𝐬𝐞𝐫(𝐬).'
                ], '⚠️ 𝐏𝐑𝐎𝐌𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
        } catch (sendErr) {
            console.error('[PROMOTE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

// --- Automatic Group Promotion Event Handler ---
async function handlePromotionEvent(sock, groupId, participants, author) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !groupId || !Array.isArray(participants) || participants.length === 0) {
            return;
        }

        const cleanParticipants = [...new Set(participants.map(resolveJidString).filter(Boolean))];
        if (cleanParticipants.length === 0) return;

        // Skip participants already announced by promoteCommand in the last few seconds
        const unannouncedParticipants = cleanParticipants.filter(
            (jid) => !consumeRecentCommandPromotion(groupId, jid)
        );
        if (unannouncedParticipants.length === 0) {
            return;
        }

        const promotedLines = unannouncedParticipants.map((jid) => `• ${formatMentionTag(jid)}`);
        const mentionList = [...unannouncedParticipants];

        const authorJid = resolveJidString(author);
        const promotedBy = authorJid ? formatMentionTag(authorJid) : '𝐒𝐲𝐬𝐭𝐞𝐦';
        if (authorJid) {
            mentionList.push(authorJid);
        }

        const bannerLines = [
            `𝐏𝐫𝐨𝐦𝐨𝐭𝐞𝐝 (${unannouncedParticipants.length}) :`,
            ...promotedLines,
            '',
            `𝐏𝐫𝐨𝐦𝐨𝐭𝐞𝐝 𝐁𝐲 : ${promotedBy}`,
            `𝐃𝐚𝐭𝐞        : ${new Date().toLocaleString()}`,
            `𝐁𝐲          : ${botName}`
        ];

        await sock.sendMessage(groupId, {
            text: formatPromoteBanner(bannerLines, '👑 𝐆𝐑𝐎𝐔𝐏 𝐏𝐑𝐎𝐌𝐎𝐓𝐈𝐎𝐍'),
            mentions: [...new Set(mentionList)]
        });
    } catch (error) {
        console.error('[PROMOTE] Error handling promotion event:', error?.message || error);
    }
}

module.exports = { promoteCommand, handlePromotionEvent };
