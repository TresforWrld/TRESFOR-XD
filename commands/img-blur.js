/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/img-blur.js
 * Description : Blurs a replied or attached image using Sharp and sends it
 *               in TRESFOR-XD banner style without newsletter metadata.
 * ============================================================================ */

const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const sharp = require('sharp');
const settings = require('../settings');

function formatBlurBanner(lines, headerTag = '🌫️ 𝐈𝐌𝐀𝐆𝐄 𝐁𝐋𝐔𝐑') {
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

function extractImageMessage(message, quotedMessage) {
    if (quotedMessage?.imageMessage) {
        return quotedMessage.imageMessage;
    }
    if (quotedMessage?.message?.imageMessage) {
        return quotedMessage.message.imageMessage;
    }
    const contextQuoted = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (contextQuoted?.imageMessage) {
        return contextQuoted.imageMessage;
    }
    return null;
}

async function blurCommand(sock, chatId, message, quotedMessage) {
    const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

    try {
        if (!sock || !chatId || !message?.key) return;

        // --- Resolve Target Image ---
        let imageBuffer;
        const targetImageMsg = extractImageMessage(message, quotedMessage);
        const hasQuotedContext = Boolean(
            quotedMessage || message.message?.extendedTextMessage?.contextInfo?.quotedMessage
        );

        if (hasQuotedContext) {
            if (!targetImageMsg) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBlurBanner([
                            '⚠️ 𝐍𝐨 𝐈𝐦𝐚𝐠𝐞 𝐅𝐨𝐮𝐧𝐝',
                            '𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐦𝐞𝐬𝐬𝐚𝐠𝐞.'
                        ], '⚠️ 𝐁𝐋𝐔𝐑 𝐔𝐒𝐀𝐆𝐄')
                    },
                    { quoted: message }
                );
                return;
            }

            const quotedWrapper = {
                key: message.message?.extendedTextMessage?.contextInfo?.stanzaId
                    ? {
                        remoteJid: chatId,
                        id: message.message.extendedTextMessage.contextInfo.stanzaId,
                        participant: message.message.extendedTextMessage.contextInfo.participant
                    }
                    : message.key,
                message: {
                    imageMessage: targetImageMsg
                }
            };

            imageBuffer = await downloadMediaMessage(quotedWrapper, 'buffer', {}, {});
        } else if (message.message?.imageMessage) {
            imageBuffer = await downloadMediaMessage(message, 'buffer', {}, {});
        } else {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBlurBanner([
                        '⚠️ 𝐈𝐦𝐚𝐠𝐞 𝐑𝐞𝐪𝐮𝐢𝐫𝐞𝐝',
                        '𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐬𝐞𝐧𝐝 𝐚𝐧 𝐢𝐦𝐚𝐠𝐞 𝐰𝐢𝐭𝐡 *.𝐛𝐥𝐮𝐫*'
                    ], '⚠️ 𝐁𝐋𝐔𝐑 𝐔𝐒𝐀𝐆𝐄')
                },
                { quoted: message }
            );
            return;
        }

        if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
            throw new Error('Empty image buffer downloaded');
        }

        // --- Resize & Apply Blur ---
        const resizedImage = await sharp(imageBuffer)
            .resize(800, 800, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .jpeg({ quality: 80 })
            .toBuffer();

        const blurredImage = await sharp(resizedImage)
            .blur(10)
            .toBuffer();

        // --- Send Blurred Image ---
        await sock.sendMessage(
            chatId,
            {
                image: blurredImage,
                caption: formatBlurBanner([
                    '✅ 𝐈𝐦𝐚𝐠𝐞 𝐁𝐥𝐮𝐫𝐫𝐞𝐝 𝐒𝐮𝐜𝐜𝐞𝐬𝐬𝐟𝐮𝐥𝐥𝐲',
                    '𝐑𝐚𝐝𝐢𝐮𝐬 : 10',
                    `𝐁𝐲     : ${botName}`
                ], '🌫️ 𝐈𝐌𝐀𝐆𝐄 𝐁𝐋𝐔𝐑')
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[BLUR] Error in blur command:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBlurBanner([
                        '❌ 𝐁𝐥𝐮𝐫 𝐅𝐚𝐢𝐥𝐞𝐝',
                        '𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐛𝐥𝐮𝐫 𝐢𝐦𝐚𝐠𝐞. 𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.'
                    ], '⚠️ 𝐁𝐋𝐔𝐑 𝐄𝐑𝐑𝐎𝐑')
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[BLUR] Error reply failed:', sendErr?.message || sendErr);
        }
    }
}

module.exports = blurCommand;
