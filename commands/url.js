const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const FormData = require('form-data');
const { UploadFileUgu, TelegraPh } = require('../lib/uploader');

function formatUrlBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function unwrapMessageContent(msg) {
    let current = msg || {};
    while (current) {
        if (current.ephemeralMessage?.message) {
            current = current.ephemeralMessage.message;
        } else if (current.viewOnceMessage?.message) {
            current = current.viewOnceMessage.message;
        } else if (current.viewOnceMessageV2?.message) {
            current = current.viewOnceMessageV2.message;
        } else if (current.viewOnceMessageV2Extension?.message) {
            current = current.viewOnceMessageV2Extension.message;
        } else {
            break;
        }
    }
    return current;
}

function extractContextInfo(message) {
    const m = unwrapMessageContent(message?.message);
    return (
        m?.extendedTextMessage?.contextInfo ||
        m?.imageMessage?.contextInfo ||
        m?.videoMessage?.contextInfo ||
        m?.audioMessage?.contextInfo ||
        m?.documentMessage?.contextInfo ||
        m?.stickerMessage?.contextInfo ||
        null
    );
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

async function getMediaBufferAndExt(message) {
    const m = unwrapMessageContent(message?.message);
    if (!m) return null;

    if (m.imageMessage) {
        const stream = await downloadContentFromMessage(m.imageMessage, 'image');
        return { buffer: await streamToBuffer(stream), ext: '.jpg' };
    }
    if (m.videoMessage) {
        const stream = await downloadContentFromMessage(m.videoMessage, 'video');
        return { buffer: await streamToBuffer(stream), ext: '.mp4' };
    }
    if (m.audioMessage) {
        const stream = await downloadContentFromMessage(m.audioMessage, 'audio');
        return { buffer: await streamToBuffer(stream), ext: '.mp3' };
    }
    if (m.documentMessage) {
        const stream = await downloadContentFromMessage(m.documentMessage, 'document');
        const fileName = m.documentMessage.fileName || 'file.bin';
        const ext = path.extname(fileName) || '.bin';
        return { buffer: await streamToBuffer(stream), ext };
    }
    if (m.stickerMessage) {
        const stream = await downloadContentFromMessage(m.stickerMessage, 'sticker');
        return { buffer: await streamToBuffer(stream), ext: '.webp' };
    }
    return null;
}

async function getQuotedMediaBufferAndExt(message) {
    const ctx = extractContextInfo(message);
    const quoted = unwrapMessageContent(ctx?.quotedMessage);
    if (!quoted) return null;
    return getMediaBufferAndExt({ message: quoted });
}

function normalizeUrlResult(res) {
    if (!res) return '';
    if (typeof res === 'string') {
        const trimmed = res.trim();
        return /^https?:\/\//i.test(trimmed) ? trimmed : '';
    }
    const candidate = res.url || res.url_full || res.link || res.data?.url || '';
    return typeof candidate === 'string' && /^https?:\/\//i.test(candidate.trim())
        ? candidate.trim()
        : '';
}

async function uploadToCatbox(filePath) {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', fs.createReadStream(filePath));

    const response = await axios.post('https://catbox.moe/user/api.php', form, {
        headers: {
            ...form.getHeaders(),
            'User-Agent': 'Mozilla/5.0'
        },
        timeout: 60000
    });

    const body = typeof response.data === 'string' ? response.data.trim() : '';
    if (!/^https?:\/\//i.test(body)) {
        throw new Error('Catbox returned non-URL response');
    }
    return body;
}

async function uploadToZeroXZero(filePath) {
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath));

    const response = await axios.post('https://0x0.st', form, {
        headers: {
            ...form.getHeaders(),
            'User-Agent': 'Mozilla/5.0'
        },
        timeout: 60000
    });

    const body = typeof response.data === 'string' ? response.data.trim() : '';
    if (!/^https?:\/\//i.test(body)) {
        throw new Error('0x0.st returned non-URL response');
    }
    return body;
}

async function uploadMediaWithFallbacks(tempPath, ext) {
    const isImageLike = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext.toLowerCase());

    if (isImageLike && typeof TelegraPh === 'function') {
        try {
            const link = normalizeUrlResult(await TelegraPh(tempPath));
            if (link) return { url: link, host: '𝐓𝐞𝐥𝐞𝐠𝐫𝐚𝐏𝐡' };
        } catch (e) {
            console.log('[URL] TelegraPh failed:', e?.message || e);
        }
    }

    if (typeof UploadFileUgu === 'function') {
        try {
            const link = normalizeUrlResult(await UploadFileUgu(tempPath));
            if (link) return { url: link, host: '𝐔𝐠𝐮𝐮' };
        } catch (e) {
            console.log('[URL] Uguu failed:', e?.message || e);
        }
    }

    try {
        const link = await uploadToCatbox(tempPath);
        if (link) return { url: link, host: '𝐂𝐚𝐭𝐛𝐨𝐱' };
    } catch (e) {
        console.log('[URL] Catbox failed:', e?.message || e);
    }

    try {
        const link = await uploadToZeroXZero(tempPath);
        if (link) return { url: link, host: '𝟎𝐱𝟎.𝐬𝐭' };
    } catch (e) {
        console.log('[URL] 0x0.st failed:', e?.message || e);
    }

    return null;
}

async function urlCommand(sock, chatId, message) {
    try {
        let media = await getMediaBufferAndExt(message);
        if (!media) media = await getQuotedMediaBufferAndExt(message);

        if (!media || !media.buffer || media.buffer.length === 0) {
            await sock.sendMessage(chatId, {
                text: formatUrlBanner([
                    '𝐒𝐞𝐧𝐝 𝐨𝐫 𝐫𝐞𝐩𝐥𝐲 𝐭𝐨 𝐦𝐞𝐝𝐢𝐚 𝐭𝐨 𝐠𝐞𝐭 𝐚 𝐔𝐑𝐋.',
                    '𝐒𝐮𝐩𝐩𝐨𝐫𝐭𝐬 : 𝐈𝐦𝐚𝐠𝐞, 𝐕𝐢𝐝𝐞𝐨, 𝐀𝐮𝐝𝐢𝐨, 𝐒𝐭𝐢𝐜𝐤𝐞𝐫, 𝐃𝐨𝐜'
                ])
            }, { quoted: message });
            return;
        }

        const tempDir = path.join(__dirname, '../temp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
        const tempPath = path.join(tempDir, `${Date.now()}${media.ext}`);
        fs.writeFileSync(tempPath, media.buffer);

        let uploadResult = null;
        try {
            uploadResult = await uploadMediaWithFallbacks(tempPath, media.ext);
        } finally {
            setTimeout(() => {
                try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
            }, 2000);
        }

        if (!uploadResult || !uploadResult.url) {
            await sock.sendMessage(chatId, {
                text: formatUrlBanner([
                    '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐮𝐩𝐥𝐨𝐚𝐝 𝐦𝐞𝐝𝐢𝐚.',
                    '𝐀𝐥𝐥 𝐮𝐩𝐥𝐨𝐚𝐝 𝐡𝐨𝐬𝐭𝐬 𝐭𝐢𝐦𝐞𝐝 𝐨𝐮𝐭 𝐨𝐫 𝐫𝐞𝐣𝐞𝐜𝐭𝐞𝐝 𝐭𝐡𝐞 𝐟𝐢𝐥𝐞.'
                ])
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, {
            text: formatUrlBanner([
                `𝐓𝐲𝐩𝐞 : ${media.ext}`,
                `𝐇𝐨𝐬𝐭 : ${uploadResult.host}`,
                `𝐔𝐑𝐋  : ${uploadResult.url}`
            ])
        }, { quoted: message });
    } catch (error) {
        console.error('[URL] error:', error?.message || error);
        await sock.sendMessage(chatId, {
            text: formatUrlBanner([
                '❌ 𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐜𝐨𝐧𝐯𝐞𝐫𝐭 𝐦𝐞𝐝𝐢𝐚 𝐭𝐨 𝐔𝐑𝐋.',
                `𝐑𝐞𝐚𝐬𝐨𝐧 : ${error?.message || '𝐔𝐧𝐤𝐧𝐨𝐰𝐧 𝐞𝐫𝐫𝐨𝐫'}`
            ])
        }, { quoted: message });
    }
}

module.exports = urlCommand;
