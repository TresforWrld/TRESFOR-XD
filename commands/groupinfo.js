/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/groupinfo.js
 * Description : Displays WhatsApp group metadata, owner, admins, and
 *               description in TRESFOR-XD banner style with group photo.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');

const DEFAULT_GROUP_IMAGE = 'https://i.imgur.com/2wzGhpF.jpeg';

function formatGroupInfoBanner(lines, headerTag = 'ℹ️ 𝐆𝐑𝐎𝐔𝐏 𝐈𝐍𝐅𝐎') {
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

function resolveJid(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.id || raw.jid || raw.lid || raw.phoneNumber || '').trim();
    }
    return String(raw).trim();
}

function extractUserNumber(jid) {
    const clean = resolveJid(jid);
    if (!clean) return '';
    const beforeAt = clean.includes('@') ? clean.split('@')[0] : clean;
    return beforeAt.includes(':') ? beforeAt.split(':')[0] : beforeAt;
}

function getFallbackImageSource() {
    const localBotImg = path.join(__dirname, '../assets/bot_image.jpg');
    if (fs.existsSync(localBotImg)) {
        return fs.readFileSync(localBotImg);
    }
    return DEFAULT_GROUP_IMAGE;
}

async function groupInfoCommand(sock, chatId, msg) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId) return;

        // --- Group Chat Check ---
        if (!String(chatId).endsWith('@g.us')) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGroupInfoBanner([
                        '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                        '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                    ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐈𝐍𝐅𝐎')
                },
                msg?.key ? { quoted: msg } : undefined
            );
            return;
        }

        // --- Fetch Group Metadata ---
        const groupMetadata = await sock.groupMetadata(chatId);

        // --- Fetch Group Profile Picture ---
        let imagePayload;
        try {
            const ppUrl = await sock.profilePictureUrl(chatId, 'image');
            imagePayload = ppUrl ? { url: ppUrl } : getFallbackImageSource();
        } catch (_) {
            const fallback = getFallbackImageSource();
            imagePayload = Buffer.isBuffer(fallback) ? fallback : { url: fallback };
        }

        // --- Resolve Participants, Admins & Owner ---
        const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : [];
        const groupAdmins = participants.filter((p) => Boolean(p?.admin));

        const adminJids = groupAdmins
            .map((v) => resolveJid(v.id || v.jid || v.lid))
            .filter(Boolean);

        const adminLines = adminJids.length > 0
            ? adminJids.map((jid, i) => `${i + 1}. @${extractUserNumber(jid) || 'admin'}`)
            : ['𝐍𝐨 𝐚𝐝𝐦𝐢𝐧𝐬 𝐟𝐨𝐮𝐧𝐝'];

        const superAdmin = groupAdmins.find((p) => p?.admin === 'superadmin');
        const ownerJid = resolveJid(
            groupMetadata?.owner ||
            (superAdmin && (superAdmin.id || superAdmin.jid || superAdmin.lid)) ||
            `${String(chatId).split('-')[0]}@s.whatsapp.net`
        );
        const ownerNumber = extractUserNumber(ownerJid) || 'unknown';

        const subject = groupMetadata?.subject || 'Unknown Group';
        const desc = typeof groupMetadata?.desc === 'string'
            ? groupMetadata.desc.trim()
            : (groupMetadata?.desc?.toString?.() || '').trim();

        const mentions = [...new Set([...adminJids, ownerJid].filter(Boolean))];

        // --- Build Banner Info ---
        const text = formatGroupInfoBanner([
            `𝐈𝐃      : ${groupMetadata?.id || chatId}`,
            `𝐍𝐀𝐌𝐄    : ${subject}`,
            `𝐌𝐄𝐌𝐁𝐄𝐑𝐒 : ${participants.length}`,
            `𝐎𝐖𝐍𝐄𝐑   : @${ownerNumber}`,
            `𝐀𝐃𝐌𝐈𝐍𝐒 (${adminJids.length}) :`,
            ...adminLines,
            '',
            `𝐃𝐄𝐒𝐂𝐑𝐈𝐏𝐓𝐈𝐎𝐍 : ${desc || '𝐍𝐨 𝐝𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧'}`,
            `𝐁𝐘      : ${botName}`
        ], 'ℹ️ 𝐆𝐑𝐎𝐔𝐏 𝐈𝐍𝐅𝐎');

        await sock.sendMessage(
            chatId,
            {
                image: imagePayload,
                caption: text,
                mentions
            },
            msg?.key ? { quoted: msg } : undefined
        );
    } catch (error) {
        console.error('[GROUPINFO] Error in groupinfo command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatGroupInfoBanner([
                        '❌ 𝐆𝐫𝐨𝐮𝐩 𝐈𝐧𝐟𝐨 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐠𝐞𝐭 𝐠𝐫𝐨𝐮𝐩 𝐢𝐧𝐟𝐨!'
                    ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐄𝐑𝐑𝐎𝐑')
                },
                msg?.key ? { quoted: msg } : undefined
            );
        } catch (sendErr) {
            console.error('[GROUPINFO] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = groupInfoCommand;
