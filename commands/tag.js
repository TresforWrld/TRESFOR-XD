const isAdmin = require('../lib/isAdmin');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const tempDir = path.join(__dirname, '..', 'temp');

function formatTagBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function getParticipantJid(participant) {
    return participant?.phoneNumber || participant?.id || participant?.lid || '';
}

async function downloadMediaToTemp(mediaMessage, mediaType) {
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }

    const stream = await downloadContentFromMessage(mediaMessage, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }

    const filePath = path.join(tempDir, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${mediaType}`);
    fs.writeFileSync(filePath, Buffer.concat(chunks));
    return filePath;
}

function cleanupTempFile(filePath) {
    if (!filePath) return;
    fs.unlink(filePath, () => {});
}

async function tagCommand(sock, chatId, senderId, messageText, replyMessage, message) {
    let tempFilePath = null;

    try {
        if (!String(chatId || '').endsWith('@g.us')) {
            await sock.sendMessage(chatId, {
                text: formatTagBanner(['❌ 𝐓𝐡𝐢𝐬 𝐜𝐨𝐦𝐦𝐚𝐧𝐝 𝐜𝐚𝐧 𝐨𝐧𝐥𝐲 𝐛𝐞 𝐮𝐬𝐞𝐝 𝐢𝐧 𝐠𝐫𝐨𝐮𝐩 𝐜𝐡𝐚𝐭𝐬.'])
            }, { quoted: message });
            return;
        }

        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

        if (!isBotAdmin) {
            await sock.sendMessage(chatId, {
                text: formatTagBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐦𝐚𝐤𝐞 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐚𝐧 𝐚𝐝𝐦𝐢𝐧 𝐟𝐢𝐫𝐬𝐭.'])
            }, { quoted: message });
            return;
        }

        if (!isSenderAdmin) {
            const stickerPath = path.join(__dirname, '..', 'assets', 'sticktag.webp');
            if (fs.existsSync(stickerPath)) {
                const stickerBuffer = fs.readFileSync(stickerPath);
                await sock.sendMessage(chatId, { sticker: stickerBuffer }, { quoted: message });
            } else {
                await sock.sendMessage(chatId, {
                    text: formatTagBanner(['❌ 𝐎𝐧𝐥𝐲 𝐠𝐫𝐨𝐮𝐩 𝐚𝐝𝐦𝐢𝐧𝐬 𝐜𝐚𝐧 𝐮𝐬𝐞 𝐭𝐡𝐞 *.𝐭𝐚𝐠* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'])
                }, { quoted: message });
            }
            return;
        }

        const groupMetadata = await sock.groupMetadata(chatId);
        const participants = groupMetadata?.participants || [];
        const mentionedJidList = [...new Set(
            participants.map(getParticipantJid).filter(Boolean)
        )];

        if (mentionedJidList.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatTagBanner(['❌ 𝐍𝐨 𝐩𝐚𝐫𝐭𝐢𝐜𝐢𝐩𝐚𝐧𝐭𝐬 𝐟𝐨𝐮𝐧𝐝 𝐢𝐧 𝐭𝐡𝐞 𝐠𝐫𝐨𝐮𝐩.'])
            }, { quoted: message });
            return;
        }

        const customText = String(messageText || '').trim();

        if (replyMessage) {
            let messageContent = null;

            if (replyMessage.imageMessage) {
                tempFilePath = await downloadMediaToTemp(replyMessage.imageMessage, 'image');
                const caption = customText || replyMessage.imageMessage.caption || '';
                messageContent = {
                    image: { url: tempFilePath },
                    ...(caption ? { caption } : {}),
                    mentions: mentionedJidList
                };
            } else if (replyMessage.videoMessage) {
                tempFilePath = await downloadMediaToTemp(replyMessage.videoMessage, 'video');
                const caption = customText || replyMessage.videoMessage.caption || '';
                messageContent = {
                    video: { url: tempFilePath },
                    ...(caption ? { caption } : {}),
                    mentions: mentionedJidList
                };
            } else if (replyMessage.documentMessage) {
                tempFilePath = await downloadMediaToTemp(replyMessage.documentMessage, 'document');
                const caption = customText || replyMessage.documentMessage.caption || '';
                messageContent = {
                    document: { url: tempFilePath },
                    fileName: replyMessage.documentMessage.fileName || 'file',
                    mimetype: replyMessage.documentMessage.mimetype || 'application/octet-stream',
                    ...(caption ? { caption } : {}),
                    mentions: mentionedJidList
                };
            } else if (replyMessage.conversation || replyMessage.extendedTextMessage) {
                const quotedText = replyMessage.conversation || replyMessage.extendedTextMessage?.text || '';
                messageContent = {
                    text: customText ? `${customText}\n\n${quotedText}` : quotedText,
                    mentions: mentionedJidList
                };
            }

            if (messageContent) {
                await sock.sendMessage(chatId, messageContent);
                return;
            }
        }

        await sock.sendMessage(chatId, {
            text: customText || formatTagBanner(['🔊 𝐓𝐚𝐠𝐠𝐞𝐝 𝐌𝐞𝐬𝐬𝐚𝐠𝐞']),
            mentions: mentionedJidList
        });
    } catch (error) {
        console.error('[TAG] Error in tag command:', error);
        await sock.sendMessage(chatId, {
            text: formatTagBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 *.𝐭𝐚𝐠* 𝐜𝐨𝐦𝐦𝐚𝐧𝐝.'])
        }, { quoted: message });
    } finally {
        cleanupTempFile(tempFilePath);
    }
}

module.exports = tagCommand;
