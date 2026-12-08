/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/setpp.js
 * Description : Updates the bot's WhatsApp profile picture from a replied
 *               image or sticker in TRESFOR-XD banner format.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');

function formatSetppBanner(lines, headerTag = '🖼️ 𝐏𝐑𝐎𝐅𝐈𝐋𝐄 𝐏𝐈𝐂𝐓𝐔𝐑𝐄') {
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

function getBotJid(sock) {
    const rawId = sock?.user?.id || '';
    if (!rawId) return '';
    return rawId.includes(':') ? `${rawId.split(':')[0]}@s.whatsapp.net` : rawId;
}

async function setProfilePicture(sock, chatId, msg) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    let imagePath = null;

    try {
        if (!sock || !chatId || !msg?.key) return;

        // --- Permission Check ---
        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, {
                text: formatSetppBanner([
                    '🔒 𝐎𝐰𝐧𝐞𝐫 / 𝐒𝐮𝐝𝐨 𝐎𝐧𝐥𝐲',
                    '𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐢𝐬 𝐨𝐧𝐥𝐲 𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 𝐟𝐨𝐫 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫.'
                ], '⚠️ 𝐀𝐂𝐂𝐄𝐒𝐒 𝐃𝐄𝐍𝐈𝐄𝐃')
            }, { quoted: msg });
            return;
        }

        // --- Quoted Media Validation ---
        const quotedMessage = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quotedMessage) {
            await sock.sendMessage(chatId, {
                text: formatSetppBanner([
                    '⚠️ 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐈𝐦𝐚𝐠𝐞',
                    '𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐰𝐢𝐭𝐡 *.𝐬𝐞𝐭𝐩𝐩*.'
                ], '🖼️ 𝐏𝐑𝐎𝐅𝐈𝐋𝐄 𝐏𝐈𝐂𝐓𝐔𝐑𝐄')
            }, { quoted: msg });
            return;
        }

        const isSticker = Boolean(quotedMessage.stickerMessage && !quotedMessage.imageMessage);
        const mediaMessage = quotedMessage.imageMessage || quotedMessage.stickerMessage;

        if (!mediaMessage) {
            await sock.sendMessage(chatId, {
                text: formatSetppBanner([
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐌𝐞𝐝𝐢𝐚',
                    '𝐓𝐡𝐞 𝐫𝐞𝐩𝐥𝐢𝐞𝐝 𝐦𝐞𝐬𝐬𝐚𝐠𝐞 𝐦𝐮𝐬𝐭 𝐜𝐨𝐧𝐭𝐚𝐢𝐧 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐬𝐭𝐢𝐜𝐤𝐞𝐫.'
                ], '⚠️ 𝐏𝐑𝐎𝐅𝐈𝐋𝐄 𝐏𝐈𝐂𝐓𝐔𝐑𝐄')
            }, { quoted: msg });
            return;
        }

        // --- Download & Save Temporary File ---
        const tempDir = path.join(process.cwd(), 'temp');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }

        const mediaType = isSticker ? 'sticker' : 'image';
        const stream = await downloadContentFromMessage(mediaMessage, mediaType);
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const buffer = Buffer.concat(chunks);

        if (!buffer.length) {
            throw new Error('Downloaded media buffer is empty');
        }

        imagePath = path.join(tempDir, `profile_${Date.now()}.jpg`);
        fs.writeFileSync(imagePath, buffer);

        // --- Apply Profile Picture ---
        const targetJid = getBotJid(sock) || sock.user?.id;
        await sock.updateProfilePicture(targetJid, { url: imagePath });

        await sock.sendMessage(chatId, {
            text: formatSetppBanner([
                '✅ 𝐏𝐫𝐨𝐟𝐢𝐥𝐞 𝐏𝐢𝐜𝐭𝐮𝐫𝐞 𝐔𝐩𝐝𝐚𝐭𝐞𝐝',
                `𝐔𝐩𝐝𝐚𝐭𝐞𝐝 𝐛𝐲 : ${botName}`
            ], '🖼️ 𝐏𝐑𝐎𝐅𝐈𝐋𝐄 𝐏𝐈𝐂𝐓𝐔𝐑𝐄')
        }, { quoted: msg });
    } catch (error) {
        console.error('[SETPP] Error in setpp command:', error?.message || error);
        try {
            await sock.sendMessage(chatId, {
                text: formatSetppBanner([
                    '❌ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝',
                    '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐩𝐝𝐚𝐭𝐞 𝐛𝐨𝐭 𝐩𝐫𝐨𝐟𝐢𝐥𝐞 𝐩𝐢𝐜𝐭𝐮𝐫𝐞.'
                ], '⚠️ 𝐏𝐑𝐎𝐅𝐈𝐋𝐄 𝐄𝐑𝐑𝐎𝐑')
            }, { quoted: msg });
        } catch (sendErr) {
            console.error('[SETPP] Error reply failed:', sendErr?.message || sendErr);
        }
    } finally {
        if (imagePath && fs.existsSync(imagePath)) {
            try {
                fs.unlinkSync(imagePath);
            } catch {
                // Ignore temp file cleanup errors
            }
        }
    }
}

module.exports = setProfilePicture;
