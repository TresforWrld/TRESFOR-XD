/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/viewonce.js
 * Description : Unlocks and resends quoted WhatsApp view-once images,
 *               videos, and voice/audio messages safely across wrapper types.
 * ============================================================================ */

const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

function formatBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function findContextInfo(node) {
    if (!node || typeof node !== 'object') return null;

    const directCandidates = [
        node.extendedTextMessage?.contextInfo,
        node.imageMessage?.contextInfo,
        node.videoMessage?.contextInfo,
        node.audioMessage?.contextInfo,
        node.documentMessage?.contextInfo,
        node.stickerMessage?.contextInfo,
        node.buttonsResponseMessage?.contextInfo,
        node.templateButtonReplyMessage?.contextInfo,
        node.interactiveResponseMessage?.contextInfo,
        node.editedMessage?.message?.extendedTextMessage?.contextInfo,
        node.editedMessage?.message?.imageMessage?.contextInfo,
        node.editedMessage?.message?.videoMessage?.contextInfo,
        node.deviceSentMessage?.message?.extendedTextMessage?.contextInfo,
        node.deviceSentMessage?.message?.imageMessage?.contextInfo,
        node.deviceSentMessage?.message?.videoMessage?.contextInfo,
        node.deviceSentMessage?.message?.audioMessage?.contextInfo
    ];

    for (const ctx of directCandidates) {
        if (ctx?.quotedMessage) return ctx;
    }

    for (const val of Object.values(node)) {
        if (val && typeof val === 'object') {
            const found = findContextInfo(val);
            if (found) return found;
        }
    }

    return null;
}

function unwrapQuotedMessage(message) {
    const rootMsg = message?.message || null;
    if (!rootMsg) return null;

    const contextInfo = findContextInfo(rootMsg);
    let quoted = contextInfo?.quotedMessage || null;

    let hadViewOnceWrapper = false;

    while (quoted && typeof quoted === 'object') {
        if (quoted.ephemeralMessage?.message) {
            quoted = quoted.ephemeralMessage.message;
        } else if (quoted.viewOnceMessage?.message) {
            hadViewOnceWrapper = true;
            quoted = quoted.viewOnceMessage.message;
        } else if (quoted.viewOnceMessageV2?.message) {
            hadViewOnceWrapper = true;
            quoted = quoted.viewOnceMessageV2.message;
        } else if (quoted.viewOnceMessageV2Extension?.message) {
            hadViewOnceWrapper = true;
            quoted = quoted.viewOnceMessageV2Extension.message;
        } else if (quoted.documentWithCaptionMessage?.message) {
            quoted = quoted.documentWithCaptionMessage.message;
        } else {
            break;
        }
    }

    if (!quoted) return null;

    return {
        content: quoted,
        hadViewOnceWrapper
    };
}

function isViewOnceMedia(mediaMsg, hadViewOnceWrapper) {
    if (!mediaMsg || typeof mediaMsg !== 'object') return false;
    return Boolean(
        hadViewOnceWrapper ||
        mediaMsg.viewOnce ||
        mediaMsg.contextInfo?.isViewOnce
    );
}

function hasDownloadableMedia(mediaMsg) {
    if (!mediaMsg || typeof mediaMsg !== 'object') return false;
    return Boolean(
        (typeof mediaMsg.url === 'string' && mediaMsg.url.length > 0) ||
        (typeof mediaMsg.directPath === 'string' && mediaMsg.directPath.length > 0)
    );
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) {
        throw new Error('Downloaded media stream was empty');
    }
    return buffer;
}

async function viewonceCommand(sock, chatId, message) {
    if (!sock || !chatId || !message?.key) return;

    try {
        const unwrapped = unwrapQuotedMessage(message);
        const quoted = unwrapped?.content;
        const hadViewOnceWrapper = Boolean(unwrapped?.hadViewOnceWrapper);

        const imageMsg = quoted?.imageMessage;
        const videoMsg = quoted?.videoMessage;
        const audioMsg = quoted?.audioMessage;

        if (imageMsg && isViewOnceMedia(imageMsg, hadViewOnceWrapper)) {
            if (!hasDownloadableMedia(imageMsg)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanner(['⚠️ 𝐐𝐮𝐨𝐭𝐞𝐝 𝐢𝐦𝐚𝐠𝐞 𝐦𝐢𝐬𝐬𝐢𝐧𝐠 𝐦𝐞𝐝𝐢𝐚 𝐔𝐑𝐋/𝐩𝐚𝐭𝐡 (𝐦𝐚𝐲 𝐛𝐞 𝐞𝐱𝐩𝐢𝐫𝐞𝐝 𝐨𝐫 𝐮𝐧𝐜𝐚𝐜𝐡𝐞𝐝).'])
                    },
                    { quoted: message }
                );
                return;
            }

            const stream = await downloadContentFromMessage(imageMsg, 'image');
            const buffer = await streamToBuffer(stream);

            const caption = formatBanner([
                '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐈𝐦𝐚𝐠𝐞 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                ...(imageMsg.caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${imageMsg.caption}`] : [])
            ]);

            await sock.sendMessage(
                chatId,
                {
                    image: buffer,
                    mimetype: imageMsg.mimetype || 'image/jpeg',
                    caption
                },
                { quoted: message }
            );
            return;
        }

        if (videoMsg && isViewOnceMedia(videoMsg, hadViewOnceWrapper)) {
            if (!hasDownloadableMedia(videoMsg)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanner(['⚠️ 𝐐𝐮𝐨𝐭𝐞𝐝 𝐯𝐢𝐝𝐞𝐨 𝐦𝐢𝐬𝐬𝐢𝐧𝐠 𝐦𝐞𝐝𝐢𝐚 𝐔𝐑𝐋/𝐩𝐚𝐭𝐡 (𝐦𝐚𝐲 𝐛𝐞 𝐞𝐱𝐩𝐢𝐫𝐞𝐝 𝐨𝐫 𝐮𝐧𝐜𝐚𝐜𝐡𝐞𝐝).'])
                    },
                    { quoted: message }
                );
                return;
            }

            const stream = await downloadContentFromMessage(videoMsg, 'video');
            const buffer = await streamToBuffer(stream);

            const caption = formatBanner([
                '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐕𝐢𝐝𝐞𝐨 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                ...(videoMsg.caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${videoMsg.caption}`] : [])
            ]);

            await sock.sendMessage(
                chatId,
                {
                    video: buffer,
                    mimetype: videoMsg.mimetype || 'video/mp4',
                    caption
                },
                { quoted: message }
            );
            return;
        }

        if (audioMsg && isViewOnceMedia(audioMsg, hadViewOnceWrapper)) {
            if (!hasDownloadableMedia(audioMsg)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatBanner(['⚠️ 𝐐𝐮𝐨𝐭𝐞𝐝 𝐚𝐮𝐝𝐢𝐨 𝐦𝐢𝐬𝐬𝐢𝐧𝐠 𝐦𝐞𝐝𝐢𝐚 𝐔𝐑𝐋/𝐩𝐚𝐭𝐡 (𝐦𝐚𝐲 𝐛𝐞 𝐞𝐱𝐩𝐢𝐫𝐞𝐝 𝐨𝐫 𝐮𝐧𝐜𝐚𝐜𝐡𝐞𝐝).'])
                    },
                    { quoted: message }
                );
                return;
            }

            const stream = await downloadContentFromMessage(audioMsg, 'audio');
            const buffer = await streamToBuffer(stream);

            await sock.sendMessage(
                chatId,
                {
                    audio: buffer,
                    mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
                    ptt: Boolean(audioMsg.ptt)
                },
                { quoted: message }
            );
            return;
        }

        await sock.sendMessage(
            chatId,
            {
                text: formatBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞, 𝐯𝐢𝐝𝐞𝐨, 𝐨𝐫 𝐚𝐮𝐝𝐢𝐨.'])
            },
            { quoted: message }
        );
    } catch (error) {
        console.error('[VIEWONCE] Error:', error?.message || error);
        try {
            await sock.sendMessage(
                chatId,
                {
                    text: formatBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐥𝐨𝐜𝐤 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚.'])
                },
                { quoted: message }
            );
        } catch (sendErr) {
            console.error('[VIEWONCE] Failed to send error banner:', sendErr?.message || sendErr);
        }
    }
}

module.exports = viewonceCommand;
