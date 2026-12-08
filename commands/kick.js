/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/kick.js
 * Description : Removes mentioned or quoted group members with admin/owner
 *               checks, bot self-kick protection, and TRESFOR-XD banner style.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

function formatKickBanner(lines, headerTag = '👢 𝐆𝐑𝐎𝐔𝐏 𝐊𝐈𝐂𝐊') {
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

function extractNumericId(raw) {
    const str = resolveJidString(raw);
    if (!str) return '';
    const beforeAt = str.includes('@') ? str.split('@')[0] : str;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function formatMentionTag(jid) {
    const num = extractNumericId(jid);
    return num ? `@${num}` : '@user';
}

async function kickCommand(sock, chatId, senderId, mentionedJids, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Group Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        // --- Owner / Admin Check ---
        const isOwner = Boolean(message.key.fromMe);
        const actorJid = resolveJidString(senderId || message.key.participant || message.key.remoteJid);

        if (!isOwner) {
            const adminCheck = typeof isAdmin === 'function'
                ? await isAdmin(sock, chatId, actorJid)
                : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, actorJid) : {});

            const isBotAdmin = Boolean(adminCheck?.isBotAdmin);
            const isSenderAdmin = Boolean(adminCheck?.isSenderAdmin);

            if (!isBotAdmin) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatKickBanner([
                            '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                            '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'
                        ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
                    },
                    { quoted: message }
                );
                return;
            }

            if (!isSenderAdmin) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatKickBanner([
                            '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                            '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 𝐤𝐢𝐜𝐤 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                        ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
                    },
                    { quoted: message }
                );
                return;
            }
        }

        // --- Target Selection ---
        let usersToKick = [];
        if (Array.isArray(mentionedJids) && mentionedJids.length > 0) {
            usersToKick = mentionedJids.map(resolveJidString).filter(Boolean);
        } else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
            const quotedParticipant = resolveJidString(message.message.extendedTextMessage.contextInfo.participant);
            if (quotedParticipant) usersToKick = [quotedParticipant];
        }

        usersToKick = [...new Set(usersToKick)];

        if (usersToKick.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '⚠️ 𝐓𝐚𝐫𝐠𝐞𝐭 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐞𝐧𝐭𝐢𝐨𝐧 𝐭𝐡𝐞 𝐮𝐬𝐞𝐫 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐭𝐡𝐞𝐢𝐫 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐭𝐨 𝐤𝐢𝐜𝐤!'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        // --- Bot Self-Kick Guard ---
        const botId = resolveJidString(sock.user?.id || '');
        const botLid = resolveJidString(sock.user?.lid || '');
        const botPhoneNumber = extractNumericId(botId);
        const botIdFormatted = botPhoneNumber ? `${botPhoneNumber}@s.whatsapp.net` : '';
        const botLidNumeric = extractNumericId(botLid);
        const botLidWithoutSuffix = botLid.includes('@') ? botLid.split('@')[0] : botLid;

        const metadata = await sock.groupMetadata(chatId);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];

        const isTryingToKickBot = usersToKick.some((userId) => {
            const userPhoneNumber = extractNumericId(userId);
            const userLidNumeric = userId.includes('@lid') ? extractNumericId(userId) : '';

            const directMatch = (
                (botId && userId === botId) ||
                (botLid && userId === botLid) ||
                (botIdFormatted && userId === botIdFormatted) ||
                (botPhoneNumber && userPhoneNumber === botPhoneNumber) ||
                (userLidNumeric && botLidNumeric && userLidNumeric === botLidNumeric)
            );

            if (directMatch) return true;

            return participants.some((p) => {
                const pPhoneNumber = p?.phoneNumber ? extractNumericId(p.phoneNumber) : '';
                const pId = p?.id ? extractNumericId(p.id) : '';
                const pLid = p?.lid ? (p.lid.includes('@') ? p.lid.split('@')[0] : p.lid) : '';
                const pFullId = resolveJidString(p?.id);
                const pFullLid = resolveJidString(p?.lid);
                const pLidNumeric = pLid ? extractNumericId(pLid) : '';

                const isThisParticipantBot = (
                    (botId && pFullId === botId) ||
                    (botLid && pFullLid === botLid) ||
                    (botLidNumeric && pLidNumeric && pLidNumeric === botLidNumeric) ||
                    (botPhoneNumber && pPhoneNumber && pPhoneNumber === botPhoneNumber) ||
                    (botPhoneNumber && pId && pId === botPhoneNumber) ||
                    (botIdFormatted && p?.phoneNumber === botIdFormatted) ||
                    (botLidWithoutSuffix && pLid && botLidWithoutSuffix === pLid)
                );

                if (!isThisParticipantBot) return false;

                return (
                    (pFullId && userId === pFullId) ||
                    (pFullLid && userId === pFullLid) ||
                    (pPhoneNumber && userPhoneNumber === pPhoneNumber) ||
                    (pId && userPhoneNumber === pId) ||
                    (p?.phoneNumber && userId === p.phoneNumber) ||
                    (pLid && userLidNumeric && userLidNumeric === pLidNumeric)
                );
            });
        });

        if (isTryingToKickBot) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '🤖 𝐂𝐚𝐧𝐧𝐨𝐭 𝐊𝐢𝐜𝐤 𝐁𝐨𝐭',
                        '𝐈 𝐜𝐚𝐧\'𝐭 𝐤𝐢𝐜𝐤 𝐦𝐲𝐬𝐞𝐥𝐟!'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐆𝐔𝐀𝐑𝐃')
                },
                { quoted: message }
            );
            return;
        }

        // --- Execute Kick ---
        await sock.groupParticipantsUpdate(chatId, usersToKick, 'remove');

        const kickedLines = usersToKick.map((jid) => `• ${formatMentionTag(jid)}`);
        await sock.sendMessage(
            chatId,
            {
                text: formatKickBanner([
                    `𝐊𝐢𝐜𝐤𝐞𝐝 (${usersToKick.length}) :`,
                    ...kickedLines,
                    '',
                    `𝐊𝐢𝐜𝐤𝐞𝐝 𝐁𝐲 : ${actorJid ? formatMentionTag(actorJid) : botName}`,
                    `𝐃𝐚𝐭𝐞      : ${new Date().toLocaleString()}`,
                    `𝐁𝐲        : ${botName}`
                ], '👢 𝐆𝐑𝐎𝐔𝐏 𝐊𝐈𝐂𝐊'),
                mentions: usersToKick
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[KICK] Error in kick command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatKickBanner([
                        '❌ 𝐊𝐢𝐜𝐤 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐤𝐢𝐜𝐤 𝐮𝐬𝐞𝐫(𝐬). 𝐂𝐡𝐞𝐜𝐤 𝐛𝐨𝐭 𝐚𝐝𝐦𝐢𝐧 𝐩𝐞𝐫𝐦𝐢𝐬𝐬𝐢𝐨𝐧𝐬.'
                    ], '⚠️ 𝐊𝐈𝐂𝐊 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[KICK] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = kickCommand;
