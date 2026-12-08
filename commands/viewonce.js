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

function unwrapQuotedMessage(message) {
    const m = message?.message || {};
    const contextInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        m.audioMessage?.contextInfo ||
        m.documentMessage?.contextInfo ||
        null;

    let quoted = contextInfo?.quotedMessage || null;

    // Unwrap nested ephemeral / viewOnce containers
    while (quoted) {
        if (quoted.ephemeralMessage?.message) {
            quoted = quoted.ephemeralMessage.message;
        } else if (quoted.viewOnceMessage?.message) {
            quoted = quoted.viewOnceMessage.message;
        } else if (quoted.viewOnceMessageV2?.message) {
            quoted = quoted.viewOnceMessageV2.message;
        } else if (quoted.viewOnceMessageV2Extension?.message) {
            quoted = quoted.viewOnceMessageV2Extension.message;
        } else {
            break;
        }
    }

    return quoted;
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function viewonceCommand(sock, chatId, message) {
    try {
        const quoted = unwrapQuotedMessage(message);

        const imageMsg = quoted?.imageMessage;
        const videoMsg = quoted?.videoMessage;
        const audioMsg = quoted?.audioMessage;

        if (imageMsg) {
            const stream = await downloadContentFromMessage(imageMsg, 'image');
            const buffer = await streamToBuffer(stream);

            const caption = formatBanner([
                '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐈𝐦𝐚𝐠𝐞 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                ...(imageMsg.caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${imageMsg.caption}`] : [])
            ]);

            await sock.sendMessage(chatId, {
                image: buffer,
                fileName: 'viewonce.jpg',
                caption
            }, { quoted: message });
            return;
        }

        if (videoMsg) {
            const stream = await downloadContentFromMessage(videoMsg, 'video');
            const buffer = await streamToBuffer(stream);

            const caption = formatBanner([
                '𝐕𝐢𝐞𝐰-𝐎𝐧𝐜𝐞 𝐕𝐢𝐝𝐞𝐨 𝐔𝐧𝐥𝐨𝐜𝐤𝐞𝐝',
                ...(videoMsg.caption ? [`𝐂𝐚𝐩𝐭𝐢𝐨𝐧 : ${videoMsg.caption}`] : [])
            ]);

            await sock.sendMessage(chatId, {
                video: buffer,
                fileName: 'viewonce.mp4',
                caption
            }, { quoted: message });
            return;
        }

        if (audioMsg && audioMsg.viewOnce) {
            const stream = await downloadContentFromMessage(audioMsg, 'audio');
            const buffer = await streamToBuffer(stream);

            await sock.sendMessage(chatId, {
                audio: buffer,
                mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
                ptt: Boolean(audioMsg.ptt)
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, {
            text: formatBanner(['❌ 𝐏𝐥𝐞𝐚𝐬𝐞 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐚 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐢𝐦𝐚𝐠𝐞 𝐨𝐫 𝐯𝐢𝐝𝐞𝐨.'])
        }, { quoted: message });
    } catch (error) {
        console.error('[VIEWONCE] Error:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatBanner(['❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐧𝐥𝐨𝐜𝐤 𝐯𝐢𝐞𝐰-𝐨𝐧𝐜𝐞 𝐦𝐞𝐝𝐢𝐚.'])
        }, { quoted: message });
    }
}

module.exports = viewonceCommand;
