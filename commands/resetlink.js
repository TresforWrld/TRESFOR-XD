/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/resetlink.js
 * Description : Revokes and regenerates a WhatsApp group invite link after
 *               verifying group context, sender admin status, and bot admin status.
 * ============================================================================ */

const settings = require('../settings');

function formatResetLinkBanner(lines, headerTag = '🔗 𝐆𝐑𝐎𝐔𝐏 𝐈𝐍𝐕𝐈𝐓𝐄') {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function normalizeUserId(jid = '') {
    return String(jid || '').split(':')[0].split('@')[0].trim();
}

function isParticipantAdmin(participants = [], targetId = '') {
    const targetNum = normalizeUserId(targetId);
    if (!targetNum) return false;

    return participants.some((p) => {
        if (!p || !p.admin) return false;
        const candidates = [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean);
        return candidates.some((c) => c === targetId || normalizeUserId(c) === targetNum);
    });
}

async function resetlinkCommand(sock, chatId, senderId) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        // --- Group Context Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatResetLinkBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐚 𝐠𝐫𝐨𝐮𝐩.'
                ], '⚠️ 𝐈𝐍𝐕𝐈𝐓𝐄 𝐈𝐍𝐅𝐎')
            });
            return;
        }

        const groupMetadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];

        // --- Sender & Bot Admin Verification ---
        const senderIsAdmin = isParticipantAdmin(participants, senderId);
        const rawBotId = sock?.user?.id || sock?.user?.lid || '';
        const botId = rawBotId ? `${rawBotId.split(':')[0].split('@')[0]}@s.whatsapp.net` : '';
        const botIsAdmin = isParticipantAdmin(participants, botId) || isParticipantAdmin(participants, rawBotId);

        if (!senderIsAdmin) {
            await sock.sendMessage(chatId, {
                text: formatResetLinkBanner([
                    '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                    '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            });
            return;
        }

        if (!botIsAdmin) {
            await sock.sendMessage(chatId, {
                text: formatResetLinkBanner([
                    '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                    '𝐁𝐨𝐭 𝐦𝐮𝐬𝐭 𝐛𝐞 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐭𝐨 𝐫𝐞𝐬𝐞𝐭 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩 𝐥𝐢𝐧𝐤.'
                ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
            });
            return;
        }

        // --- Revoke Old Link & Send New Invite ---
        const newCode = await sock.groupRevokeInvite(chatId);
        if (!newCode) {
            throw new Error('groupRevokeInvite returned an empty invite code');
        }

        await sock.sendMessage(chatId, {
            text: formatResetLinkBanner([
                '✅ 𝐆𝐫𝐨𝐮𝐩 𝐋𝐢𝐧𝐤 𝐑𝐞𝐬𝐞𝐭',
                `𝐆𝐫𝐨𝐮𝐩 : ${groupMetadata?.subject || 'Group Chat'}`,
                `𝐋𝐢𝐧𝐤  : https://chat.whatsapp.com/${newCode}`,
                `𝐁𝐲    : ${botName}`
            ], '🔗 𝐍𝐄𝐖 𝐈𝐍𝐕𝐈𝐓𝐄 𝐋𝐈𝐍𝐊')
        });
    } catch (error) {
        console.error('[RESETLINK] Error in resetlink command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatResetLinkBanner([
                    '❌ 𝐑𝐞𝐬𝐞𝐭 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐫𝐞𝐬𝐞𝐭 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩 𝐥𝐢𝐧𝐤.',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐬𝐡𝐨𝐫𝐭𝐥𝐲.'
                ], '⚠️ 𝐈𝐍𝐕𝐈𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
            });
        } catch (sendErr) {
            console.error('[RESETLINK] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = resetlinkCommand;
