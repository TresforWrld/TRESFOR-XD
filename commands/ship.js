/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/ship.js
 * Description : Randomly pairs two distinct group members with WhatsApp
 *               mentions and sends a styled TRESFOR-XD ship banner.
 * ============================================================================ */

const settings = require('../settings');

function formatShipBanner(lines, headerTag = '💘 𝐌𝐀𝐓𝐂𝐇𝐌𝐀𝐊𝐄𝐑') {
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

function formatMention(id) {
    return '@' + String(id || '').split('@')[0].split(':')[0];
}

function pickRandomDistinctPair(participants) {
    const firstIndex = Math.floor(Math.random() * participants.length);
    const firstUser = participants[firstIndex];

    let secondIndex = Math.floor(Math.random() * (participants.length - 1));
    if (secondIndex >= firstIndex) {
        secondIndex += 1;
    }

    return [firstUser, participants[secondIndex]];
}

async function shipCommand(sock, chatId, msg, groupMetadata) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatShipBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐚 𝐠𝐫𝐨𝐮𝐩.'
                ], '⚠️ 𝐒𝐇𝐈𝐏 𝐈𝐍𝐅𝐎')
            }, msg ? { quoted: msg } : undefined);
            return;
        }

        // Use supplied groupMetadata when available, otherwise query Baileys
        const metadata = groupMetadata || (await sock.groupMetadata(chatId));
        const rawParticipants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        const ps = [...new Set(rawParticipants.map((v) => v?.id).filter(Boolean))];

        if (ps.length < 2) {
            await sock.sendMessage(chatId, {
                text: formatShipBanner([
                    '⚠️ 𝐍𝐨𝐭 𝐄𝐧𝐨𝐮𝐠𝐡 𝐌𝐞𝐦𝐛𝐞𝐫𝐬',
                    '𝐀𝐭 𝐥𝐞𝐚𝐬𝐭 𝟐 𝐠𝐫𝐨𝐮𝐩 𝐦𝐞𝐦𝐛𝐞𝐫𝐬 𝐚𝐫𝐞 𝐫𝐞𝐪𝐮𝐢𝐫𝐞𝐝 𝐭𝐨 𝐬𝐡𝐢𝐩.'
                ], '⚠️ 𝐒𝐇𝐈𝐏 𝐈𝐍𝐅𝐎')
            }, msg ? { quoted: msg } : undefined);
            return;
        }

        const [firstUser, secondUser] = pickRandomDistinctPair(ps);
        const compatibility = Math.floor(Math.random() * 51) + 50; // 50% - 100%

        await sock.sendMessage(chatId, {
            text: formatShipBanner([
                `${formatMention(firstUser)} ❤️ ${formatMention(secondUser)}`,
                `𝐂𝐡𝐞𝐦𝐢𝐬𝐭𝐫𝐲 : ${compatibility}%`,
                '𝐂𝐨𝐧𝐠𝐫𝐚𝐭𝐮𝐥𝐚𝐭𝐢𝐨𝐧𝐬 💖🍻',
                `𝐌𝐚𝐭𝐜𝐡𝐞𝐝 𝐛𝐲 : ${botName}`
            ], '💘 𝐍𝐄𝐖 𝐂𝐎𝐔𝐏𝐋𝐄'),
            mentions: [firstUser, secondUser]
        }, msg ? { quoted: msg } : undefined);
    } catch (error) {
        console.error('[SHIP] Error in ship command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatShipBanner([
                    '❌ 𝐒𝐡𝐢𝐩 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐌𝐚𝐤𝐞 𝐬𝐮𝐫𝐞 𝐭𝐡𝐢𝐬 𝐢𝐬 𝐚 𝐠𝐫𝐨𝐮𝐩 𝐚𝐧𝐝 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
                ], '⚠️ 𝐒𝐇𝐈𝐏 𝐄𝐑𝐑𝐎𝐑')
            }, msg ? { quoted: msg } : undefined);
        } catch (sendErr) {
            console.error('[SHIP] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = shipCommand;
