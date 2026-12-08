/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/mute.js
 * Description : Mutes WhatsApp groups permanently or for a set duration, with
 *               automatic unmute and TRESFOR-XD banner formatting.
 * ============================================================================ */

const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

const MAX_TIMEOUT_MS = 2147483647;
const activeMuteTimers = new Map();

function formatMuteBanner(lines, headerTag = '🔇 𝐆𝐑𝐎𝐔𝐏 𝐌𝐔𝐓𝐄') {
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

function clearExistingMuteTimer(chatId) {
    const existing = activeMuteTimers.get(chatId);
    if (existing) {
        clearTimeout(existing);
        activeMuteTimers.delete(chatId);
    }
}

async function muteCommand(sock, chatId, senderId, message, durationInMinutes) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Group Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatMuteBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐌𝐔𝐓𝐄 𝐈𝐍𝐅𝐎')
                },
                { quoted: message }
            );
            return;
        }

        // --- Admin Check ---
        const actorJid = senderId || message.key.participant || message.key.remoteJid;
        const adminCheck = typeof isAdmin === 'function'
            ? await isAdmin(sock, chatId, actorJid)
            : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, actorJid) : {});

        const isBotAdmin = Boolean(adminCheck?.isBotAdmin);
        const isSenderAdmin = Boolean(adminCheck?.isSenderAdmin);

        if (!isBotAdmin) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatMuteBanner([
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
                    text: formatMuteBanner([
                        '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                        '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 𝐦𝐮𝐭𝐞 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                    ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
                },
                { quoted: message }
            );
            return;
        }

        // --- Mute Group & Optional Auto-Unmute ---
        clearExistingMuteTimer(chatId);
        await sock.groupSettingUpdate(chatId, 'announcement');

        const parsedMinutes = Number(durationInMinutes);
        const hasTimedDuration = Number.isFinite(parsedMinutes) && parsedMinutes > 0;

        if (hasTimedDuration) {
            const rawMs = parsedMinutes * 60 * 1000;
            const delayMs = Math.min(rawMs, MAX_TIMEOUT_MS);

            await sock.sendMessage(
                chatId,
                {
                    text: formatMuteBanner([
                        '🔇 𝐆𝐫𝐨𝐮𝐩 𝐌𝐮𝐭𝐞𝐝',
                        `𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${parsedMinutes} 𝐦𝐢𝐧𝐮𝐭𝐞(𝐬)`,
                        `𝐁𝐲       : ${botName}`
                    ], '🔇 𝐆𝐑𝐎𝐔𝐏 𝐌𝐔𝐓𝐄')
                },
                { quoted: message }
            );

            const timer = setTimeout(async () => {
                activeMuteTimers.delete(chatId);
                try {
                    await sock.groupSettingUpdate(chatId, 'not_announcement');
                    await sock.sendMessage(chatId, {
                        text: formatMuteBanner([
                            '🔊 𝐆𝐫𝐨𝐮𝐩 𝐔𝐧𝐦𝐮𝐭𝐞𝐝',
                            '𝐓𝐡𝐞 𝐠𝐫𝐨𝐮𝐩 𝐡𝐚𝐬 𝐛𝐞𝐞𝐧 𝐚𝐮𝐭𝐨𝐦𝐚𝐭𝐢𝐜𝐚𝐥𝐥𝐲 𝐮𝐧𝐦𝐮𝐭𝐞𝐝.',
                            `𝐁𝐲 : ${botName}`
                        ], '🔊 𝐀𝐔𝐓𝐎 𝐔𝐍𝐌𝐔𝐓𝐄')
                    });
                } catch (unmuteError) {
                    console.error('[MUTE] Error unmuting group:', unmuteError?.message || unmuteError);
                }
            }, delayMs);

            if (typeof timer.unref === 'function') {
                timer.unref();
            }
            activeMuteTimers.set(chatId, timer);
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatMuteBanner([
                        '🔇 𝐆𝐫𝐨𝐮𝐩 𝐌𝐮𝐭𝐞𝐝',
                        '𝐎𝐧𝐥𝐲 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐬𝐞𝐧𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞𝐬 𝐧𝐨𝐰.',
                        `𝐁𝐲 : ${botName}`
                    ], '🔇 𝐆𝐑𝐎𝐔𝐏 𝐌𝐔𝐓𝐄')
                },
                { quoted: message }
            );
        }
    } catch (error) {
        console.error('[MUTE] Error muting/unmuting the group:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatMuteBanner([
                        '❌ 𝐌𝐮𝐭𝐞 𝐄𝐫𝐫𝐨𝐫',
                        '𝐀𝐧 𝐞𝐫𝐫𝐨𝐫 𝐨𝐜𝐜𝐮𝐫𝐫𝐞𝐝 𝐰𝐡𝐢𝐥𝐞 𝐦𝐮𝐭𝐢𝐧𝐠/𝐮𝐧𝐦𝐮𝐭𝐢𝐧𝐠 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩.'
                    ], '⚠️ 𝐌𝐔𝐓𝐄 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[MUTE] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = muteCommand;
