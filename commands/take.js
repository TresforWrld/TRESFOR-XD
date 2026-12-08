const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const webp = require('node-webpmux');
const crypto = require('crypto');

function formatTakeBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function buildQuotedStickerKey(chatId, message) {
    const contextInfo = message?.message?.extendedTextMessage?.contextInfo || {};
    const stanzaId = contextInfo.stanzaId;
    if (!stanzaId) return null;

    const isGroup = String(chatId || '').endsWith('@g.us');
    const participant = contextInfo.participant || (isGroup ? undefined : undefined);

    return {
        remoteJid: chatId,
        id: stanzaId,
        ...(participant ? { participant } : {})
    };
}

async function takeCommand(sock, chatId, message, args = []) {
    try {
        const quotedMessage = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        if (!quotedMessage?.stickerMessage) {
            await sock.sendMessage(chatId, {
                text: formatTakeBanner([
                    '❌ 𝐑𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐰𝐢𝐭𝐡 *.𝐭𝐚𝐤𝐞 <𝐩𝐚𝐜𝐤𝐧𝐚𝐦𝐞>*.',
                    '𝐄𝐱𝐚𝐦𝐩𝐥𝐞: .𝐭𝐚𝐤𝐞 𝐀𝐧𝐢𝐦𝐞 𝐏𝐚𝐜𝐤'
                ])
            }, { quoted: message });
            return;
        }

        const customPack = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
        const packname = customPack || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
        const author = '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

        const quotedKey = buildQuotedStickerKey(chatId, message);
        if (!quotedKey) {
            await sock.sendMessage(chatId, {
                text: formatTakeBanner([
                    '❌ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐫𝐞𝐚𝐝 𝐭𝐡𝐞 𝐫𝐞𝐩𝐥𝐢𝐞𝐝 𝐬𝐭𝐢𝐜𝐤𝐞𝐫 𝐫𝐞𝐟𝐞𝐫𝐞𝐧𝐜𝐞.'
                ])
            }, { quoted: message });
            return;
        }

        const stickerBuffer = await downloadMediaMessage(
            {
                key: quotedKey,
                message: quotedMessage
            },
            'buffer',
            {},
            {
                logger: console,
                reuploadRequest: sock.updateMediaMessage
            }
        );

        if (!stickerBuffer || !Buffer.isBuffer(stickerBuffer) || stickerBuffer.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatTakeBanner([
                    '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐬𝐭𝐢𝐜𝐤𝐞𝐫.'
                ])
            }, { quoted: message });
            return;
        }

        const img = new webp.Image();
        await img.load(stickerBuffer);

        const json = {
            'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': packname,
            'sticker-pack-publisher': author,
            'emojis': ['🌹', '❄️']
        };

        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x16, 0x00, 0x00, 0x00
        ]);
        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;

        const finalBuffer = await img.save(null);

        await sock.sendMessage(chatId, {
            sticker: finalBuffer
        }, {
            quoted: message
        });
    } catch (error) {
        console.error('[TAKE] Sticker processing error:', error);
        await sock.sendMessage(chatId, {
            text: formatTakeBanner([
                '❌ 𝐄𝐫𝐫𝐨𝐫 𝐩𝐫𝐨𝐜𝐞𝐬𝐬𝐢𝐧𝐠 𝐬𝐭𝐢𝐜𝐤𝐞𝐫.'
            ])
        }, { quoted: message });
    }
}

module.exports = takeCommand;
