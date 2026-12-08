/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/groupmanage.js
 * Description : Manages WhatsApp group description, subject/name, and
 *               profile picture in TRESFOR-XD banner style.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isAdmin = require('../lib/isAdmin');
const settings = require('../settings');

function formatGroupManageBanner(lines, headerTag = '🛡️ 𝐆𝐑𝐎𝐔𝐏 𝐌𝐀𝐍𝐀𝐆𝐄') {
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

function cleanupTempFile(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

// --- Verify Group Chat & Admin / Owner Privileges ---
async function ensureGroupAndAdmin(sock, chatId, senderId, message) {
    if (!sock || !chatId) return { ok: false };

    const isGroup = String(chatId).endsWith('@g.us');
    if (!isGroup) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩𝐬.'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐈𝐍𝐅𝐎')
            },
            message ? { quoted: message } : undefined
        );
        return { ok: false };
    }

    const actorJid = senderId || message?.key?.participant || message?.key?.remoteJid;
    const adminStatus = typeof isAdmin === 'function'
        ? await isAdmin(sock, chatId, actorJid)
        : (typeof isAdmin?.isAdmin === 'function' ? await isAdmin.isAdmin(sock, chatId, actorJid) : {});

    if (!adminStatus?.isBotAdmin) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '⚠️ 𝐁𝐨𝐭 𝐍𝐨𝐭 𝐀𝐝𝐦𝐢𝐧',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'
                ], '⚠️ 𝐏𝐄𝐑𝐌𝐈𝐒𝐒𝐈𝐎𝐍 𝐄𝐑𝐑𝐎𝐑')
            },
            message ? { quoted: message } : undefined
        );
        return { ok: false };
    }

    const isOwner = Boolean(message?.key?.fromMe);
    if (!isOwner && !adminStatus?.isSenderAdmin) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '🔒 𝐀𝐝𝐦𝐢𝐧𝐬 𝐎𝐧𝐥𝐲',
                    '𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            },
            message ? { quoted: message } : undefined
        );
        return { ok: false };
    }

    return { ok: true, actorJid };
}

// --- Update Group Description ---
async function setGroupDescription(sock, chatId, senderId, text, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    if (!sock || !chatId || !message?.key) return;

    const check = await ensureGroupAndAdmin(sock, chatId, senderId, message);
    if (!check.ok) return;

    const desc = typeof text === 'string' ? text.trim() : '';
    if (!desc) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '⚠️ 𝐃𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐞𝐭𝐠𝐝𝐞𝐬𝐜 <𝐝𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧>*'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐔𝐒𝐀𝐆𝐄')
            },
            { quoted: message }
        );
        return;
    }

    try {
        await sock.groupUpdateDescription(chatId, desc);
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '✅ 𝐆𝐫𝐨𝐮𝐩 𝐃𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
                    `𝐁𝐲 : ${botName}`
                ], '📝 𝐆𝐑𝐎𝐔𝐏 𝐃𝐄𝐒𝐂')
            },
            { quoted: message }
        );
    } catch (e) {
        console.error('[GROUPMANAGE] setGroupDescription error:', e?.message || e);
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '❌ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐩𝐝𝐚𝐭𝐞 𝐠𝐫𝐨𝐮𝐩 𝐝𝐞𝐬𝐜𝐫𝐢𝐩𝐭𝐢𝐨𝐧.'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐄𝐑𝐑𝐎𝐑')
            },
            { quoted: message }
        );
    }
}

// --- Update Group Name ---
async function setGroupName(sock, chatId, senderId, text, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    if (!sock || !chatId || !message?.key) return;

    const check = await ensureGroupAndAdmin(sock, chatId, senderId, message);
    if (!check.ok) return;

    const name = typeof text === 'string' ? text.trim() : '';
    if (!name) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '⚠️ 𝐆𝐫𝐨𝐮𝐩 𝐍𝐚𝐦𝐞 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐞𝐭𝐠𝐧𝐚𝐦𝐞 <𝐧𝐞𝐰 𝐧𝐚𝐦𝐞>*'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐔𝐒𝐀𝐆𝐄')
            },
            { quoted: message }
        );
        return;
    }

    try {
        await sock.groupUpdateSubject(chatId, name);
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '✅ 𝐆𝐫𝐨𝐮𝐩 𝐍𝐚𝐦𝐞 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
                    `𝐍𝐚𝐦𝐞 : ${name}`,
                    `𝐁𝐲   : ${botName}`
                ], '🏷️ 𝐆𝐑𝐎𝐔𝐏 𝐍𝐀𝐌𝐄')
            },
            { quoted: message }
        );
    } catch (e) {
        console.error('[GROUPMANAGE] setGroupName error:', e?.message || e);
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '❌ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐩𝐝𝐚𝐭𝐞 𝐠𝐫𝐨𝐮𝐩 𝐧𝐚𝐦𝐞.'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐄𝐑𝐑𝐎𝐑')
            },
            { quoted: message }
        );
    }
}

// --- Update Group Profile Photo ---
async function setGroupPhoto(sock, chatId, senderId, message) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    if (!sock || !chatId || !message?.key) return;

    const check = await ensureGroupAndAdmin(sock, chatId, senderId, message);
    if (!check.ok) return;

    const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const imageMessage = quoted?.imageMessage;
    const stickerMessage = quoted?.stickerMessage;
    const mediaMsg = imageMessage || stickerMessage;

    if (!mediaMsg) {
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '⚠️ 𝐈𝐦𝐚𝐠𝐞 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                    '𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞/𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐰𝐢𝐭𝐡 *.𝐬𝐞𝐭𝐠𝐩𝐩*'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐔𝐒𝐀𝐆𝐄')
            },
            { quoted: message }
        );
        return;
    }

    let imgPath = '';
    try {
        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

        const mediaType = stickerMessage ? 'sticker' : 'image';
        const stream = await downloadContentFromMessage(mediaMsg, mediaType);
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }

        const buffer = Buffer.concat(chunks);
        if (buffer.length === 0) {
            throw new Error('Downloaded media buffer is empty');
        }

        imgPath = path.join(tmpDir, `gpp_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
        fs.writeFileSync(imgPath, buffer);

        await sock.updateProfilePicture(chatId, { url: imgPath });
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '✅ 𝐆𝐫𝐨𝐮𝐩 𝐏𝐫𝐨𝐟𝐢𝐥𝐞 𝐏𝐡𝐨𝐭𝐨 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
                    `𝐁𝐲 : ${botName}`
                ], '🖼️ 𝐆𝐑𝐎𝐔𝐏 𝐏𝐇𝐎𝐓𝐎')
            },
            { quoted: message }
        );
    } catch (e) {
        console.error('[GROUPMANAGE] setGroupPhoto error:', e?.message || e);
        await sock.sendMessage(
            chatId,
            {
                text: formatGroupManageBanner([
                    '❌ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐩𝐝𝐚𝐭𝐞 𝐠𝐫𝐨𝐮𝐩 𝐩𝐫𝐨𝐟𝐢𝐥𝐞 𝐩𝐡𝐨𝐭𝐨.'
                ], '⚠️ 𝐆𝐑𝐎𝐔𝐏 𝐄𝐑𝐑𝐎𝐑')
            },
            { quoted: message }
        );
    } finally {
        cleanupTempFile(imgPath);
    }
}

module.exports = {
    setGroupDescription,
    setGroupName,
    setGroupPhoto
};
