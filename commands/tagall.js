const isAdmin = require('../lib/isAdmin');

function formatTagAllBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractCommandMessage(message) {
    const raw = (
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        ''
    ).trim();

    if (!raw) return '';
    const spaceIdx = raw.indexOf(' ');
    if (spaceIdx === -1) return '';
    return raw.slice(spaceIdx + 1).trim();
}

function getParticipantJid(participant) {
    return participant?.phoneNumber || participant?.id || participant?.lid || '';
}

async function tagAllCommand(sock, chatId, senderId, message) {
    try {
        if (!String(chatId || '').endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatTagAllBanner(['❌ 𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩 𝐜𝐡𝐚𝐭𝐬.'])
            }, { quoted: message });
            return;
        }

        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

        if (!isBotAdmin) {
            await sock.sendMessage(chatId, {
                text: formatTagAllBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'])
            }, { quoted: message });
            return;
        }

        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, {
                text: formatTagAllBanner(['❌ 𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 *.𝐭𝐚𝐠𝐚𝐥𝐥* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'])
            }, { quoted: message });
            return;
        }

        const groupMetadata = await sock.groupMetadata(chatId);
        const participants = groupMetadata?.participants || [];

        const uniqueMembers = [...new Set(
            participants.map(getParticipantJid).filter(Boolean)
        )];

        if (uniqueMembers.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatTagAllBanner([
                    '🔊 𝐓𝐚𝐠 𝐀𝐥𝐥',
                    '𝐍𝐨 𝐩𝐚𝐫𝐭𝐢𝐜𝐢𝐩𝐚𝐧𝐭𝐬 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩.'
                ])
            }, { quoted: message });
            return;
        }

        const extraNote = extractCommandMessage(message);
        const mentionLines = uniqueMembers.map((jid, idx) => `${idx + 1}. @${jid.split('@')[0]}`);

        const bannerLines = [
            '🔊 𝐇𝐞𝐥𝐥𝐨 𝐄𝐯𝐞𝐫𝐲𝐨𝐧𝐞',
            ...(extraNote ? [`𝐍𝐨𝐭𝐞  : ${extraNote}`] : []),
            `𝐓𝐨𝐭𝐚𝐥 : ${uniqueMembers.length}`,
            ...mentionLines
        ];

        await sock.sendMessage(chatId, {
            text: formatTagAllBanner(bannerLines),
            mentions: uniqueMembers
        }, { quoted: message });
    } catch (error) {
        console.error('[TAGALL] Error in tagall command:', error);
        await sock.sendMessage(chatId, {
            text: formatTagAllBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐭𝐚𝐠 𝐚𝐥𝐥 𝐦𝐞𝐦𝐛𝐞𝐫𝐬.'])
        }, { quoted: message });
    }
}

module.exports = tagAllCommand;
