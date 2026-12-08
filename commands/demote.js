/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/demote.js
 * Description : Handles manual group admin demotions (.demote) and automatic
 *               group participant demotion events in TRESFOR-XD banner style
 *               without duplicate demotion announcements.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

const RECENT_DEMOTE_TTL_MS = 10000;
const recentCommandDemotions = new Map();

function formatDemoteBanner(lines, headerTag = '⬇️ 𝐆𝐑𝐎𝐔𝐏 𝐃𝐄𝐌𝐎𝐓𝐈𝐎𝐍') {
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

function cleanupExpiredDemotions(now = Date.now()) {
    for (const [key, expiresAt] of recentCommandDemotions.entries()) {
        if (expiresAt <= now) {
            recentCommandDemotions.delete(key);
        }
    }
}

function markCommandDemotions(groupId, jids = []) {
    const now = Date.now();
    cleanupExpiredDemotions(now);
    for (const jid of jids) {
        const userKey = normalizeUserKey(jid);
        if (userKey) {
            recentCommandDemotions.set(`${groupId}:${userKey}`, now + RECENT_DEMOTE_TTL_MS);
        }
    }
}

function consumeRecentCommandDemotion(groupId, jid) {
    const now = Date.now();
    cleanupExpiredDemotions(now);
    const userKey = normalizeUserKey(jid);
    if (!userKey) return false;
    const key = `${groupId}:${userKey}`;
    const expiresAt = recentCommandDemotions.get(key);
    if (expiresAt && expiresAt > now) {
        recentCommandDemotions.delete(key);
        return true;
    }
    return false;
}

// --- Manual Demotion Command (.demote) ---
async function demoteCommand(sock, chatId, mentionedJids, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // First check if it's a group
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatDemoteBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                ], '⚠️ 𝐃𝐄𝐌𝐎𝐓𝐄 𝐈𝐍𝐅𝐎')
            }, { quoted: message });
            return;
        }

        // Check admin status first, before any other operations
        const actorJid = resolveJidString(message.key.participant || message.key.remoteJid);
        try {
            const adminStatus = await isAdmin(sock, chatId, actorJid);

            if (!adminStatus?.isBotAdmin) {
                await sock.sendMessage(chatId, {
                    text: formatDemoteBanner([
                        '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭 𝐭𝐨 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
                }, { quoted: message });
                return;
            }

            if (!adminStatus?.isSenderAdmin) {
                await sock.sendMessage(chatId, {
                    text: formatDemoteBanner([
                        '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                        '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 𝐝𝐞𝐦𝐨𝐭𝐞 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
                }, { quoted: message });
                return;
            }
        } catch (adminError) {
            console.error('[DEMOTE] Error checking admin status:', adminError?.message || adminError);
            await sock.sendMessage(chatId, {
                text: formatDemoteBanner([
                    '❌ 𝐀𝐝𝐦𝐢𝐧 𝐂𝐡𝐞𝐜𝐤 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐬𝐮𝐫𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐢𝐬 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐨𝐟 𝐭𝐡𝐢𝐬 𝐠𝐫𝐨𝐮𝐩.'
                ], '⚠️ 𝐃𝐄𝐌𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: message });
            return;
        }

        let userToDemote = [];

        // Check for mentioned users
        if (Array.isArray(mentionedJids) && mentionedJids.length > 0) {
            userToDemote = mentionedJids.map(resolveJidString).filter(Boolean);
        }
        // Check for replied message
        else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
            const quotedParticipant = resolveJidString(message.message.extendedTextMessage.contextInfo.participant);
            if (quotedParticipant) userToDemote = [quotedParticipant];
        }

        userToDemote = [...new Set(userToDemote)];

        if (userToDemote.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatDemoteBanner([
                    '⚠️ 𝐓𝐚𝐫𝐠𝐞𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐭𝐡𝐞 𝐮𝐬𝐞𝐫 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐝𝐞𝐦𝐨𝐭𝐞.'
                ], '⚠️ 𝐃𝐄𝐌𝐎𝐓𝐄 𝐔𝐒𝐀𝐆𝐄')
            }, { quoted: message });
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        // Mark before updating so an immediate group-participants.update event doesn't duplicate
        markCommandDemotions(chatId, userToDemote);
        await sock.groupParticipantsUpdate(chatId, userToDemote, 'demote');

        await new Promise((resolve) => setTimeout(resolve, 1000));

        const demotedLines = userToDemote.map((jid) => `• ${formatMentionTag(jid)}`);
        const mentionList = [...new Set([...userToDemote, actorJid].filter(Boolean))];

        const bannerLines = [
            `𝐃𝐞𝐦𝐨𝐭𝐞𝐝 (${userToDemote.length}) :`,
            ...demotedLines,
            '',
            `𝐃𝐞𝐦𝐨𝐭𝐞𝐝 𝐁𝐲 : ${actorJid ? formatMentionTag(actorJid) : botName}`,
            `𝐃𝐚𝐭𝐞       : ${new Date().toLocaleString()}`,
            `𝐁𝐲         : ${botName}`
        ];

        await sock.sendMessage(chatId, {
            text: formatDemoteBanner(bannerLines, '⬇️ 𝐆𝐑𝐎𝐔𝐏 𝐃𝐄𝐌𝐎𝐓𝐈𝐎𝐍'),
            mentions: mentionList
        }, { quoted: message });
    } catch (error) {
        console.error('[DEMOTE] Error in demote command:', error?.message || error);
        if (error?.data === 429) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            try {
                await sock.sendMessage(chatId, {
                    text: formatDemoteBanner([
                        '⏰ 𝐑𝐚𝐭𝐞 𝐋𝐢𝐦𝐢𝐭',
                        '𝐑𝐚𝐭𝐞 𝐥𝐢𝐦𝐢𝐭 𝐫𝐞𝐚𝐜𝐡𝐞𝐝. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐢𝐧 𝐚 𝐟𝐞𝐰 𝐬𝐞𝐜𝐨𝐧𝐝𝐬.'
                    ], '⚠️ 𝐃𝐄𝐌𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                }, { quoted: message });
            } catch (retryError) {
                console.error('[DEMOTE] Error sending retry message:', retryError?.message || retryError);
            }
        } else {
            try {
                await sock.sendMessage(chatId, {
                    text: formatDemoteBanner([
                        '❌ 𝐃𝐞𝐦𝐨𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐞𝐦𝐨𝐭𝐞 𝐮𝐬𝐞𝐫(𝐬). 𝐂𝐡𝐞𝐜𝐤 𝐛𝐨𝐭 𝐚𝐝𝐦𝐢𝐧 𝐩𝐞𝐫𝐦𝐢𝐬𝐬𝐢𝐨𝐧𝐬.'
                    ], '⚠️ 𝐃𝐄𝐌𝐎𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                }, { quoted: message });
            } catch (sendError) {
                console.error('[DEMOTE] Error sending error message:', sendError?.message || sendError);
            }
        }
    }
}

// --- Automatic Group Demotion Event Handler ---
async function handleDemotionEvent(sock, groupId, participants, author) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !groupId || !Array.isArray(participants) || participants.length === 0) {
            return;
        }

        const cleanParticipants = [...new Set(participants.map(resolveJidString).filter(Boolean))];
        if (cleanParticipants.length === 0) return;

        // Skip participants already announced by demoteCommand in the last few seconds
        const unannouncedParticipants = cleanParticipants.filter(
            (jid) => !consumeRecentCommandDemotion(groupId, jid)
        );
        if (unannouncedParticipants.length === 0) {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        const demotedLines = unannouncedParticipants.map((jid) => `• ${formatMentionTag(jid)}`);
        const mentionList = [...unannouncedParticipants];

        const authorJid = resolveJidString(author);
        const demotedBy = authorJid ? formatMentionTag(authorJid) : '𝐒𝐲𝐬𝐭𝐞𝐦';
        if (authorJid) {
            mentionList.push(authorJid);
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        const bannerLines = [
            `𝐃𝐞𝐦𝐨𝐭𝐞𝐝 (${unannouncedParticipants.length}) :`,
            ...demotedLines,
            '',
            `𝐃𝐞𝐦𝐨𝐭𝐞𝐝 𝐁𝐲 : ${demotedBy}`,
            `𝐃𝐚𝐭𝐞       : ${new Date().toLocaleString()}`,
            `𝐁𝐲         : ${botName}`
        ];

        await sock.sendMessage(groupId, {
            text: formatDemoteBanner(bannerLines, '⬇️ 𝐆𝐑𝐎𝐔𝐏 𝐃𝐄𝐌𝐎𝐓𝐈𝐎𝐍'),
            mentions: [...new Set(mentionList)]
        });
    } catch (error) {
        console.error('[DEMOTE] Error handling demotion event:', error?.message || error);
        if (error?.data === 429) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
        }
    }
}

module.exports = { demoteCommand, handleDemotionEvent };
